import { z } from 'zod';

/**
 * Roster CSV parsing (isomorphic, pure). Accepts a header row with `name` and `email` columns (any order, any case;
 * "full name", "student", "e-mail" also work) or, without a header, `name,email` per line. Quoted fields with commas
 * and doubled quotes are supported.
 */

export interface RosterRow {
  line: number;
  name: string;
  email: string;
}

export interface RosterRowError {
  line: number;
  raw: string;
  message: string;
}

export interface RosterParseResult {
  rows: RosterRow[];
  errors: RosterRowError[];
  /** Emails that appeared more than once (later lines skipped). */
  duplicates: RosterRowError[];
}

export const MAX_ROSTER_ROWS = 500;

const emailSchema = z.email();

/** Splits one CSV line into fields. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';' || ch === '\t') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((f) => f.trim());
}

const NAME_HEADERS = ['name', 'full name', 'fullname', 'student', 'student name'];
const EMAIL_HEADERS = ['email', 'e-mail', 'email address', 'mail'];

export function parseRosterCsv(text: string): RosterParseResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const rows: RosterRow[] = [];
  const errors: RosterRowError[] = [];
  const duplicates: RosterRowError[] = [];
  const seen = new Set<string>();

  let nameIdx = 0;
  let emailIdx = 1;
  let start = 0;
  const firstContent = lines.findIndex((l) => l.trim() !== '');
  if (firstContent >= 0) {
    const header = splitCsvLine(lines[firstContent] ?? '').map((h) => h.toLowerCase());
    const n = header.findIndex((h) => NAME_HEADERS.includes(h));
    const e = header.findIndex((h) => EMAIL_HEADERS.includes(h));
    if (e >= 0) {
      emailIdx = e;
      nameIdx = n >= 0 ? n : -1;
      start = firstContent + 1;
    }
  }

  for (let i = start; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    if (raw.trim() === '') continue;
    const line = i + 1;
    if (rows.length >= MAX_ROSTER_ROWS) {
      errors.push({ line, raw, message: `Only ${MAX_ROSTER_ROWS} students can be imported at once` });
      continue;
    }
    const fields = splitCsvLine(raw);
    // A bare email per line works too.
    const single = fields.length === 1 ? (fields[0] ?? '') : null;
    const email = (single ?? fields[emailIdx] ?? '').toLowerCase();
    const nameField = single !== null ? '' : nameIdx >= 0 ? (fields[nameIdx] ?? '') : '';
    if (!email) {
      errors.push({ line, raw, message: 'Email is missing' });
      continue;
    }
    if (!emailSchema.safeParse(email).success) {
      errors.push({ line, raw, message: `“${email}” isn't a valid email` });
      continue;
    }
    if (seen.has(email)) {
      duplicates.push({ line, raw, message: `${email} appears more than once` });
      continue;
    }
    seen.add(email);
    const name = nameField.slice(0, 120) || nameFromEmail(email);
    rows.push({ line, name, email });
  }
  return { rows, errors, duplicates };
}

/** "sneha.iyer@x.com" → "Sneha Iyer" */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? email;
  return (
    local
      .split(/[._\-+]+/)
      .filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(' ') || email
  );
}
