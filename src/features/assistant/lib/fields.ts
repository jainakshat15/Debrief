import type { EditableField } from './types';

/**
 * "Change" on a confirm card: which parts of an action's input the teacher can edit, derived from the tool's JSON
 * schema (zod → JSON Schema, input side) and the proposed values. Simple values only (text, numbers, yes/no, dates,
 * times, choices), at the top level or one object deep; ids and lists stay as proposed. Pure.
 */
type Json = Record<string, unknown>;

const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';
const MAX_FIELDS = 12;

function label(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();
  const text = spaced
    .replace(/\bmin\b/, '(minutes)')
    .replace(/\bai\b/, 'AI')
    .replace(/\burl\b/, 'link');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function unwrap(schema: Json): Json {
  const alt = (schema.anyOf ?? schema.oneOf) as Json[] | undefined;
  if (Array.isArray(alt)) {
    const nonNull = alt.find((a) => a.type !== 'null');
    if (nonNull) return { ...nonNull, ...(schema.default !== undefined ? { default: schema.default } : {}) };
  }
  return schema;
}

function fieldType(schema: Json): EditableField['type'] | null {
  if (Array.isArray(schema.enum) && schema.enum.every((v) => typeof v === 'string')) return 'select';
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
  if (type === 'boolean') return 'boolean';
  if (type === 'number' || type === 'integer') return 'number';
  if (type === 'string') {
    if (schema.format === 'date-time') return 'datetime';
    if (schema.format === 'date' || schema.pattern === DATE_PATTERN) return 'date';
    if (typeof schema.pattern === 'string' && schema.pattern.includes(':[0-5]')) return 'time';
    if (typeof schema.maxLength === 'number' && schema.maxLength > 300) return 'longtext';
    return 'text';
  }
  return null;
}

function isIdKey(key: string): boolean {
  return /(^id$|Id$|Ids$)/.test(key);
}

function collect(schema: Json, value: unknown, prefix: string, depth: number, out: EditableField[]): void {
  const props = (schema.properties ?? {}) as Record<string, Json>;
  const required = new Set((schema.required ?? []) as string[]);
  const current = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  for (const [key, raw] of Object.entries(props)) {
    if (out.length >= MAX_FIELDS || isIdKey(key)) continue;
    const prop = unwrap(raw);
    const path = prefix ? `${prefix}.${key}` : key;
    if (prop.type === 'object') {
      // Only objects the proposal actually filled in (e.g. assignment `fields`), never optional extras.
      if (depth === 0 && current[key] && typeof current[key] === 'object')
        collect(prop, current[key], path, 1, out);
      continue;
    }
    const type = fieldType(prop);
    if (!type) continue;
    const v = current[key];
    const fieldValue =
      typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
        ? v
        : v === undefined && prop.default !== undefined && typeof prop.default !== 'object'
          ? (prop.default as string | number | boolean)
          : null;
    out.push({
      path,
      label: label(key),
      type,
      value: fieldValue,
      ...(type === 'select' ? { options: prop.enum as string[] } : {}),
      required: required.has(key) && prop.default === undefined,
    });
  }
}

export function editableFields(inputSchema: Json, input: unknown): EditableField[] {
  const out: EditableField[] = [];
  collect(unwrap(inputSchema), input, '', 0, out);
  // What it is called comes first (title, name, message), then everything else in schema order.
  const lead = (f: EditableField) => (/^(title|name|body|text)$/.test(f.path.split('.').pop() ?? '') ? 0 : 1);
  return out
    .map((f, i) => ({ f, i }))
    .sort((a, b) => lead(a.f) - lead(b.f) || a.i - b.i)
    .map((x) => x.f);
}

/** Returns a copy of `input` with the edited values set at their dot paths (only paths of `fields`). */
export function applyFieldValues(
  input: unknown,
  fields: readonly EditableField[],
  values: Record<string, string | number | boolean | null>,
): Record<string, unknown> {
  const copy = structuredClone((input && typeof input === 'object' ? input : {}) as Record<string, unknown>);
  for (const field of fields) {
    if (!(field.path in values)) continue;
    const parts = field.path.split('.');
    let target: Record<string, unknown> = copy;
    for (const part of parts.slice(0, -1)) {
      const next = target[part];
      if (!next || typeof next !== 'object') target[part] = {};
      target = target[part] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1]!;
    const raw = values[field.path];
    if (raw === null || raw === '') {
      if (field.required) target[last] = raw === null ? null : '';
      else delete target[last];
      continue;
    }
    target[last] = field.type === 'number' && typeof raw === 'string' ? Number(raw) : raw;
  }
  return copy;
}
