// Question CSV parsing and validation. Pure functions, no Firebase.
import { parseCsv } from '../../api/_shared/student-import';

export const REQUIRED_HEADERS = [
  'question', 'optionA', 'optionB', 'optionC', 'optionD', 'answer', 'subject', 'topic', 'difficulty', 'explanation',
] as const;
export const OPTIONAL_HEADERS = ['type', 'subtopic', 'course', 'marks', 'negativeMarks', 'source', 'year', 'tags'] as const;
export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
// CODING questions need test cases, which a CSV row cannot carry.
export const IMPORTABLE_TYPES = ['MCQ', 'MSQ', 'NUMERICAL', 'TRUE_FALSE'] as const;
export const MAX_QUESTION_ROWS = 2000;

export type Difficulty = (typeof DIFFICULTIES)[number];
export type QuestionType = (typeof IMPORTABLE_TYPES)[number] | 'CODING';

export interface QuestionInput {
  question: string;
  type: QuestionType;
  options: string[];
  /** MCQ/MSQ: option indexes. TRUE_FALSE: [0] is True, [1] is False. NUMERICAL: the number. */
  answer: number[];
  subject: string;
  topic: string;
  subtopic: string;
  course: string;
  difficulty: Difficulty;
  explanation: string;
  marks: number;
  negativeMarks: number;
  source: string;
  year: number | null;
  tags: string[];
}

export interface QuestionRow {
  line: number;
  raw: Record<string, string>;
  value: QuestionInput | null;
  errors: string[];
}

export interface Subject { name: string; topics: string[] }

const LETTERS = ['A', 'B', 'C', 'D'];
const clean = (s: string) => s.trim().replace(/\s+/g, ' ');
const same = (a: string, b: string) => clean(a).toLowerCase() === clean(b).toLowerCase();

export function validateQuestion(raw: Record<string, string>): { value: QuestionInput | null; errors: string[] } {
  const text = (key: string) => (raw[key] ?? '').trim();
  const errors: string[] = [];

  for (const key of ['question', 'answer', 'subject', 'topic', 'difficulty']) {
    if (!text(key)) errors.push(`${key} is required`);
  }
  if (text('question').length > 5000) errors.push('question is too long');
  if (text('explanation').length > 5000) errors.push('explanation is too long');
  for (const key of ['subject', 'topic', 'subtopic', 'course', 'source']) {
    if (text(key).length > 120) errors.push(`${key} is too long`);
  }

  const type = (text('type') || 'MCQ').toUpperCase().replace(/[\s/-]+/g, '_') as QuestionType;
  if (!(IMPORTABLE_TYPES as readonly string[]).includes(type)) {
    errors.push(`type must be one of ${IMPORTABLE_TYPES.join(', ')}`);
  }
  const difficulty = text('difficulty').toUpperCase() as Difficulty;
  if (text('difficulty') && !DIFFICULTIES.includes(difficulty)) errors.push('difficulty must be EASY, MEDIUM or HARD');

  const given = LETTERS.map((l) => text(`option${l}`));
  const answerText = text('answer').toUpperCase();
  let options: string[] = [];
  let answer: number[] = [];

  if (type === 'MCQ' || type === 'MSQ') {
    const filled = given.filter(Boolean).length;
    options = given.slice(0, filled);
    if (filled < 2) errors.push('at least optionA and optionB are required');
    else if (options.some((o) => !o)) errors.push('options must be filled in order with no gaps');
    if (new Set(options.map((o) => clean(o).toLowerCase())).size !== options.length) errors.push('two options are identical');
    if (options.some((o) => o.length > 1000)) errors.push('an option is too long');

    const letters = answerText.split(/[|;,\s]+/).filter(Boolean);
    answer = [...new Set(letters.map((l) => LETTERS.indexOf(l)))].sort();
    if (answerText) {
      if (answer.some((i) => i < 0 || !options[i])) errors.push('answer must name a filled option (A–D)');
      if (type === 'MCQ' && letters.length !== 1) errors.push('MCQ needs exactly one answer');
    }
  } else if (type === 'TRUE_FALSE') {
    options = ['True', 'False'];
    if (given.some(Boolean)) errors.push('leave the options empty for TRUE_FALSE');
    if (answerText && !['TRUE', 'FALSE'].includes(answerText)) errors.push('answer must be TRUE or FALSE');
    answer = [answerText === 'TRUE' ? 0 : 1];
  } else if (type === 'NUMERICAL') {
    if (given.some(Boolean)) errors.push('leave the options empty for NUMERICAL');
    if (answerText && !Number.isFinite(Number(answerText))) errors.push('answer must be a number');
    answer = [Number(answerText)];
  }

  const number = (key: string, fallback: number) => {
    if (!text(key)) return fallback;
    const n = Number(text(key));
    if (!Number.isFinite(n) || n < 0 || n > 100) errors.push(`${key} must be a number from 0 to 100`);
    return n;
  };
  const marks = number('marks', 1);
  const negativeMarks = number('negativeMarks', 0);

  const year = text('year') ? Number(text('year')) : null;
  if (year !== null && !(Number.isInteger(year) && year >= 1950 && year <= 2100)) errors.push('year is not valid');

  if (errors.length) return { value: null, errors };
  return {
    errors,
    value: {
      question: text('question'),
      type,
      options,
      answer,
      subject: clean(text('subject')),
      topic: clean(text('topic')),
      subtopic: clean(text('subtopic')),
      course: clean(text('course')),
      difficulty,
      explanation: text('explanation'),
      marks,
      negativeMarks,
      source: clean(text('source')),
      year,
      tags: text('tags').split(/[|;,]/).map(clean).filter(Boolean).slice(0, 20),
    },
  };
}

/** Identity of a question for duplicate detection: type, wording and options in any order. */
export async function questionId(q: Pick<QuestionInput, 'type' | 'question' | 'options'>): Promise<string> {
  const norm = (s: string) => clean(s.normalize('NFKC')).toLowerCase();
  const key = JSON.stringify([q.type, norm(q.question), q.options.map(norm).sort()]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseQuestionCsv(text: string): { rows: QuestionRow[]; fileError: string | null } {
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (error) {
    return { rows: [], fileError: (error as Error).message };
  }
  if (!table.length) return { rows: [], fileError: 'The file is empty.' };

  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED_HEADERS.filter((h) => !header.includes(h.toLowerCase()));
  if (missing.length) return { rows: [], fileError: `Missing column(s): ${missing.join(', ')}` };
  const known = [...REQUIRED_HEADERS, ...OPTIONAL_HEADERS];
  const unknown = table[0].filter((h) => h.trim() && !known.some((k) => same(k, h)));
  if (unknown.length) return { rows: [], fileError: `Unknown column(s): ${unknown.join(', ')}` };

  const rows: QuestionRow[] = [];
  table.slice(1).forEach((cells, index) => {
    if (cells.every((c) => !c.trim())) return;
    const raw = Object.fromEntries(known.map((h) => [h, (cells[header.indexOf(h.toLowerCase())] ?? '').trim()]));
    const { value, errors } = validateQuestion(raw);
    // An unquoted comma shifts every later cell; say so instead of guessing.
    if (cells.slice(header.length).some((c) => c.trim())) errors.push('too many cells (quote text that contains commas)');
    rows.push({ line: index + 2, raw, value: errors.length ? null : value, errors });
  });

  if (!rows.length) return { rows, fileError: 'The file has a header but no rows.' };
  if (rows.length > MAX_QUESTION_ROWS) return { rows: [], fileError: `Import at most ${MAX_QUESTION_ROWS} questions at a time.` };
  return { rows, fileError: null };
}

/**
 * Checks subject and topic against the exam's list and adopts its spelling.
 * With `allowNew`, unknown names are collected into the returned list instead of rejected.
 */
export function applyTaxonomy(
  value: QuestionInput, subjects: Subject[], allowNew: boolean,
): { value: QuestionInput; error: string | null; subjects: Subject[] } {
  let subject = subjects.find((s) => same(s.name, value.subject));
  if (!subject) {
    if (!allowNew) return { value, error: `unknown subject "${value.subject}"`, subjects };
    subject = { name: value.subject, topics: [] };
    subjects = [...subjects, subject];
  }
  let topic = subject.topics.find((t) => same(t, value.topic));
  if (!topic) {
    if (!allowNew) return { value, error: `unknown topic "${value.topic}" in ${subject.name}`, subjects };
    topic = value.topic;
    const updated = { name: subject.name, topics: [...subject.topics, topic] };
    subjects = subjects.map((s) => (s === subject ? updated : s));
  }
  return { value: { ...value, subject: subject.name, topic }, error: null, subjects };
}
