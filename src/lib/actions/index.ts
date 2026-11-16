import 'server-only';
import { z } from 'zod';
import {
  fromZodError,
  isAppError,
  isNextControlFlowError,
  toPublicError,
  type PublicError,
} from '@/lib/errors';
import type { FeatureKey } from '@/lib/features/keys';
import { childLogger, errorForLog, newRequestId, type Logger } from '@/lib/logger';
import type { ActionResult } from '@/lib/result';
import { resolveAuth, type AuthContextFor, type AuthKind } from './resolve-auth';

export type { AuthKind, AuthContextFor } from './resolve-auth';

export interface ActionMeta {
  requestId: string;
  log: Logger;
}

export interface ActionDefinition<S extends z.ZodType, O, A extends AuthKind> {
  /** Stable name for logs and metrics, e.g. "scheduling.createClass". */
  name: string;
  input: S;
  auth: A;
  /** Blocks the action with FEATURE_DISABLED when the feature isn't effective for the caller. */
  feature?: FeatureKey;
  handler: (input: z.output<S>, ctx: AuthContextFor<A>, meta: ActionMeta) => Promise<O>;
}

/** The callable server action. Accepts a plain object (or FormData, converted to an object). */
export type ServerAction<I, O> = (input: I | FormData) => Promise<ActionResult<O>>;

/** What an action was declared with — read by the security and feature-matrix tests that enumerate every action. */
export interface ActionInfo {
  name: string;
  auth: AuthKind;
  feature: FeatureKey | undefined;
  input: z.ZodType;
}

const actionInfo = new WeakMap<object, ActionInfo>();

/** The declaration behind a server action made with `defineAction`, or undefined for anything else. */
export function describeAction(value: unknown): ActionInfo | undefined {
  return typeof value === 'function' ? actionInfo.get(value) : undefined;
}

/**
 * The only way to write a server action:
 *
 *   'use server';
 *   export const createClass = defineAction({
 *     name: 'scheduling.createClass', feature: 'scheduling', auth: 'teacher', input: createClassSchema,
 *     handler: async (input, ctx) => createClassService(ctx, input),
 *   });
 *
 * Pipeline: session → role → feature → zod → handler → ActionResult. Never throws to the client (except Next
 * redirect/notFound control flow). Unknown errors are logged with a request id and returned as INTERNAL.
 * For `auth: 'institute-admin'` the input must contain `orgId`.
 */
export function defineAction<S extends z.ZodType, O, A extends AuthKind>(
  def: ActionDefinition<S, O, A>,
): ServerAction<z.input<S>, O> {
  const action: ServerAction<z.input<S>, O> = async function action(rawInput) {
    const requestId = newRequestId();
    let log = childLogger({ requestId, action: def.name, feature: def.feature });
    try {
      const raw = rawInput instanceof FormData ? formDataToObject(rawInput) : rawInput;
      const parsed = def.input.safeParse(raw);
      // Auth runs before reporting validation errors so anonymous callers learn nothing about the input shape.
      const orgId = def.auth === 'institute-admin' ? extractOrgId(raw) : undefined;
      const ctx = await resolveAuth(def.auth, def.feature, orgId);
      if (!parsed.success) throw fromZodError(parsed.error);
      log = log.child({ userId: userIdOf(ctx), orgId: orgIdOf(ctx) });
      const data = await def.handler(parsed.data, ctx, { requestId, log });
      return { ok: true, data };
    } catch (error) {
      if (isNextControlFlowError(error)) throw error;
      return { ok: false, error: mapError(error, requestId, log) };
    }
  };
  actionInfo.set(action, { name: def.name, auth: def.auth, feature: def.feature, input: def.input });
  return action;
}

function mapError(error: unknown, requestId: string, log: Logger): PublicError {
  if (isAppError(error)) {
    if (error.status >= 500) log.error({ code: error.code, err: errorForLog(error) }, 'action failed');
    else log.info({ code: error.code, reason: error.message }, 'action rejected');
  } else {
    log.error({ err: errorForLog(error) }, 'action crashed');
  }
  return toPublicError(error, requestId);
}

function userIdOf(ctx: object): string | undefined {
  if ('userId' in ctx && typeof ctx.userId === 'string') return ctx.userId;
  if ('viewer' in ctx && ctx.viewer && typeof ctx.viewer === 'object' && 'userId' in ctx.viewer) {
    return typeof ctx.viewer.userId === 'string' ? ctx.viewer.userId : undefined;
  }
  return undefined;
}

function orgIdOf(ctx: object): string | undefined {
  return 'orgId' in ctx && typeof ctx.orgId === 'string' ? ctx.orgId : undefined;
}

function extractOrgId(raw: unknown): string | undefined {
  if (raw && typeof raw === 'object' && 'orgId' in raw && typeof raw.orgId === 'string') return raw.orgId;
  return undefined;
}

/** FormData → object. Repeated keys become arrays; `name[]` keys are always arrays; File values are kept. */
export function formDataToObject(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [rawKey, value] of form.entries()) {
    if (rawKey.startsWith('$ACTION')) continue;
    const isArray = rawKey.endsWith('[]');
    const key = isArray ? rawKey.slice(0, -2) : rawKey;
    const existing = out[key];
    if (isArray) out[key] = Array.isArray(existing) ? [...existing, value] : [value];
    else if (existing === undefined) out[key] = value;
    else out[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return out;
}

/** Schema for actions without input. */
export const noInput = z.object({}).strict().optional();
