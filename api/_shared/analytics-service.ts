// College analytics. Server only. A college admin sees their college; faculty see
// only the classes assigned to them; a super admin may open any college.
import type { Firestore } from 'firebase-admin/firestore';
import { ServiceError } from './college-service';
import { addAttempt, emptyStats, summarize, type Outcome, type StudentStats } from './mastery';

const MAX_STUDENTS = 5000;
const MAX_RESPONSES = 30_000;
const ACTIVE_MS = 30 * 86_400_000;

export interface ClassScope { branch: string; year: number | null; section: string }

export interface Viewer { orgId: string; role: 'admin' | 'faculty'; classes: ClassScope[] }

export interface Filters {
  branch?: string;
  year?: number | null;
  section?: string;
  subject?: string;
  topic?: string;
  from?: number | null;
  to?: number | null;
}

export interface StudentRow {
  userId: string;
  name: string;
  email: string;
  rollNumber: string;
  branch: string;
  year: number | null;
  section: string;
  suspended: boolean;
  active: boolean;
  attempted: number;
  accuracy: number | null;
  averageScore: number | null;
  mastery: number | null;
  codingSolved: number;
}

const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function resolveViewer(db: Firestore, uid: string, orgId: unknown): Promise<Viewer> {
  if (!validId(orgId)) throw new ServiceError(400, 'organizationId is required');
  const p = (await db.doc(`profiles/${uid}`).get()).data();
  const denied = new ServiceError(403, 'You cannot view this college');
  if (!p || p.is_suspended === true) throw denied;
  if (['super_admin', 'admin'].includes(p.role)) return { orgId, role: 'admin', classes: [] };
  if (p.organization_id !== orgId) throw denied;
  if (['college_admin', 'org_admin'].includes(p.role)) return { orgId, role: 'admin', classes: [] };
  if (['faculty', 'instructor'].includes(p.role)) {
    return { orgId, role: 'faculty', classes: Array.isArray(p.assigned_classes) ? p.assigned_classes : [] };
  }
  throw denied;
}

/** Faculty with no assigned class see nobody. */
export function inScope(viewer: Viewer, s: { branch: string; year: number | null; section: string }): boolean {
  if (viewer.role === 'admin') return true;
  return viewer.classes.some((c) => same(c.branch, s.branch)
    && (c.year === null || c.year === s.year)
    && (!c.section || same(c.section, s.section)));
}

function toStudent(id: string, p: FirebaseFirestore.DocumentData) {
  return {
    userId: id,
    name: String(p.full_name ?? ''),
    email: String(p.email ?? ''),
    rollNumber: String(p.roll_number ?? ''),
    branch: String(p.branch ?? ''),
    year: typeof p.year === 'number' ? p.year : null,
    section: String(p.section ?? ''),
    suspended: p.is_suspended === true,
  };
}

/** Rebuilds statistics for a date range from the per-question records. */
async function statsInRange(db: Firestore, orgId: string, from: number, to: number) {
  const responses = await db.collection(`organizations/${orgId}/question_responses`)
    .where('attemptedAt', '>=', from).where('attemptedAt', '<=', to).limit(MAX_RESPONSES + 1).get();
  const attempts = await db.collection(`organizations/${orgId}/attempts`)
    .where('submittedAt', '>=', from).where('submittedAt', '<=', to)
    .select('userId', 'submittedAt', 'result.percentage').limit(MAX_RESPONSES).get();

  const outcomes = new Map<string, Outcome[]>();
  for (const d of responses.docs.slice(0, MAX_RESPONSES)) {
    const r = d.data();
    if (!outcomes.has(r.attemptId)) outcomes.set(r.attemptId, []);
    outcomes.get(r.attemptId)!.push({
      subject: r.subject, topic: r.topic, difficulty: r.difficulty,
      attempted: r.selectedAnswer.length > 0, correct: r.isCorrect,
    });
  }

  const stats = new Map<string, StudentStats>();
  for (const d of attempts.docs.sort((a, b) => a.get('submittedAt') - b.get('submittedAt'))) {
    const uid = d.get('userId');
    stats.set(uid, addAttempt(
      stats.get(uid) ?? emptyStats(), outcomes.get(d.id) ?? [],
      { attemptId: d.id, title: '', percentage: d.get('result.percentage'), submittedAt: d.get('submittedAt') }, 0,
    ));
  }
  return { stats, truncated: responses.size > MAX_RESPONSES };
}

async function codingSolved(db: Firestore, ids: string[]) {
  const solved = new Map<string, Set<string>>();
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await db.collection('coding_submissions')
      .where('user_id', 'in', ids.slice(i, i + 30)).select('user_id', 'problem_id', 'verdict', 'judged').get();
    for (const d of snap.docs) {
      // Records older than server judging were written by the browser and prove nothing.
      if (d.get('verdict') !== 'Accepted' || d.get('judged') !== true) continue;
      const uid = d.get('user_id');
      if (!solved.has(uid)) solved.set(uid, new Set());
      solved.get(uid)!.add(d.get('problem_id'));
    }
  }
  return solved;
}

const mean = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
};

function aggregate(rows: StudentRow[]) {
  return {
    students: rows.length,
    active: rows.filter((r) => r.active).length,
    attempted: rows.reduce((n, r) => n + r.attempted, 0),
    averageScore: mean(rows.map((r) => r.averageScore)),
    mastery: mean(rows.map((r) => r.mastery)),
    codingSolved: rows.reduce((n, r) => n + r.codingSolved, 0),
  };
}

function parseFilters(input: any): Filters {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    branch: text(input?.branch), year: number(input?.year), section: text(input?.section),
    subject: text(input?.subject), topic: text(input?.topic), from: number(input?.from), to: number(input?.to),
  };
}

export async function overview(db: Firestore, viewer: Viewer, input: unknown, now = Date.now()) {
  const filters = parseFilters(input);
  const snap = await db.collection('profiles')
    .where('organization_id', '==', viewer.orgId).where('role', '==', 'student')
    .select('full_name', 'email', 'roll_number', 'branch', 'year', 'section', 'is_suspended')
    .limit(MAX_STUDENTS + 1).get();

  // Scope first: filter choices must not reveal classes the viewer cannot see.
  const visible = snap.docs.slice(0, MAX_STUDENTS).map((d) => toStudent(d.id, d.data())).filter((s) => inScope(viewer, s));
  const students = visible.filter((s) => (!filters.branch || same(s.branch, filters.branch))
    && (filters.year === null || s.year === filters.year)
    && (!filters.section || same(s.section, filters.section)));

  const ranged = filters.from !== null || filters.to !== null;
  let stats: Map<string, StudentStats>;
  let truncated = snap.size > MAX_STUDENTS;
  if (ranged) {
    const result = await statsInRange(db, viewer.orgId, filters.from ?? 0, filters.to ?? now);
    stats = result.stats;
    truncated ||= result.truncated;
  } else {
    const all = await db.collection(`organizations/${viewer.orgId}/student_stats`).limit(MAX_STUDENTS).get();
    stats = new Map(all.docs.map((d) => [d.id, d.data() as StudentStats]));
  }

  const solved = await codingSolved(db, students.map((s) => s.userId));
  const byTopic = !!(filters.subject || filters.topic);
  const topics = new Map<string, { subject: string; topic: string; attempted: number; correct: number; students: number; weakStudents: number }>();
  const subjects = new Map<string, Set<string>>();

  const rows: StudentRow[] = students.map((s) => {
    const own = stats.get(s.userId) ?? emptyStats();
    for (const t of own.topics) {
      if (!subjects.has(t.subject)) subjects.set(t.subject, new Set());
      subjects.get(t.subject)!.add(t.topic);
    }
    const matched = own.topics.filter((t) => (!filters.subject || t.subject === filters.subject)
      && (!filters.topic || t.topic === filters.topic));
    const summary = summarize({
      ...own,
      topics: matched,
      attempted: matched.reduce((n, t) => n + t.attempted, 0),
      correct: matched.reduce((n, t) => n + t.correct, 0),
    });
    for (const t of summary.topics) {
      const key = JSON.stringify([t.subject, t.topic]);
      const total = topics.get(key)
        ?? { subject: t.subject, topic: t.topic, attempted: 0, correct: 0, students: 0, weakStudents: 0 };
      total.attempted += t.attempted;
      total.correct += t.correct;
      total.students += 1;
      total.weakStudents += t.level === 'WEAK' || t.level === 'CRITICAL' ? 1 : 0;
      topics.set(key, total);
    }
    return {
      ...s,
      // With a date range, any submission in it counts; otherwise the last 30 days.
      active: ranged ? own.assessments > 0 : (own.activity[0] ?? 0) >= now - ACTIVE_MS,
      attempted: summary.attempted,
      accuracy: summary.attempted ? summary.accuracy : null,
      // A score belongs to a whole paper, so it has no meaning for one topic.
      averageScore: byTopic ? null : summary.averageScore,
      mastery: summary.mastery,
      codingSolved: solved.get(s.userId)?.size ?? 0,
    };
  });

  const level = !filters.branch ? 'branch' : filters.year === null ? 'year' : !filters.section ? 'section' : null;
  const groups = level
    ? [...new Set(rows.map((r) => r[level]))]
      .sort((a, b) => String(a ?? '').localeCompare(String(b ?? '')))
      .map((value) => ({ value, ...aggregate(rows.filter((r) => r[level] === value)) }))
    : [];

  const assessments = await db.collection(`organizations/${viewer.orgId}/assessments`).count().get();
  const distinct = <T,>(values: T[]) => [...new Set(values)].filter((v) => v !== '' && v !== null).sort();

  return {
    role: viewer.role,
    truncated,
    summary: {
      ...aggregate(rows),
      assessments: assessments.data().count,
      submissions: students.reduce((n, s) => n + (stats.get(s.userId)?.assessments ?? 0), 0),
    },
    level,
    groups,
    top: rows.filter((r) => r.mastery !== null).sort((a, b) => b.mastery! - a.mastery!).slice(0, 5),
    weakTopics: [...topics.values()]
      .filter((t) => t.attempted >= 5)
      .map((t) => ({ ...t, accuracy: Math.round((t.correct / t.attempted) * 100) }))
      .filter((t) => t.accuracy < 60)
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 10),
    students: rows.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber)),
    options: {
      branches: distinct(visible.map((s) => s.branch)),
      years: distinct(visible.map((s) => s.year)),
      sections: distinct(visible.map((s) => s.section)),
      subjects: [...subjects].map(([name, t]) => ({ name, topics: [...t].sort() })).sort((a, b) => a.name.localeCompare(b.name)),
    },
  };
}

export type Overview = Awaited<ReturnType<typeof overview>>;

export async function studentDetail(db: Firestore, viewer: Viewer, userId: unknown) {
  const notFound = new ServiceError(404, 'Student not found');
  if (!validId(userId)) throw notFound;
  const p = (await db.doc(`profiles/${userId}`).get()).data();
  // One answer for "no such student", "other college" and "not your class".
  if (!p || p.organization_id !== viewer.orgId || p.role !== 'student') throw notFound;
  const student = toStudent(userId, p);
  if (!inScope(viewer, student)) throw notFound;
  const stats = (await db.doc(`organizations/${viewer.orgId}/student_stats/${userId}`).get()).data();
  return { student, progress: summarize((stats as StudentStats | undefined) ?? emptyStats()) };
}
