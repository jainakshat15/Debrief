import { deflateRawSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  docxToText,
  extractSyllabusText,
  isSyllabusScanMime,
  MAX_SYLLABUS_SCAN_BYTES,
  pdfToText,
  textFromContentStream,
} from './extract-text';
import { heuristicOutline } from './heuristic';
import { diffOutline, mergeOutline, planOutlineSave } from './outline';

describe('outline diff and save plan', () => {
  const existing = [
    { id: 'c1', name: 'Graphs', topics: [{ id: 't1', name: 'BFS' }, { id: 't2', name: 'DFS' }] },
    { id: 'c2', name: 'Trees', topics: [{ id: 't3', name: 'BST' }] },
  ];

  it('matches names loosely, never drops existing rows, and merges new ones', () => {
    const diff = diffOutline(existing, [
      { name: ' graphs ', topics: [{ name: 'bfs' }, { name: 'Dijkstra' }, { name: 'Dijkstra' }] },
      { name: 'Dynamic Programming', topics: [{ name: 'Memoization' }] },
    ]);
    expect(diff).toMatchObject({ newChapters: 1, newTopics: 2, existingTopics: 1, untouched: ['Trees'] });
    expect(diff.chapters[0]).toMatchObject({ name: 'Graphs', status: 'existing', id: 'c1' });
    const merged = mergeOutline(existing, diff);
    expect(merged.map((c) => c.name)).toEqual(['Graphs', 'Trees', 'Dynamic Programming']);
    expect(merged[0]?.topics.map((t) => t.name)).toEqual(['BFS', 'DFS', 'Dijkstra']);
  });

  it('archives removed rows, keeps ids for renames and moves', () => {
    const plan = planOutlineSave(existing, [
      { id: 'c2', name: 'Trees & recursion', topics: [{ id: 't3', name: 'BST' }, { id: 't2', name: 'DFS' }] },
      { name: 'New chapter', topics: [{ name: 'Intro' }] },
    ]);
    expect(plan.archiveChapterIds).toEqual(['c1']);
    expect(plan.archiveTopicIds).toEqual(['t1']);
    expect(plan.chapters[0]).toMatchObject({ id: 'c2', name: 'Trees & recursion', position: 0 });
    expect(plan.chapters[0]?.topics.map((t) => t.id)).toEqual(['t3', 't2']);
    expect(plan.chapters[1]).toMatchObject({ name: 'New chapter', position: 1 });
  });
});

describe('heuristic reader', () => {
  it('reads units and bullet topics', () => {
    const o = heuristicOutline(
      'Unit 1: Rotational Motion\n- Torque\n- Moment of inertia\n\nUnit 2 – Gravitation\n1. Kepler laws\n2. Orbital velocity',
      'Physics',
    );
    expect(o.chapters).toEqual([
      { name: 'Rotational Motion', topics: ['Torque', 'Moment of inertia'] },
      { name: 'Gravitation', topics: ['Kepler laws', 'Orbital velocity'] },
    ]);
  });
});

/** Minimal zip with one deflated file. */
function zip(name: string, content: string): Uint8Array {
  const data = deflateRawSync(Buffer.from(content));
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + nameBuf.length + data.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nameBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  return new Uint8Array(Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]));
}

describe('file text extraction', () => {
  it('reads .docx paragraphs', async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Unit 1: Graphs</w:t></w:r></w:p><w:p><w:r><w:t>BFS &amp; DFS</w:t></w:r></w:p></w:body></w:document>';
    expect(await docxToText(zip('word/document.xml', xml))).toBe('Unit 1: Graphs\nBFS & DFS');
  });

  it('reads text from a Flate-compressed PDF content stream', async () => {
    const content = 'BT /F1 12 Tf (Unit 1: Graphs) Tj ET BT [(Dijk) -10 (stra)] TJ ET';
    const stream = deflateSync(Buffer.from(content, 'latin1'));
    const pdf = Buffer.concat([
      Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
      stream,
      Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
    ]);
    expect(await pdfToText(new Uint8Array(pdf))).toBe('Unit 1: Graphs\nDijkstra');
    expect(textFromContentStream('BT (a\\(b\\)) Tj ET')).toBe('a(b)');
  });

  it('explains unsupported files', async () => {
    const file = { name: 'notes.heic', type: 'image/heic', size: 10, arrayBuffer: async () => new ArrayBuffer(10) };
    expect(await extractSyllabusText(file)).toMatchObject({ ok: false, reason: 'unsupported' });
    const txt = { name: 'a.txt', type: 'text/plain', size: 5, arrayBuffer: async () => new TextEncoder().encode('Hello').buffer };
    expect(await extractSyllabusText(txt)).toEqual({ ok: true, text: 'Hello', kind: 'text' });
  });

  it('sends photos and scanned PDFs to the AI (within the size cap)', async () => {
    const photo = { name: 'scan.JPG', type: '', size: 10, arrayBuffer: async () => new ArrayBuffer(10) };
    expect(await extractSyllabusText(photo)).toMatchObject({ ok: false, reason: 'scan', kind: 'image', mimeType: 'image/jpeg' });
    const bigPhoto = { name: 'scan.png', type: 'image/png', size: MAX_SYLLABUS_SCAN_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(1) };
    expect(await extractSyllabusText(bigPhoto)).toMatchObject({ ok: false, reason: 'too_large' });

    const scanned = new TextEncoder().encode(['%PDF-1.4', '1 0 obj', '<< /Type /XObject /Subtype /Image >>', 'endobj', '%%EOF'].join(String.fromCharCode(10)));
    const pdf = { name: 'syllabus.pdf', type: 'application/pdf', size: scanned.length, arrayBuffer: async () => scanned.buffer };
    expect(await extractSyllabusText(pdf)).toMatchObject({ ok: false, reason: 'scan', kind: 'pdf', mimeType: 'application/pdf' });
    const bigPdf = { ...pdf, size: MAX_SYLLABUS_SCAN_BYTES + 1 };
    expect(await extractSyllabusText(bigPdf)).toMatchObject({ ok: false, reason: 'too_large' });
    expect(isSyllabusScanMime('image/webp')).toBe(true);
    expect(isSyllabusScanMime('image/gif')).toBe(false);
  });
});
