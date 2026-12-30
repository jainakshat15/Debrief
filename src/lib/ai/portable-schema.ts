import type { JsonSchema } from './types';

const KEEP = new Set(['type', 'description', 'enum', 'const', 'items', 'properties', 'anyOf', '$ref', '$defs', 'definitions']);

/**
 * A JSON schema every company (and small models on a computer) accepts: each object lists all its keys as required and
 * allows no others, a key that could be missing may be null instead, and limits such as "at most 5" are dropped, because
 * several refuse them. The full schema still checks the answer afterwards.
 */
export function portableSchema(schema: JsonSchema): JsonSchema {
  return clean(schema) as JsonSchema;
}

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== 'object') return node;
  const src = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'oneOf') out.anyOf = clean(v);
    else if (k === 'properties' || k === '$defs' || k === 'definitions') {
      out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([name, s]) => [name, clean(s)]));
    } else if (KEEP.has(k)) out[k] = k === 'enum' || k === 'const' || k === 'type' ? v : clean(v);
  }
  if (out.properties) {
    const props = out.properties as Record<string, Record<string, unknown>>;
    const required = new Set(Array.isArray(src.required) ? (src.required as string[]) : []);
    for (const [name, s] of Object.entries(props)) if (!required.has(name)) props[name] = orNull(s);
    out.required = Object.keys(props);
    out.additionalProperties = false;
  }
  return out;
}

function orNull(s: Record<string, unknown>): Record<string, unknown> {
  if (typeof s.type === 'string' && !s.enum && s.type !== 'object') return { ...s, type: [s.type, 'null'] };
  if (Array.isArray(s.anyOf)) return { ...s, anyOf: [...(s.anyOf as unknown[]), { type: 'null' }] };
  return { anyOf: [s, { type: 'null' }] };
}

/** Undoes "null instead of missing" for schemas that don't allow null. */
export function dropNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropNulls);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => [k, dropNulls(v)]),
  );
}
