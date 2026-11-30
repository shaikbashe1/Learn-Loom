// CSV parsing and member validation. Pure code shared by the browser (preview)
// and the server (which re-validates everything and trusts nothing from the client).

export const CSV_HEADERS = ['name', 'email', 'rollNumber', 'branch', 'year', 'section'] as const;
export const MAX_IMPORT_ROWS = 2000;
/** Rows per API request. */
export const BATCH_SIZE = 25;

export interface MemberInput {
  name: string;
  email: string;
  rollNumber: string;
  branch: string;
  year: number;
  section: string;
}

export interface ParsedRow {
  /** Line number in the file, counting the header as line 1. */
  line: number;
  raw: Record<string, string>;
  value: MemberInput | null;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLL_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,29}$/;

/** RFC 4180: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('The file has an unclosed quote.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function validateMember(raw: Record<string, unknown>): { value: MemberInput | null; errors: string[] } {
  const text = (key: string) => (typeof raw[key] === 'number' ? String(raw[key]) : typeof raw[key] === 'string' ? (raw[key] as string).trim() : '');
  const name = text('name');
  const email = text('email').toLowerCase();
  const rollNumber = text('rollNumber').toUpperCase();
  const branch = text('branch');
  const yearText = text('year');
  const section = text('section').toUpperCase();

  const errors: string[] = [];
  for (const [key, v] of Object.entries({ name, email, rollNumber, branch, year: yearText, section })) {
    if (!v) errors.push(`${key} is required`);
    else if (v.length > 120) errors.push(`${key} is too long`);
  }
  if (email && !EMAIL_RE.test(email)) errors.push('email is not valid');
  if (rollNumber && !ROLL_RE.test(rollNumber)) errors.push('rollNumber may use letters, digits and . _ / - (max 30)');
  const year = Number(yearText);
  if (yearText && !(Number.isInteger(year) && year >= 1 && year <= 6)) errors.push('year must be a number from 1 to 6');

  return errors.length ? { value: null, errors } : { value: { name, email, rollNumber, branch, year, section }, errors };
}

/** Parses a file and flags rows that repeat an email or roll number seen earlier in it. */
export function parseMemberCsv(text: string): { rows: ParsedRow[]; fileError: string | null } {
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (error) {
    return { rows: [], fileError: (error as Error).message };
  }
  if (!table.length) return { rows: [], fileError: 'The file is empty.' };

  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = CSV_HEADERS.filter((h) => !header.includes(h.toLowerCase()));
  if (missing.length) return { rows: [], fileError: `Missing column(s): ${missing.join(', ')}` };

  const rows: ParsedRow[] = [];
  const emails = new Set<string>();
  const rolls = new Set<string>();

  table.slice(1).forEach((cells, index) => {
    if (cells.every((c) => !c.trim())) return;
    const raw = Object.fromEntries(CSV_HEADERS.map((h) => [h, (cells[header.indexOf(h.toLowerCase())] ?? '').trim()]));
    const { value, errors } = validateMember(raw);
    const email = raw.email.toLowerCase();
    const roll = raw.rollNumber.toUpperCase();
    if (email && emails.has(email)) errors.push('duplicate email in this file');
    if (roll && rolls.has(roll)) errors.push('duplicate rollNumber in this file');
    emails.add(email);
    rolls.add(roll);
    rows.push({ line: index + 2, raw, value: errors.length ? null : value, errors });
  });

  if (!rows.length) return { rows, fileError: 'The file has a header but no rows.' };
  if (rows.length > MAX_IMPORT_ROWS) return { rows: [], fileError: `Import at most ${MAX_IMPORT_ROWS} rows at a time.` };
  return { rows, fileError: null };
}
