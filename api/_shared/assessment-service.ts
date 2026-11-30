// Assessments and attempts. Server only (Admin SDK). Clients have no direct
// access to these collections, so every permission check lives here.
import { randomInt } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ServiceError } from './college-service';
import { grade, type GradedQuestion, type Response, type Result } from './grading';
import { addAttempt, emptyStats, summarize, type StudentStats } from './mastery';

const MAX_QUESTIONS = 200;
const MAX_POOL = 500;
/** Allowance for network delay after the timer ends. */
const GRACE_MS = 30_000;

export interface Caller {
  uid: string;
  name: string;
  email: string;
  orgId: string | null;
  isSuperAdmin: boolean;
  isCollegeAdmin: boolean;
  branch: string;
  year: number | null;
  section: string;
}

export interface Assessment {
  title: string;
  description: string;
  organizationId: string | null;
  exam: string;
  subject: string;
  topics: string[];
  difficulty: string;
  questionCount: number;
  durationMinutes: number;
  /** null keeps each question's own marks. */
  marks: number | null;
  negativeMarks: number | null;
  randomize: boolean;
  showAnswers: boolean;
  maxAttempts: number;
  startsAt: number | null;
  endsAt: number | null;
  /** Global assessments only: limit to these colleges. Empty means everyone. */
  orgIds: string[];
  audience: { branches: string[]; years: number[]; sections: string[] };
  status: 'published' | 'closed';
  pool: { id: string; org: string | null }[];
  createdBy: string;
}

interface AttemptQuestion extends GradedQuestion { question: string; options: string[]; explanation: string }

interface Attempt {
  userId: string;
  userName: string;
  userEmail: string;
  organizationId: string | null;
  assessmentId: string;
  assessmentOrg: string | null;
  title: string;
  number: number;
  status: 'in_progress' | 'submitted';
  startedAt: number;
  deadline: number;
  submittedAt: number | null;
  showAnswers: boolean;
  questions: AttemptQuestion[];
  responses: Record<string, Response>;
  result: Result | null;
}

const path = (org: string | null, name: string) => (org ? `organizations/${org}/${name}` : name);
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(v);

export async function resolveCaller(db: Firestore, uid: string): Promise<Caller> {
  const p = (await db.doc(`profiles/${uid}`).get()).data();
  if (!p || p.is_suspended === true) throw new ServiceError(403, 'Your account cannot use assessments');
  const orgId = typeof p.organization_id === 'string' ? p.organization_id : null;
  return {
    uid,
    name: String(p.full_name ?? ''),
    email: String(p.email ?? ''),
    orgId,
    isSuperAdmin: ['super_admin', 'admin'].includes(p.role),
    isCollegeAdmin: !!orgId && ['college_admin', 'org_admin'].includes(p.role),
    branch: String(p.branch ?? ''),
    year: typeof p.year === 'number' ? p.year : null,
    section: String(p.section ?? ''),
  };
}

/** The bank a manager writes assessments into: global for super admins, else their college. */
function managedOrg(caller: Caller): string | null {
  if (caller.isSuperAdmin) return null;
  if (caller.isCollegeAdmin) return caller.orgId;
  throw new ServiceError(403, 'Only admins can manage assessments');
}

async function audit(db: Firestore, caller: Caller, org: string | null, action: string, resource: string) {
  await db.collection(path(org, 'audit_logs')).add({
    actorId: caller.uid, organizationId: org, action, resource, timestamp: FieldValue.serverTimestamp(),
  });
}

function parseDefinition(input: any) {
  const fail = (message: string): never => { throw new ServiceError(400, message); };
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const list = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => text(x, 120)).filter(Boolean).slice(0, 100);
  const int = (v: unknown, name: string, min: number, max: number) =>
    (Number.isInteger(v) && (v as number) >= min && (v as number) <= max
      ? (v as number) : fail(`${name} must be a whole number from ${min} to ${max}`));
  const optionalNumber = (v: unknown, name: string) => {
    if (v === null || v === undefined) return null;
    return typeof v === 'number' && v >= 0 && v <= 100 ? v : fail(`${name} must be from 0 to 100`);
  };
  const time = (v: unknown, name: string) => {
    if (v === null || v === undefined) return null;
    return typeof v === 'number' && Number.isFinite(v) ? v : fail(`${name} is not a valid time`);
  };

  const title = text(input?.title, 200) || fail('A title is required');
  const exam = validId(input.exam) ? input.exam : fail('Choose an exam');
  const difficulty = text(input.difficulty, 10);
  if (difficulty && !['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) fail('Unknown difficulty');
  const startsAt = time(input.startsAt, 'Start');
  const endsAt = time(input.endsAt, 'End');
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt) fail('The end must be after the start');

  return {
    title,
    description: text(input.description, 2000),
    exam,
    subject: text(input.subject, 120),
    topics: list(input.topics),
    difficulty,
    questionCount: int(input.questionCount, 'Number of questions', 1, MAX_QUESTIONS),
    durationMinutes: int(input.durationMinutes, 'Duration', 1, 600),
    marks: optionalNumber(input.marks, 'Marks'),
    negativeMarks: optionalNumber(input.negativeMarks, 'Negative marks'),
    randomize: input.randomize === true,
    showAnswers: input.showAnswers === true,
    maxAttempts: int(input.maxAttempts, 'Attempt limit', 1, 20),
    startsAt,
    endsAt,
    orgIds: list(input.orgIds).filter(validId),
    audience: {
      branches: list(input.audience?.branches),
      years: (Array.isArray(input.audience?.years) ? input.audience.years : []).filter((y: unknown) => Number.isInteger(y)),
      sections: list(input.audience?.sections).map((s) => s.toUpperCase()),
    },
  };
}

export async function createAssessment(db: Firestore, caller: Caller, input: unknown) {
  const org = managedOrg(caller);
  const definition = parseDefinition(input);

  // A college may draw on its own bank and the global one.
  const pool: Assessment['pool'] = [];
  for (const bank of org ? [org, null] : [null]) {
    let q = db.collection(path(bank, 'questions')).where('exam', '==', definition.exam);
    if (definition.subject) q = q.where('subject', '==', definition.subject);
    if (definition.difficulty) q = q.where('difficulty', '==', definition.difficulty);
    const snap = await q.select('topic', 'type').limit(2000).get();
    for (const d of snap.docs) {
      const data = d.data();
      if (data.type === 'CODING') continue;
      if (definition.topics.length && !definition.topics.includes(data.topic)) continue;
      if (!pool.some((p) => p.id === d.id)) pool.push({ id: d.id, org: bank });
    }
  }
  if (pool.length < definition.questionCount) {
    throw new ServiceError(400, `Only ${pool.length} questions match; ${definition.questionCount} are needed`);
  }
  shuffle(pool);

  const assessment: Assessment = {
    ...definition,
    organizationId: org,
    orgIds: org ? [] : definition.orgIds,
    // A fixed paper keeps one set; a randomized one draws from the pool per attempt.
    pool: pool.slice(0, definition.randomize ? MAX_POOL : definition.questionCount),
    status: 'published',
    createdBy: caller.uid,
  };
  const ref = db.collection(path(org, 'assessments')).doc();
  await ref.create({ ...assessment, createdAt: FieldValue.serverTimestamp() });
  await audit(db, caller, org, 'assessment.created', `assessments/${ref.id}`);
  return { id: ref.id };
}

export async function setAssessmentStatus(db: Firestore, caller: Caller, id: unknown, status: unknown) {
  const org = managedOrg(caller);
  if (!validId(id) || (status !== 'published' && status !== 'closed')) throw new ServiceError(400, 'Invalid request');
  const ref = db.doc(`${path(org, 'assessments')}/${id}`);
  if (!(await ref.get()).exists) throw new ServiceError(404, 'Assessment not found');
  await ref.update({ status });
  await audit(db, caller, org, `assessment.${status}`, `assessments/${id}`);
}

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
}

function visibleTo(a: Assessment, caller: Caller): boolean {
  if (a.organizationId && a.organizationId !== caller.orgId) return false;
  if (!a.organizationId && a.orgIds.length && !(caller.orgId && a.orgIds.includes(caller.orgId))) return false;
  const { branches, years, sections } = a.audience;
  if (branches.length && !branches.some((b) => b.toLowerCase() === caller.branch.toLowerCase())) return false;
  if (years.length && !(caller.year !== null && years.includes(caller.year))) return false;
  return !sections.length || sections.includes(caller.section.toUpperCase());
}

const summary = (id: string, a: Assessment) => ({
  id,
  title: a.title,
  description: a.description,
  organizationId: a.organizationId,
  exam: a.exam,
  subject: a.subject,
  questionCount: a.questionCount,
  durationMinutes: a.durationMinutes,
  maxAttempts: a.maxAttempts,
  startsAt: a.startsAt,
  endsAt: a.endsAt,
  status: a.status,
});

export async function listManaged(db: Firestore, caller: Caller) {
  const org = managedOrg(caller);
  const snap = await db.collection(path(org, 'assessments')).orderBy('createdAt', 'desc').limit(100).get();
  return snap.docs.map((d) => summary(d.id, d.data() as Assessment));
}

const counterRef = (db: Firestore, caller: Caller, assessmentId: string) =>
  db.doc(`${path(caller.orgId, 'attempt_counters')}/${assessmentId}_${caller.uid}`);
const attemptRef = (db: Firestore, org: string | null, id: string) => db.doc(`${path(org, 'attempts')}/${id}`);

/**
 * Grades an attempt once. Later calls return the stored result, so a double
 * click or a retry cannot change a score.
 */
async function finalize(db: Firestore, org: string | null, id: string, now: number, late?: unknown): Promise<Attempt> {
  const ref = attemptRef(db, org, id);
  return db.runTransaction(async (tx) => {
    const attempt = (await tx.get(ref)).data() as Attempt;
    if (attempt.status === 'submitted') return attempt;
    // Transactions require every read before the first write.
    const statsRef = db.doc(`${path(org, 'student_stats')}/${attempt.userId}`);
    const stats = ((await tx.get(statsRef)).data() as StudentStats | undefined) ?? emptyStats();

    const responses = now <= attempt.deadline + GRACE_MS
      ? { ...attempt.responses, ...parseResponses(attempt, late) }
      : attempt.responses;
    const submittedAt = Math.min(now, attempt.deadline);
    const { result, items } = grade(attempt.questions, responses, submittedAt - attempt.startedAt);
    const done: Attempt = { ...attempt, responses, result, status: 'submitted', submittedAt };
    tx.update(ref, { responses, result, status: 'submitted', submittedAt });

    for (const item of items) {
      const q = attempt.questions.find((x) => x.id === item.questionId)!;
      tx.set(db.doc(`${path(org, 'question_responses')}/${id}_${item.questionId}`), {
        userId: attempt.userId,
        organizationId: org,
        assessmentId: attempt.assessmentId,
        attemptId: id,
        questionId: item.questionId,
        subject: q.subject,
        topic: q.topic,
        difficulty: q.difficulty,
        selectedAnswer: item.selected,
        correctAnswer: item.correctAnswer,
        isCorrect: item.isCorrect,
        timeTaken: item.timeMs,
        attemptedAt: submittedAt,
      });
    }
    const outcomes = items.map((item) => {
      const q = attempt.questions.find((x) => x.id === item.questionId)!;
      return {
        subject: q.subject, topic: q.topic, difficulty: q.difficulty,
        attempted: item.selected.length > 0, correct: item.isCorrect,
      };
    });
    tx.set(statsRef, {
      ...addAttempt(stats, outcomes, { attemptId: id, title: attempt.title, percentage: result.percentage, submittedAt }, result.timeSpentMs),
      userId: attempt.userId,
      organizationId: org,
    });
    return done;
  });
}

/** Keeps only well-formed answers to questions that are in this attempt. */
function parseResponses(attempt: Attempt, input: unknown): Record<string, Response> {
  const out: Record<string, Response> = {};
  if (!input || typeof input !== 'object') return out;
  const maxTime = attempt.deadline - attempt.startedAt;
  for (const q of attempt.questions) {
    const raw = (input as Record<string, any>)[q.id];
    if (!raw || !Array.isArray(raw.answer)) continue;
    let answer: number[] = raw.answer.filter((n: unknown) => typeof n === 'number' && Number.isFinite(n));
    if (q.type !== 'NUMERICAL') {
      answer = [...new Set(answer)].filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length);
    }
    if (q.type !== 'MSQ') answer = answer.slice(0, 1);
    const time = Number(raw.timeMs);
    out[q.id] = {
      answer,
      marked: raw.marked === true,
      // Reported by the browser: useful for analytics, never for scoring.
      timeMs: Number.isFinite(time) ? Math.min(Math.max(0, Math.round(time)), maxTime) : 0,
    };
  }
  return out;
}

/** What the student may see. Answers appear only after submission, if allowed. */
function view(id: string, a: Attempt, now: number) {
  const done = a.status === 'submitted';
  return {
    id,
    title: a.title,
    number: a.number,
    status: a.status,
    remainingMs: done ? 0 : Math.max(0, a.deadline - now),
    responses: a.responses,
    result: a.result,
    showAnswers: a.showAnswers,
    questions: a.questions.map((q) => ({
      id: q.id,
      type: q.type,
      question: q.question,
      options: q.options,
      subject: q.subject,
      topic: q.topic,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      ...(done && a.showAnswers ? { answer: q.answer, explanation: q.explanation } : {}),
    })),
  };
}

export type AttemptView = ReturnType<typeof view>;
export type AssessmentSummary = ReturnType<typeof summary>;

export async function listForStudent(db: Firestore, caller: Caller, now = Date.now()) {
  const found: { id: string; a: Assessment }[] = [];
  for (const org of caller.orgId ? [caller.orgId, null] : [null]) {
    const snap = await db.collection(path(org, 'assessments')).where('status', '==', 'published').limit(200).get();
    for (const d of snap.docs) {
      const a = d.data() as Assessment;
      if (visibleTo(a, caller)) found.push({ id: d.id, a });
    }
  }

  return Promise.all(found.map(async ({ id, a }) => {
    const counter = (await counterRef(db, caller, id).get()).data();
    const attempts: { id: string; number: number; status: string; percentage: number | null }[] = [];
    for (let n = 1; n <= (counter?.count ?? 0); n++) {
      const attemptId = `${id}_${caller.uid}_${n}`;
      let attempt = (await attemptRef(db, caller.orgId, attemptId).get()).data() as Attempt;
      if (attempt.status === 'in_progress' && now > attempt.deadline + GRACE_MS) {
        attempt = await finalize(db, caller.orgId, attemptId, now);
      }
      attempts.push({ id: attemptId, number: n, status: attempt.status, percentage: attempt.result?.percentage ?? null });
    }
    return { ...summary(id, a), attempts };
  }));
}

/** Resumes the running attempt, or opens a new one within the limit and window. */
export async function startAttempt(db: Firestore, caller: Caller, assessmentId: unknown, org: unknown, now = Date.now()) {
  if (!validId(assessmentId) || !(org === null || validId(org))) throw new ServiceError(400, 'Invalid request');
  const notFound = new ServiceError(404, 'Assessment not found');
  if (org !== null && org !== caller.orgId) throw notFound;
  const a = (await db.doc(`${path(org, 'assessments')}/${assessmentId}`).get()).data() as Assessment | undefined;
  if (!a || !visibleTo(a, caller)) throw notFound;

  const counter = counterRef(db, caller, assessmentId);
  const last = (await counter.get()).data()?.count ?? 0;
  if (last) {
    const id = `${assessmentId}_${caller.uid}_${last}`;
    const current = (await attemptRef(db, caller.orgId, id).get()).data() as Attempt;
    if (current.status === 'in_progress') {
      if (now < current.deadline) return view(id, current, now);
      await finalize(db, caller.orgId, id, now);
    }
  }

  if (a.status !== 'published') throw new ServiceError(403, 'This assessment is closed');
  if (a.startsAt !== null && now < a.startsAt) throw new ServiceError(403, 'This assessment has not started yet');
  if (a.endsAt !== null && now >= a.endsAt) throw new ServiceError(403, 'This assessment has ended');
  if (last >= a.maxAttempts) throw new ServiceError(403, 'You have used all your attempts');

  const refs = [...a.pool];
  if (a.randomize) shuffle(refs);
  const questions: AttemptQuestion[] = [];
  // The pool can hold questions deleted since publishing, so draw until full.
  for (let i = 0; i < refs.length && questions.length < a.questionCount; i += a.questionCount) {
    const slice = refs.slice(i, i + a.questionCount);
    const snaps = await db.getAll(...slice.flatMap((r) => [
      db.doc(`${path(r.org, 'questions')}/${r.id}`), db.doc(`${path(r.org, 'question_keys')}/${r.id}`),
    ]));
    for (let j = 0; j < slice.length && questions.length < a.questionCount; j++) {
      const q = snaps[j * 2].data();
      const key = snaps[j * 2 + 1].data();
      if (!q || !key) continue;
      questions.push({
        id: slice[j].id,
        type: q.type,
        question: q.question,
        options: q.options ?? [],
        answer: key.answer,
        explanation: key.explanation ?? '',
        subject: q.subject,
        topic: q.topic,
        difficulty: q.difficulty,
        marks: a.marks ?? q.marks ?? 1,
        negativeMarks: a.negativeMarks ?? q.negativeMarks ?? 0,
      });
    }
  }
  if (questions.length < a.questionCount) {
    throw new ServiceError(409, 'Some questions were removed. Ask your admin to republish this assessment.');
  }
  // Firestore documents are limited to 1 MB.
  if (Buffer.byteLength(JSON.stringify(questions)) > 700_000) {
    throw new ServiceError(409, 'This paper is too large. Ask your admin to use fewer questions.');
  }

  const number = last + 1;
  const id = `${assessmentId}_${caller.uid}_${number}`;
  const deadline = Math.min(now + a.durationMinutes * 60_000, a.endsAt ?? Number.MAX_SAFE_INTEGER);
  const attempt: Attempt = {
    userId: caller.uid,
    userName: caller.name,
    userEmail: caller.email,
    organizationId: caller.orgId,
    assessmentId,
    assessmentOrg: org,
    title: a.title,
    number,
    status: 'in_progress',
    startedAt: now,
    deadline,
    submittedAt: null,
    showAnswers: a.showAnswers,
    questions,
    responses: {},
    result: null,
  };

  // The counter makes concurrent starts produce one attempt, not two.
  const stored = await db.runTransaction(async (tx) => {
    const count = (await tx.get(counter)).data()?.count ?? 0;
    if (count !== last) {
      return (await tx.get(attemptRef(db, caller.orgId, `${assessmentId}_${caller.uid}_${count}`))).data() as Attempt;
    }
    tx.set(counter, { count: number, userId: caller.uid, assessmentId, organizationId: caller.orgId });
    tx.create(attemptRef(db, caller.orgId, id), attempt);
    return attempt;
  });
  return view(`${assessmentId}_${caller.uid}_${stored.number}`, stored, now);
}

/** Loads an attempt the caller owns. The location comes from their own profile. */
async function ownAttempt(db: Firestore, caller: Caller, id: unknown): Promise<Attempt> {
  const attempt = validId(id)
    ? ((await attemptRef(db, caller.orgId, id).get()).data() as Attempt | undefined)
    : undefined;
  if (!attempt || attempt.userId !== caller.uid) throw new ServiceError(404, 'Attempt not found');
  return attempt;
}

export async function getAttempt(db: Firestore, caller: Caller, id: unknown, now = Date.now()) {
  let attempt = await ownAttempt(db, caller, id);
  if (attempt.status === 'in_progress' && now >= attempt.deadline + GRACE_MS) {
    attempt = await finalize(db, caller.orgId, id as string, now);
  }
  return view(id as string, attempt, now);
}

export async function saveResponses(db: Firestore, caller: Caller, id: unknown, responses: unknown, now = Date.now()) {
  await ownAttempt(db, caller, id);
  const ref = attemptRef(db, caller.orgId, id as string);
  await db.runTransaction(async (tx) => {
    const attempt = (await tx.get(ref)).data() as Attempt;
    if (attempt.status !== 'in_progress' || now > attempt.deadline + GRACE_MS) {
      throw new ServiceError(409, 'Time is up. This attempt can no longer be changed.');
    }
    tx.update(ref, { responses: { ...attempt.responses, ...parseResponses(attempt, responses) } });
  });
}

export async function submitAttempt(db: Firestore, caller: Caller, id: unknown, responses: unknown, now = Date.now()) {
  await ownAttempt(db, caller, id);
  return view(id as string, await finalize(db, caller.orgId, id as string, now, responses), now);
}

/** The caller's own analytics. Grades any expired attempt first so nothing is missing. */
export async function getProgress(db: Firestore, caller: Caller, now = Date.now()) {
  const open = await db.collection(path(caller.orgId, 'attempts'))
    .where('userId', '==', caller.uid).where('status', '==', 'in_progress').get();
  for (const d of open.docs) {
    if (now > (d.data() as Attempt).deadline + GRACE_MS) await finalize(db, caller.orgId, d.id, now);
  }
  const stats = (await db.doc(`${path(caller.orgId, 'student_stats')}/${caller.uid}`).get()).data();
  return summarize((stats as StudentStats | undefined) ?? emptyStats());
}

/** Scores for managers. A college admin only ever sees their own students. */
export async function listResults(db: Firestore, caller: Caller, assessmentId: unknown, studentOrg: unknown, now = Date.now()) {
  managedOrg(caller);
  if (!validId(assessmentId)) throw new ServiceError(400, 'Invalid request');
  const org = caller.isSuperAdmin ? (validId(studentOrg) ? studentOrg : null) : caller.orgId;
  const snap = await db.collection(path(org, 'attempts')).where('assessmentId', '==', assessmentId).limit(500).get();
  const rows = await Promise.all(snap.docs.map(async (d) => {
    let a = d.data() as Attempt;
    if (a.status === 'in_progress' && now > a.deadline + GRACE_MS) a = await finalize(db, org, d.id, now);
    return {
      attemptId: d.id,
      name: a.userName,
      email: a.userEmail,
      number: a.number,
      status: a.status,
      score: a.result?.score ?? null,
      maxScore: a.result?.maxScore ?? null,
      percentage: a.result?.percentage ?? null,
    };
  }));
  return rows.sort((x, y) => (y.percentage ?? -1) - (x.percentage ?? -1));
}
