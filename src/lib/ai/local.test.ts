import { describe, expect, it } from 'vitest';
import { fitChat, localBody, localInputChars, type LocalModel } from './local';
import type { AiMessage, ProviderRequest } from './types';

const local: LocalModel = {
  userId: 'u',
  runtime: 'builtin',
  model: 'ai-quick',
  label: 'Debrief AI Quick',
  contextTokens: 16_384,
  lastSeenAt: null,
};
const long = 'word '.repeat(3000);
const chat: AiMessage[] = [
  { role: 'system', content: 'S' },
  { role: 'user', content: `first ${long}` },
  { role: 'assistant', content: '', toolCalls: [{ id: '1', name: 'f', arguments: '{}' }] },
  { role: 'tool', toolCallId: '1', content: long },
  { role: 'assistant', content: 'A' },
  { role: 'user', content: 'last' },
];

describe('what a model on the computer is sent', () => {
  it('keeps a short chat as it is', () => {
    expect(fitChat(chat, 50_000)).toEqual(chat);
  });
  it('shortens old results first, then drops whole turns, never the last one', () => {
    const cut = fitChat(chat, 6000);
    expect(cut).toHaveLength(6);
    expect(cut[3]?.content.length).toBeLessThan(3100);
    expect(fitChat(chat, 1000)).toEqual([chat[0], chat[5]]);
    expect(fitChat(chat, 1)).toEqual([chat[0], chat[5]]);
  });
  it('asks a too long "correct your answer" again from the start, never without the text', () => {
    const ask: AiMessage[] = [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'word '.repeat(9000) },
    ];
    const repair: AiMessage[] = [...ask, { role: 'assistant', content: 'x'.repeat(12_000) }, { role: 'user', content: 'Again' }];
    const req: ProviderRequest = {
      task: 't',
      model: 'm',
      messages: repair,
      maxTokens: 3500,
      responseFormat: { name: 'n', schema: {}, strict: false },
    };
    expect(localBody(local, req).body.messages).toHaveLength(2);
    const short = [ask[0], { role: 'user', content: 'short' }, ...repair.slice(2)] as AiMessage[];
    expect(localBody(local, { ...req, messages: short }).body.messages).toHaveLength(4);
  });
  it('fits the text features are told to send, in English and Hindi, with room for the answer', () => {
    const chars = localInputChars(local.contextTokens);
    const req = (content: string): ProviderRequest => ({ task: 't', model: 'm', messages: [{ role: 'user', content }], maxTokens: 8000 });
    for (const text of ['word ', 'पाठ '])
      expect(localBody(local, req(text.repeat(chars / text.length))).body).toMatchObject({ max_tokens: 3500 });
  });
});
