import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { connection } from 'next/server';
import type { z } from 'zod';
import { resolveAuth, type AuthContextFor, type AuthKind } from '@/lib/actions/resolve-auth';
import { getEnv } from '@/lib/env';
import {
  AppError,
  featureDisabled,
  fromZodError,
  isAppError,
  isNextControlFlowError,
  toPublicError,
  unauthenticated,
  validation,
} from '@/lib/errors';
import { isPlatformEnabled } from '@/lib/features/engine';
import type { FeatureKey } from '@/lib/features/keys';
import { childLogger, errorForLog, newRequestId, type Logger } from '@/lib/logger';

export { getRequestPathname, getRequestUrlPath } from './pathname';

/**
 * Route handler wrapper. JSON envelope `{ ok: true, data } | { ok: false, error }`, correct status codes,
 * `x-request-id` on every response.
 *
 *   export const GET = defineRoute({ auth: 'teacher', feature: 'scheduling', query: zQuery,
 *     handler: async ({ query, ctx }) => listClasses(ctx, query) });
 *
 * Auth kinds: the action kinds plus `cron` (Authorization: Bearer CRON_SECRET) and `none` (the handler verifies
 * the caller itself, e.g. signed webhooks — use `rawBody: true`). Return a `Response` to bypass the envelope
 * (redirects, streams, files).
 */
export type RouteAuth = AuthKind | 'cron' | 'none';

type RouteCtx<A extends RouteAuth> = A extends AuthKind ? AuthContextFor<A> : { kind: A };

export interface RouteArgs<A extends RouteAuth, Q, B, P> {
  request: Request;
  ctx: RouteCtx<A>;
  query: Q;
  body: B;
  params: P;
  requestId: string;
  log: Logger;
}

export interface RouteDefinition<
  A extends RouteAuth,
  QS extends z.ZodType | undefined,
  BS extends z.ZodType | undefined,
  PS extends z.ZodType | undefined,
  Raw extends boolean,
  O,
> {
  name: string;
  auth: A;
  feature?: FeatureKey;
  query?: QS;
  body?: BS;
  params?: PS;
  /** Give the handler the raw text body (for signature verification); `body` schema is then ignored. */
  rawBody?: Raw;
  /** Max JSON/raw body size in bytes (default 1 MiB). */
  maxBodyBytes?: number;
  handler: (
    args: RouteArgs<
      A,
      QS extends z.ZodType ? z.output<QS> : undefined,
      Raw extends true ? string : BS extends z.ZodType ? z.output<BS> : undefined,
      PS extends z.ZodType ? z.output<PS> : undefined
    >,
  ) => Promise<O | Response>;
}

export type RouteHandler = (
  request: Request,
  context: { params: Promise<Record<string, string | string[] | undefined>> },
) => Promise<Response>;

const DEFAULT_MAX_BODY = 1024 * 1024;

/** What a route handler was declared with — read by the security and feature-matrix tests. */
export interface RouteInfo {
  name: string;
  auth: RouteAuth;
  feature: FeatureKey | undefined;
}

const routeInfo = new WeakMap<object, RouteInfo>();

/** The declaration behind a handler made with `defineRoute`, or undefined for anything else. */
export function describeRoute(value: unknown): RouteInfo | undefined {
  return typeof value === 'function' ? routeInfo.get(value) : undefined;
}

export function defineRoute<
  A extends RouteAuth,
  O,
  QS extends z.ZodType | undefined = undefined,
  BS extends z.ZodType | undefined = undefined,
  PS extends z.ZodType | undefined = undefined,
  Raw extends boolean = false,
>(def: RouteDefinition<A, QS, BS, PS, Raw, O>): RouteHandler {
  const handler: RouteHandler = async (request, context) => {
    const requestId = request.headers.get('x-request-id')?.slice(0, 64) || newRequestId();
    let log = childLogger({ requestId, route: def.name, feature: def.feature });
    try {
      await connection(); // always dynamic: never prerender an API route

      const ctx = await resolveRouteAuth(def.auth, def.feature, request);
      if ('userId' in ctx && typeof ctx.userId === 'string') log = log.child({ userId: ctx.userId });

      const params = def.params ? parseWith(def.params, await context.params, 'params') : undefined;
      const query = def.query
        ? parseWith(def.query, Object.fromEntries(new URL(request.url).searchParams), 'query')
        : undefined;

      let body: unknown = undefined;
      const max = def.maxBodyBytes ?? DEFAULT_MAX_BODY;
      if (def.rawBody) body = await readText(request, max);
      else if (def.body) body = parseWith(def.body, await readJson(request, max), 'body');

      const result = await def.handler({
        request,
        ctx: ctx as RouteCtx<A>,
        query: query as never,
        body: body as never,
        params: params as never,
        requestId,
        log,
      });
      if (result instanceof Response) {
        try {
          result.headers.set('x-request-id', requestId);
        } catch {
          // Response.redirect() and fetch responses have immutable headers; the id is optional there.
        }
        return result;
      }
      return json({ ok: true, data: result ?? null }, 200, requestId);
    } catch (error) {
      if (isNextControlFlowError(error)) throw error;
      if (isAppError(error)) {
        if (error.status >= 500) log.error({ code: error.code, err: errorForLog(error) }, 'route failed');
        else log.info({ code: error.code, reason: error.message }, 'route rejected');
      } else {
        log.error({ err: errorForLog(error) }, 'route crashed');
      }
      const status = isAppError(error) ? error.status : 500;
      const res = json({ ok: false, error: toPublicError(error, requestId) }, status, requestId);
      if (isAppError(error) && error.retryAfterSec !== undefined) {
        res.headers.set('retry-after', String(error.retryAfterSec));
      }
      return res;
    }
  };
  routeInfo.set(handler, { name: def.name, auth: def.auth, feature: def.feature });
  return handler;
}

async function resolveRouteAuth(auth: RouteAuth, feature: FeatureKey | undefined, request: Request) {
  if (auth === 'none' || auth === 'cron') {
    if (auth === 'cron') verifyCronSecret(request);
    // No caller identity: only the platform switch can be checked (handlers re-check per tenant).
    if (feature && !(await isPlatformEnabled(feature))) throw featureDisabled(feature);
    return { kind: auth };
  }
  const orgId =
    auth === 'institute-admin' ? (new URL(request.url).searchParams.get('orgId') ?? undefined) : undefined;
  return resolveAuth(auth, feature, orgId);
}

/** Checks `Authorization: Bearer <CRON_SECRET>` in constant time. Without a secret only non-production allows it. */
export function verifyCronSecret(request: Request): void {
  const secret = getEnv().jobs.cronSecret;
  if (!secret) {
    if (getEnv().isProd) throw unauthenticated();
    return;
  }
  const header = request.headers.get('authorization') ?? '';
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new AppError('UNAUTHENTICATED', { message: 'Invalid cron secret.', retryable: false });
  }
}

function parseWith<S extends z.ZodType>(schema: S, value: unknown, where: string): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw fromZodError(r.error, `Invalid request ${where}.`);
  return r.data;
}

async function readText(request: Request, max: number): Promise<string> {
  const len = Number(request.headers.get('content-length') ?? '0');
  if (len > max)
    throw new AppError('VALIDATION', { message: 'Request body is too large.', retryable: false });
  const text = await request.text();
  if (Buffer.byteLength(text) > max) {
    throw new AppError('VALIDATION', { message: 'Request body is too large.', retryable: false });
  }
  return text;
}

async function readJson(request: Request, max: number): Promise<unknown> {
  const text = await readText(request, max);
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw validation({ _form: ['Body must be valid JSON'] }, 'Invalid JSON body.');
  }
}

export function json(payload: unknown, status = 200, requestId?: string): Response {
  const res = Response.json(payload, { status });
  res.headers.set('cache-control', 'no-store');
  if (requestId) res.headers.set('x-request-id', requestId);
  return res;
}
