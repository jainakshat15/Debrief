import type { FieldErrors, PublicError } from './errors';

/** What every server action returns. Never throws across the wire. */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: PublicError };

export function ok<T>(data: T): ActionResult<T>;
export function ok(): ActionResult<void>;
export function ok<T>(data?: T): ActionResult<T | undefined> {
  return { ok: true, data };
}

export function fail(error: PublicError): { ok: false; error: PublicError } {
  return { ok: false, error };
}

export function isOk<T>(result: ActionResult<T>): result is { ok: true; data: T } {
  return result.ok;
}

export function fieldErrorsOf(result: ActionResult<unknown>): FieldErrors | undefined {
  return result.ok ? undefined : result.error.fieldErrors;
}
