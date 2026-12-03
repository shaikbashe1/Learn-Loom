// Assignments: bundles of quizzes (assessments) and programming problems with
// one score and ranking per student. Server only; every permission check is here.
// Scores are read from records the server itself graded, never from the browser.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ServiceError } from './college-service';
import type { Caller } from './assessment-service';
import { MIN_TESTS } from './coding';

const COLLECTION = 'work_assignments';
const MAX_ITEMS = 20;
const MAX_ROWS = 5000;
const TOP = 50;

export interface Item { id: string; title: string }

export interface WorkAssignment {
  title: string;
  description: string;
  dueAt: number | null;
  quizzes: Item[];
  problems: Item[];
  /** Colleges it is given to. Empty means every learner. */
  orgIds: string[];
  status: 'published' | 'closed';
  createdBy: string;
}

interface Row { userId: string; orgId: string | null; quiz: Record<string, number>; code: Record<string, number> }

const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(v);
const path = (org: string | null, name: string) => (org ? `organizations/${org}/${name}` : name);
const visibleTo = (a: WorkAssignment, orgId: string | null) => !a.orgIds.length || (!!orgId && a.orgIds.includes(orgId));
const round = (n: number) => Math.round(n * 100) / 100;

const summary = (id: string, a: WorkAssignment) => ({
  id, title: a.title, description: a.description, dueAt: a.dueAt, quizzes: a.quizzes, problems: a.problems,
  orgIds: a.orgIds, status: a.status,
});
export type AssignmentSummary = ReturnType<typeof summary>;

function requireSuper(caller: Caller) {
  if (!caller.isSuperAdmin) throw new ServiceError(403, 'Only a platform admin can do this');
}

function idList(value: unknown, name: string): string[] {
  const list = [...new Set(Array.isArray(value) ? value : [])];
  if (list.length > MAX_ITEMS || !list.every(validId)) throw new ServiceError(400, `Choose at most ${MAX_ITEMS} valid ${name}`);
  return list as string[];
}

async function colleges(db: Firestore) {
  const snap = await db.collection('organizations').select('name').limit(500).get();
  return snap.docs.map((d) => ({ id: d.id, name: String(d.get('name') ?? d.id) })).sort((a, b) => a.name.localeCompare(b.name));
}

async function load(db: Firestore, id: unknown): Promise<WorkAssignment> {
  const a = validId(id) ? (await db.doc(`${COLLECTION}/${id}`).get()).data() : undefined;
  if (!a) throw new ServiceError(404, 'Assignment not found');
  return a as WorkAssignment;
}

export async function createAssignment(db: Firestore, caller: Caller, input: any) {
  requireSuper(caller);
  const title = typeof input?.title === 'string' ? input.title.trim().slice(0, 200) : '';
  if (!title) throw new ServiceError(400, 'A title is required');
  const dueAt = input.dueAt === null || input.dueAt === undefined ? null : Number(input.dueAt);
  if (dueAt !== null && !Number.isFinite(dueAt)) throw new ServiceError(400, 'The due date is not valid');
  const quizIds = idList(input.quizIds, 'quizzes');
  const problemIds = idList(input.problemIds, 'programming questions');
  const orgIds = idList(input.orgIds, 'colleges');
  if (!quizIds.length && !problemIds.length) throw new ServiceError(400, 'Add at least one quiz or programming question');

  const quizzes: Item[] = [];
  for (const id of quizIds) {
    const quiz = (await db.doc(`assessments/${id}`).get()).data();
    if (!quiz) throw new ServiceError(400, 'A chosen quiz no longer exists');
    quizzes.push({ id, title: String(quiz.title ?? 'Quiz') });
  }
  const problems: Item[] = [];
  for (const id of problemIds) {
    const problem = (await db.doc(`coding_problems/${id}`).get()).data();
    const tests = (await db.doc(`coding_problem_tests/${id}`).get()).data()?.tests ?? [];
    if (!problem) throw new ServiceError(400, 'A chosen programming question no longer exists');
    if (tests.length < MIN_TESTS) throw new ServiceError(400, `"${problem.title}" needs at least ${MIN_TESTS} test cases`);
    problems.push({ id, title: String(problem.title ?? 'Problem') });
  }
  for (const id of orgIds) {
    if (!(await db.doc(`organizations/${id}`).get()).exists) throw new ServiceError(400, 'A chosen college no longer exists');
  }

  const assignment: WorkAssignment = {
    title, description: typeof input.description === 'string' ? input.description.trim().slice(0, 2000) : '',
    dueAt, quizzes, problems, orgIds, status: 'published', createdBy: caller.uid,
  };
  const ref = db.collection(COLLECTION).doc();
  await ref.create({ ...assignment, createdAt: FieldValue.serverTimestamp() });
  await db.collection('audit_logs').add({
    actorId: caller.uid, organizationId: null, action: 'assignment.created', resource: `${COLLECTION}/${ref.id}`,
    timestamp: FieldValue.serverTimestamp(),
  });
  return { id: ref.id };
}

export async function setAssignmentStatus(db: Firestore, caller: Caller, id: unknown, status: unknown) {
  requireSuper(caller);
  await load(db, id);
  if (status !== 'published' && status !== 'closed') throw new ServiceError(400, 'Invalid status');
  await db.doc(`${COLLECTION}/${id}`).update({ status });
}

/** Assignments an admin may look at. A college admin sees only those given to their college. */
export async function listManaged(db: Firestore, caller: Caller) {
  if (!caller.isSuperAdmin && !caller.isCollegeAdmin) throw new ServiceError(403, 'Only admins can view this');
  const snap = await db.collection(COLLECTION).orderBy('createdAt', 'desc').limit(200).get();
  const all = snap.docs.map((d) => ({ id: d.id, a: d.data() as WorkAssignment }));
  const allColleges = await colleges(db);
  return {
    canCreate: caller.isSuperAdmin,
    assignments: all.filter(({ a }) => caller.isSuperAdmin || visibleTo(a, caller.orgId)).map(({ id, a }) => summary(id, a)),
    colleges: caller.isSuperAdmin ? allColleges : allColleges.filter((c) => c.id === caller.orgId),
  };
}

/** Best score per student and item, across the given colleges (null = learners without a college). */
async function scoreboard(db: Firestore, a: WorkAssignment, orgs: (string | null)[]) {
  const rows = new Map<string, Row>();
  const row = (userId: string, orgId: string | null) => {
    if (!rows.has(userId)) rows.set(userId, { userId, orgId, quiz: {}, code: {} });
    return rows.get(userId)!;
  };

  for (const org of orgs) {
    for (const quiz of a.quizzes) {
      const snap = await db.collection(path(org, 'attempts')).where('assessmentId', '==', quiz.id)
        .select('userId', 'status', 'result.percentage').limit(MAX_ROWS).get();
      for (const d of snap.docs) {
        if (d.get('status') !== 'submitted') continue;
        const r = row(d.get('userId'), org);
        r.quiz[quiz.id] = Math.max(r.quiz[quiz.id] ?? 0, Number(d.get('result.percentage')) || 0);
      }
    }
  }
  const wanted = new Set(orgs);
  for (const problem of a.problems) {
    const snap = await db.collection('coding_submissions').where('problem_id', '==', problem.id)
      .where('judged', '==', true).select('user_id', 'organizationId', 'testCasesPassed', 'totalTestCases').limit(MAX_ROWS).get();
    for (const d of snap.docs) {
      const org = (d.get('organizationId') as string | null) ?? null;
      if (!wanted.has(org)) continue;
      const total = Number(d.get('totalTestCases')) || 0;
      const score = total ? round((Number(d.get('testCasesPassed')) / total) * 100) : 0;
      const r = row(d.get('user_id'), org);
      r.code[problem.id] = Math.max(r.code[problem.id] ?? 0, score);
    }
  }

  const people = new Map<string, { name: string; email: string }>();
  const ids = [...rows.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const docs = await db.getAll(...ids.slice(i, i + 100).map((id) => db.doc(`profiles/${id}`)));
    for (const d of docs) people.set(d.id, { name: String(d.get('full_name') ?? '') || 'Student', email: String(d.get('email') ?? '') });
  }

  const max = 100 * (a.quizzes.length + a.problems.length);
  const scored = [...rows.values()].map((r) => {
    const total = round([...Object.values(r.quiz), ...Object.values(r.code)].reduce((x, y) => x + y, 0));
    return { ...r, ...(people.get(r.userId) ?? { name: 'Student', email: '' }), total, max, percent: max ? round((total / max) * 100) : 0 };
  }).sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
  // Equal scores share a rank; the next rank skips (1, 2, 2, 4).
  let rank = 0;
  return scored.map((r, i) => {
    if (i === 0 || r.total !== scored[i - 1].total) rank = i + 1;
    return { ...r, rank };
  });
}

/** Every score for one assignment. `college` narrows it: a college id, or "none". */
export async function results(db: Firestore, caller: Caller, id: unknown, college: unknown) {
  if (!caller.isSuperAdmin && !caller.isCollegeAdmin) throw new ServiceError(403, 'Only admins can view this');
  const a = await load(db, id);
  const all = await colleges(db);
  let orgs: (string | null)[];
  if (caller.isSuperAdmin) {
    orgs = a.orgIds.length ? [...a.orgIds] : [...all.map((c) => c.id), null];
    if (college === 'none') orgs = orgs.filter((o) => o === null);
    else if (validId(college)) orgs = orgs.filter((o) => o === college);
  } else {
    // A college admin never sees another college, whatever they ask for.
    if (!visibleTo(a, caller.orgId)) throw new ServiceError(404, 'Assignment not found');
    orgs = [caller.orgId];
  }
  const names = new Map(all.map((c) => [c.id, c.name]));
  const rows = await scoreboard(db, a, orgs);
  return {
    assignment: summary(id as string, a),
    rows: rows.map((r) => ({ ...r, college: r.orgId ? names.get(r.orgId) ?? r.orgId : 'No college' })),
  };
}

/** A learner's assignments with their own best scores. */
export async function listForStudent(db: Firestore, caller: Caller) {
  const snap = await db.collection(COLLECTION).where('status', '==', 'published').limit(200).get();
  const mine = snap.docs.map((d) => ({ id: d.id, a: d.data() as WorkAssignment })).filter(({ a }) => visibleTo(a, caller.orgId));
  if (!mine.length) return [];

  const quiz = new Map<string, number>();
  const attempts = await db.collection(path(caller.orgId, 'attempts')).where('userId', '==', caller.uid)
    .select('assessmentId', 'status', 'result.percentage').limit(1000).get();
  for (const d of attempts.docs) {
    if (d.get('status') !== 'submitted') continue;
    const id = d.get('assessmentId');
    quiz.set(id, Math.max(quiz.get(id) ?? 0, Number(d.get('result.percentage')) || 0));
  }
  const code = new Map<string, number>();
  const submissions = await db.collection('coding_submissions').where('user_id', '==', caller.uid)
    .where('judged', '==', true).select('problem_id', 'testCasesPassed', 'totalTestCases').limit(2000).get();
  for (const d of submissions.docs) {
    const total = Number(d.get('totalTestCases')) || 0;
    const id = d.get('problem_id');
    code.set(id, Math.max(code.get(id) ?? 0, total ? round((Number(d.get('testCasesPassed')) / total) * 100) : 0));
  }

  return mine.map(({ id, a }) => {
    const quizzes = a.quizzes.map((q) => ({ ...q, score: quiz.get(q.id) ?? null }));
    const problems = a.problems.map((p) => ({ ...p, score: code.get(p.id) ?? null }));
    const total = round([...quizzes, ...problems].reduce((n, item) => n + (item.score ?? 0), 0));
    return { id, title: a.title, description: a.description, dueAt: a.dueAt, quizzes, problems, total, max: 100 * (quizzes.length + problems.length) };
  }).sort((x, y) => (x.dueAt ?? Infinity) - (y.dueAt ?? Infinity));
}

/** Ranking among the caller's own college (or among learners without one). Names only. */
export async function leaderboard(db: Firestore, caller: Caller, id: unknown) {
  const a = await load(db, id);
  if (!visibleTo(a, caller.orgId)) throw new ServiceError(404, 'Assignment not found');
  const rows = await scoreboard(db, a, [caller.orgId]);
  const view = (r: (typeof rows)[number]) => ({ rank: r.rank, name: r.name, total: r.total, percent: r.percent, isMe: r.userId === caller.uid });
  const me = rows.find((r) => r.userId === caller.uid);
  return { title: a.title, max: 100 * (a.quizzes.length + a.problems.length), participants: rows.length, top: rows.slice(0, TOP).map(view), me: me ? view(me) : null };
}
