/**
 * Pulls plain text out of a syllabus file in the browser (no upload needed): .txt/.md/.csv, .docx (zip →
 * word/document.xml) and text-based PDFs (Flate streams → text operators). Scanned PDFs and images have no text
 * layer; the caller asks the teacher to paste the text instead. Uses only web APIs (DecompressionStream), so it also
 * runs in Node for tests.
 */

export const MAX_SYLLABUS_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_SYLLABUS_TEXT = 40_000;

export type ExtractResult =
  | { ok: true; text: string; kind: 'text' | 'docx' | 'pdf' }
  | { ok: false; reason: 'unsupported' | 'empty' | 'too_large' | 'unreadable'; message: string };

async function inflate(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const latin1 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};

function decodeXmlEntities(s: string) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

/** Reads one file out of a zip (central directory lookup). */
async function unzipEntry(buf: Uint8Array, name: string): Promise<Uint8Array | null> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) return null;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const entry = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    if (entry === name) {
      const lNameLen = view.getUint16(local + 26, true);
      const lExtraLen = view.getUint16(local + 28, true);
      const start = local + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(start, start + size);
      if (method === 0) return raw;
      if (method === 8) return inflate(raw, 'deflate-raw');
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

export async function docxToText(buf: Uint8Array): Promise<string> {
  const xmlBytes = await unzipEntry(buf, 'word/document.xml');
  if (!xmlBytes) return '';
  const xml = new TextDecoder().decode(xmlBytes);
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pdfStringToText(s: string) {
  return s.replace(/\\([nrtbf()\\]|\d{1,3})/g, (_, e: string) => {
    if (/^\d+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return ({ n: '\n', r: '', t: '\t', b: '', f: '', '(': '(', ')': ')', '\\': '\\' } as Record<string, string>)[e] ?? e;
  });
}

/** Text operators (Tj, TJ, ', ") of a content stream; line breaks on Td, TD, T-star and ET. */
export function textFromContentStream(content: string): string {
  const out: string[] = [];
  const re = /\[((?:\\.|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")|(T\*|ET|Td|TD)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    if (m[1] !== undefined) {
      const parts = [...m[1].matchAll(/\(((?:\\.|[^\\)])*)\)|(-?\d+(?:\.\d+)?)/g)];
      out.push(
        parts
          .map((p) => (p[1] !== undefined ? pdfStringToText(p[1]) : Number(p[2]) < -200 ? ' ' : ''))
          .join(''),
      );
    } else if (m[2] !== undefined) out.push(pdfStringToText(m[2]));
    else out.push('\n');
  }
  return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function pdfToText(buf: Uint8Array): Promise<string> {
  const raw = latin1(buf);
  const chunks: string[] = [];
  const re = /<<([^]*?)>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const dict = m[1] ?? '';
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    let stop = end;
    while (stop > start && (buf[stop - 1] === 0x0a || buf[stop - 1] === 0x0d)) stop--;
    const bytes = buf.subarray(start, stop);
    let content: string | null = null;
    if (/\/FlateDecode/.test(dict)) {
      try {
        content = latin1(await inflate(bytes, 'deflate'));
      } catch {
        content = null;
      }
    } else if (!/\/Filter/.test(dict)) content = latin1(bytes);
    if (content && /\b(?:Tj|TJ)\b/.test(content)) chunks.push(textFromContentStream(content));
    re.lastIndex = end;
  }
  return chunks.join('\n').trim();
}

/** Extracts text from a file the teacher picked. */
export async function extractSyllabusText(file: { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }): Promise<ExtractResult> {
  if (file.size > MAX_SYLLABUS_FILE_BYTES)
    return { ok: false, reason: 'too_large', message: 'That file is over 10 MB. Paste the syllabus text instead.' };
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  try {
    let text = '';
    let kind: 'text' | 'docx' | 'pdf' = 'text';
    if (name.endsWith('.docx')) {
      kind = 'docx';
      text = await docxToText(buf);
    } else if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      kind = 'pdf';
      text = await pdfToText(buf);
    } else if (/\.(txt|md|markdown|csv)$/.test(name) || file.type.startsWith('text/')) {
      text = new TextDecoder().decode(buf);
    } else {
      return {
        ok: false,
        reason: 'unsupported',
        message: 'Images and this file type have no text Debrief can read. Upload a PDF, Word (.docx) or text file, or paste the text.',
      };
    }
    text = text.trim();
    if (!text)
      return {
        ok: false,
        reason: 'empty',
        message: "We couldn't find any text in this file (it may be a scan). Paste the syllabus text instead.",
      };
    return { ok: true, text: text.slice(0, MAX_SYLLABUS_TEXT), kind };
  } catch {
    return { ok: false, reason: 'unreadable', message: "We couldn't read this file. Paste the syllabus text instead." };
  }
}
