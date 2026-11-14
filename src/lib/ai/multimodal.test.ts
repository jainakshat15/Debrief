import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiUsage } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { contentText, imagePart, pdfPart, toDataUrl } from './content';
import { clearAiFixtures, getFakeAiRequests, registerAiFixture } from './fake';
import { generateObject, generateText, setAiProviderForTests, streamText, type AiCaller } from './gateway';
import { toOpenRouterBody } from './openrouter';
import { DEFAULT_AI_TIERS } from './tiers';
import type { AiContentPart } from './types';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  clearAiFixtures();
  setAiProviderForTests(null);
});

const caller: AiCaller = { userId: null, orgId: null, teacherId: null, aiTier: DEFAULT_AI_TIERS[1]! };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const PDF = new TextEncoder().encode('%PDF-1.7 fake');

const parts: AiContentPart[] = [
  { type: 'text', text: 'Read this syllabus.' },
  imagePart('image/png', PNG),
  pdfPart('syllabus.pdf', PDF),
  { type: 'image', url: 'https://example.com/page.jpg', detail: 'high' },
];

describe('multimodal content helpers', () => {
  it('builds data URLs and extracts the text', () => {
    expect(toDataUrl('image/png', PNG)).toBe(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`);
    expect(contentText(parts)).toBe('Read this syllabus.');
    expect(contentText('plain')).toBe('plain');
  });
});

describe('OpenRouter mapping of content parts', () => {
  it('maps text, image_url and file parts, and the PDF engine plugin', () => {
    const body = toOpenRouterBody(
      {
        task: 'syllabus.import',
        model: 'm',
        messages: [
          { role: 'system', content: 'sys' },
          { role: 'user', content: parts },
        ],
        pdfEngine: 'mistral-ocr',
      },
      false,
    );
    expect(body.messages).toEqual([
      { role: 'system', content: 'sys' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this syllabus.' },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}` },
          },
          {
            type: 'file',
            file: {
              filename: 'syllabus.pdf',
              file_data: `data:application/pdf;base64,${Buffer.from(PDF).toString('base64')}`,
            },
          },
          { type: 'image_url', image_url: { url: 'https://example.com/page.jpg', detail: 'high' } },
        ],
      },
    ]);
    expect(body.plugins).toEqual([{ id: 'file-parser', pdf: { engine: 'mistral-ocr' } }]);
  });

  it('keeps plain string content as a string and adds no plugin by default', () => {
    const body = toOpenRouterBody(
      { task: 't', model: 'm', messages: [{ role: 'user', content: 'hi' }] },
      false,
    );
    expect(body.messages).toEqual([{ role: 'user', content: 'hi' }]);
    expect(body.plugins).toBeUndefined();
  });
});

describe('multimodal calls through the gateway (fake provider)', () => {
  it('generateText records the parts and meters usage as usual', async () => {
    registerAiFixture('syllabus.mm_text', { text: 'ok' });
    const r = await generateText({ feature: 'syllabus', task: 'syllabus.mm_text', caller, prompt: parts });
    expect(r.text).toBe('ok');
    const req = getFakeAiRequests().at(-1);
    expect(req?.messages.at(-1)).toEqual({ role: 'user', content: parts });
    const rows = await getDb().select().from(aiUsage);
    expect(rows.at(-1)).toMatchObject({ feature: 'syllabus', task: 'syllabus.mm_text', status: 'ok' });
    // Attachments count towards the (estimated) prompt size.
    expect(rows.at(-1)?.promptTokens).toBeGreaterThan(500);
  });

  it('generateObject and streamText accept parts; fixtures see them', async () => {
    registerAiFixture('syllabus.mm_object', (req) => ({
      object: { parts: Array.isArray(req.messages.at(-1)?.content) ? 4 : 0 },
    }));
    const o = await generateObject({
      feature: 'syllabus',
      task: 'syllabus.mm_object',
      caller,
      prompt: parts,
      schema: z.object({ parts: z.number() }),
      pdfEngine: 'native',
    });
    expect(o.object.parts).toBe(4);
    expect(getFakeAiRequests().at(-1)?.pdfEngine).toBe('native');

    const s = streamText({
      feature: 'syllabus',
      task: 'syllabus.mm_stream',
      caller,
      messages: [{ role: 'user', content: parts }],
    });
    const final = await s.final;
    expect(final.text).toContain('Read this syllabus.');
  });

  it('rejects malformed parts before calling the provider', async () => {
    const before = getFakeAiRequests().length;
    await expect(
      generateText({
        feature: 'syllabus',
        task: 'syllabus.bad',
        caller,
        prompt: [{ type: 'image', url: 'http://insecure.example/x.png' }],
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    await expect(
      generateText({
        feature: 'syllabus',
        task: 'syllabus.bad',
        caller,
        prompt: [{ type: 'file', filename: 'x.pdf', data: 'data:text/plain;base64,AAAA' }],
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(getFakeAiRequests().length).toBe(before);
  });
});
