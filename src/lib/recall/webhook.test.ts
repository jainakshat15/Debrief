import { randomBytes } from 'node:crypto';
import { Webhook } from 'svix';
import { describe, expect, it } from 'vitest';
import { isAppError } from '@/lib/errors';
import { signRecallWebhook, verifyRecallWebhook } from './webhook';

const secret = `whsec_${randomBytes(32).toString('base64')}`;
const otherSecret = `whsec_${randomBytes(32).toString('base64')}`;
const body = JSON.stringify({
  event: 'bot.done',
  data: { data: { code: 'done' }, bot: { id: 'b1', metadata: {} } },
});
const now = new Date('2026-11-14T10:00:00Z');
const ts = Math.floor(now.getTime() / 1000);

function expectRejected(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    expect(isAppError(error) && error.code).toBe('UNAUTHENTICATED');
    return;
  }
  throw new Error('expected verification to fail');
}

describe('verifyRecallWebhook', () => {
  it('accepts a valid webhook-* signature', () => {
    const headers = signRecallWebhook({ secret, rawBody: body, id: 'msg_1', timestamp: ts });
    expect(verifyRecallWebhook({ headers, rawBody: body, secrets: [secret], now })).toEqual({
      id: 'msg_1',
      timestamp: ts,
    });
  });

  it('accepts a Headers instance (case-insensitive)', () => {
    const h = signRecallWebhook({ secret, rawBody: body, id: 'msg_2', timestamp: ts });
    const headers = new Headers({
      'Webhook-Id': h['webhook-id'] ?? '',
      'Webhook-Timestamp': h['webhook-timestamp'] ?? '',
      'Webhook-Signature': h['webhook-signature'] ?? '',
    });
    expect(verifyRecallWebhook({ headers, rawBody: body, secrets: [secret], now }).id).toBe('msg_2');
  });

  it('accepts signatures produced by the svix library (svix-* and webhook-* headers)', () => {
    const wh = new Webhook(secret);
    const signature = wh.sign('msg_svix', now, body);
    const svixHeaders = { 'svix-id': 'msg_svix', 'svix-timestamp': String(ts), 'svix-signature': signature };
    expect(verifyRecallWebhook({ headers: svixHeaders, rawBody: body, secrets: [secret], now }).id).toBe(
      'msg_svix',
    );
    const unbranded = {
      'webhook-id': 'msg_svix',
      'webhook-timestamp': String(ts),
      'webhook-signature': signature,
    };
    expect(verifyRecallWebhook({ headers: unbranded, rawBody: body, secrets: [secret], now }).id).toBe(
      'msg_svix',
    );
    // And svix accepts what we sign.
    const ours = signRecallWebhook({
      secret,
      rawBody: body,
      id: 'msg_ours',
      timestamp: Math.floor(Date.now() / 1000),
    });
    expect(() => wh.verify(body, ours)).not.toThrow();
  });

  it('rejects a tampered body', () => {
    const headers = signRecallWebhook({ secret, rawBody: body, id: 'msg_1', timestamp: ts });
    expectRejected(() => verifyRecallWebhook({ headers, rawBody: `${body} `, secrets: [secret], now }));
  });

  it('rejects the wrong secret', () => {
    const headers = signRecallWebhook({ secret, rawBody: body, id: 'msg_1', timestamp: ts });
    expectRejected(() => verifyRecallWebhook({ headers, rawBody: body, secrets: [otherSecret], now }));
  });

  it('accepts any matching v1 signature and any configured secret (rotation)', () => {
    const a = signRecallWebhook({ secret, rawBody: body, id: 'msg_r', timestamp: ts })['webhook-signature'];
    const b = signRecallWebhook({ secret: otherSecret, rawBody: body, id: 'msg_r', timestamp: ts })[
      'webhook-signature'
    ];
    const headers = {
      'webhook-id': 'msg_r',
      'webhook-timestamp': String(ts),
      'webhook-signature': `${a} ${b}`,
    };
    expect(verifyRecallWebhook({ headers, rawBody: body, secrets: [otherSecret], now }).id).toBe('msg_r');
    const single = { ...headers, 'webhook-signature': b ?? '' };
    expect(
      verifyRecallWebhook({ headers: single, rawBody: body, secrets: [secret, otherSecret], now }).id,
    ).toBe('msg_r');
  });

  it('ignores non-v1 entries', () => {
    const sig =
      signRecallWebhook({ secret, rawBody: body, id: 'msg_v', timestamp: ts })['webhook-signature'] ?? '';
    const v2 = sig.replace(/^v1,/, 'v2,');
    const headers = { 'webhook-id': 'msg_v', 'webhook-timestamp': String(ts), 'webhook-signature': v2 };
    expectRejected(() => verifyRecallWebhook({ headers, rawBody: body, secrets: [secret], now }));
  });

  it('rejects timestamps outside the tolerance', () => {
    const headers = signRecallWebhook({ secret, rawBody: body, id: 'msg_t', timestamp: ts - 301 });
    expectRejected(() => verifyRecallWebhook({ headers, rawBody: body, secrets: [secret], now }));
    const future = signRecallWebhook({ secret, rawBody: body, id: 'msg_t', timestamp: ts + 301 });
    expectRejected(() => verifyRecallWebhook({ headers: future, rawBody: body, secrets: [secret], now }));
  });

  it('rejects missing headers and missing/invalid secrets', () => {
    expectRejected(() => verifyRecallWebhook({ headers: {}, rawBody: body, secrets: [secret], now }));
    const headers = signRecallWebhook({ secret, rawBody: body, id: 'msg_1', timestamp: ts });
    expectRejected(() => verifyRecallWebhook({ headers, rawBody: body, secrets: [], now }));
    expectRejected(() => verifyRecallWebhook({ headers, rawBody: body, secrets: ['not-a-whsec'], now }));
  });
});
