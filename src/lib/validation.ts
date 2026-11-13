import { z } from 'zod';
import { isValidTimeZone } from './dates';
import type { IdPrefix } from './ids';

/** Common zod pieces shared by forms, actions and routes. Isomorphic. */

/** A prefixed id, optionally of one entity: `zId('cls')`. */
export const zId = (prefix?: IdPrefix) =>
  z
    .string()
    .trim()
    .regex(prefix ? new RegExp(`^${prefix}_[0-9a-z]{26}$`) : /^[a-z]{2,4}_[0-9a-z]{26}$/, 'Invalid id');

export const zEmail = z
  .string()
  .trim()
  .min(3, 'Enter an email address')
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'))
  .transform((v) => v.toLowerCase());

export const zSlug = z
  .string()
  .trim()
  .min(2, 'At least 2 characters')
  .max(48, 'At most 48 characters')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes');

/** Required trimmed text. */
export const zText = (max = 200, label = 'This field') =>
  z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long (max ${max})`);

/** Optional trimmed text; empty string becomes undefined. */
export const zOptionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max, `Too long (max ${max})`)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

export const zTimeZone = z.string().refine(isValidTimeZone, 'Unknown time zone');

export const zHttpUrl = z
  .string()
  .trim()
  .url('Enter a valid link')
  .refine((v) => /^https?:\/\//i.test(v), 'Link must start with http:// or https://');

export const zDateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const zTimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const zPagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type Pagination = z.infer<typeof zPagination>;

export function toLimitOffset({ page, pageSize }: Pagination) {
  return { limit: pageSize, offset: (page - 1) * pageSize };
}

export const zDateRange = z
  .object({ from: z.coerce.date(), to: z.coerce.date() })
  .refine((r) => r.from.getTime() <= r.to.getTime(), { message: 'Start must be before end', path: ['to'] });
export type DateRange = z.infer<typeof zDateRange>;

/** Accepts "true"/"false"/"1"/"0"/"on" from forms and search params. */
export const zBoolish = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0', 'on', 'off'])])
  .transform((v) => v === true || v === 'true' || v === '1' || v === 'on');
