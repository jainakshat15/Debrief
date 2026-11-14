import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AppError,
  ERROR_CODES,
  external,
  featureDisabled,
  fromZodError,
  HTTP_STATUS,
  httpStatusOf,
  internal,
  isNextControlFlowError,
  notFound,
  rateLimited,
  toPublicError,
  validation,
} from './errors';
import { fail, ok } from './result';

describe('AppError', () => {
  it('maps every code to an HTTP status', () => {
    for (const code of ERROR_CODES) expect(HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    expect(new AppError('NOT_FOUND').status).toBe(404);
    expect(featureDisabled('quizzes').status).toBe(403);
    expect(httpStatusOf(new Error('x'))).toBe(500);
  });

  it('marks retryability by code', () => {
    expect(external('recall').retryable).toBe(true);
    expect(rateLimited(30).retryable).toBe(true);
    expect(validation({ a: ['bad'] }).retryable).toBe(false);
    expect(featureDisabled('quizzes').retryable).toBe(false);
    expect(external('openrouter', undefined, { retryable: false }).retryable).toBe(false);
  });

  it('builds readable messages', () => {
    expect(notFound('Class').message).toBe('Class not found.');
    expect(featureDisabled('quizzes').feature).toBe('quizzes');
  });
});

describe('toPublicError', () => {
  it('never leaks internals of unknown errors', () => {
    const pub = toPublicError(new Error('relation "users" does not exist at SELECT …'), 'req_1');
    expect(pub).toEqual({ code: 'INTERNAL', message: expect.any(String), requestId: 'req_1' });
    expect(pub.message).not.toContain('relation');
  });

  it('hides INTERNAL AppError messages but keeps safe fields of others', () => {
    expect(toPublicError(internal('db exploded: password=secret')).message).not.toContain('secret');
    const pub = toPublicError(validation({ title: ['Required'] }, 'Check it'));
    expect(pub).toMatchObject({
      code: 'VALIDATION',
      message: 'Check it',
      fieldErrors: { title: ['Required'] },
    });
    expect(toPublicError(featureDisabled('summaries'))).toMatchObject({
      code: 'FEATURE_DISABLED',
      feature: 'summaries',
    });
    expect(toPublicError(rateLimited(12))).toMatchObject({ retryAfterSec: 12 });
    const ext = toPublicError(external('recall', new Error('token abc')));
    expect(ext).toMatchObject({ code: 'EXTERNAL_SERVICE', provider: 'recall' });
    expect(JSON.stringify(ext)).not.toContain('token abc');
  });
});

describe('fromZodError', () => {
  it('maps issue paths to dot keys and root issues to _form', () => {
    const schema = z.object({ title: z.string().min(1), items: z.array(z.object({ n: z.number() })) });
    const r = schema.safeParse({ title: '', items: [{ n: 'x' }] });
    expect(r.success).toBe(false);
    if (r.success) return;
    const err = fromZodError(r.error);
    expect(err.code).toBe('VALIDATION');
    expect(Object.keys(err.fieldErrors ?? {}).sort()).toEqual(['items.0.n', 'title']);
    const root = z.string().safeParse(1);
    if (!root.success) expect(fromZodError(root.error).fieldErrors).toHaveProperty('_form');
  });
});

describe('next control flow detection', () => {
  it('recognises redirect/notFound digests only', () => {
    expect(isNextControlFlowError({ digest: 'NEXT_REDIRECT;replace;/x;307;' })).toBe(true);
    expect(isNextControlFlowError({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })).toBe(true);
    expect(isNextControlFlowError(new Error('x'))).toBe(false);
    expect(isNextControlFlowError(null)).toBe(false);
  });
});

describe('result helpers', () => {
  it('wraps data and errors', () => {
    expect(ok(1)).toEqual({ ok: true, data: 1 });
    expect(fail({ code: 'NOT_FOUND', message: 'x' })).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'x' },
    });
  });
});
