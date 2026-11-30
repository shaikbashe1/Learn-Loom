// College analytics and faculty scoping against the emulators.
import { beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { overview, resolveViewer, studentDetail } from '../../api/_shared/analytics-service';
import { authorize, createFaculty, setFacultyClasses, type Deps } from '../../api/_shared/college-service';
import { addAttempt, emptyStats } from '../../api/_shared/mastery';

let db: Firestore;
let deps: Deps;
const NOW = Date.UTC(2030, 5, 1);
const OLD = NOW - 100 * 86_400_000;
const outcomes = (correct: number) =>
  Array.from({ length: 6 }, (_, i) => ({ subject: 'DSA', topic: 'Graphs', difficulty: 'EASY', attempted: true, correct: i < correct }));

beforeAll(async () => {
  const app = initializeApp({ projectId: 'demo-quovexi' }, 'analytics-test');
  db = getFirestore(app);
  deps = { db, auth: getAuth(app) };
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-quovexi/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/demo-quovexi/accounts`, { method: 'DELETE' });

  await db.doc('organizations/A').set({ name: 'A', status: 'approved' });
  await db.doc('organizations/B').set({ name: 'B', status: 'approved' });
  await db.doc('profiles/adminA').set({ role: 'college_admin', organization_id: 'A' });
  await db.doc('profiles/fac').set({ role: 'faculty', organization_id: 'A', assigned_classes: [{ branch: 'it', year: 3, section: '' }] });
  await db.doc('profiles/idle').set({ role: 'faculty', organization_id: 'A' });
  const students = [
    ['s1', 'A', 'IT', 3, 'A', 6, NOW - 1000],
    ['s2', 'A', 'IT', 3, 'B', 1, OLD],
    ['s3', 'A', 'CSE', 2, 'A', 3, NOW - 1000],
    ['x1', 'B', 'IT', 3, 'A', 6, NOW - 1000],
  ] as const;
  for (const [id, org, branch, year, section, correct, at] of students) {
    await db.doc(`profiles/${id}`).set({ role: 'student', organization_id: org, branch, year, section, roll_number: id, full_name: id });
    const percentage = Math.round((correct / 6) * 100);
    await db.doc(`organizations/${org}/student_stats/${id}`).set(
      addAttempt(emptyStats(), outcomes(correct), { attemptId: `${id}-1`, title: 'T', percentage, submittedAt: at }, 1000),
    );
    await db.doc(`organizations/${org}/attempts/${id}-1`).set({ userId: id, submittedAt: at, result: { percentage } });
    for (const [i, o] of outcomes(correct).entries()) {
      await db.doc(`organizations/${org}/question_responses/${id}-1_${i}`).set({
        userId: id, attemptId: `${id}-1`, subject: o.subject, topic: o.topic, difficulty: o.difficulty,
        selectedAnswer: [0], isCorrect: o.correct, attemptedAt: at,
      });
    }
  }
  await db.doc('coding_submissions/c1').set({ user_id: 's1', problem_id: 'p1', verdict: 'Accepted', judged: true });
  await db.doc('coding_submissions/c2').set({ user_id: 's1', problem_id: 'p1', verdict: 'Accepted', judged: true });
  // Written by the old browser flow: must not count.
  await db.doc('coding_submissions/c3').set({ user_id: 's1', problem_id: 'p2', verdict: 'Accepted' });
});

describe('who can look', () => {
  it('keeps colleges apart and refuses students', async () => {
    await expect(resolveViewer(db, 'adminA', 'B')).rejects.toMatchObject({ status: 403 });
    await expect(resolveViewer(db, 'fac', 'B')).rejects.toMatchObject({ status: 403 });
    await expect(resolveViewer(db, 's1', 'A')).rejects.toMatchObject({ status: 403 });
  });
});

describe('college admin', () => {
  it('aggregates the college and drills down by level', async () => {
    const viewer = await resolveViewer(db, 'adminA', 'A');
    const all = await overview(db, viewer, {}, NOW);
    expect(all.summary).toMatchObject({ students: 3, active: 2, attempted: 18, submissions: 3, codingSolved: 1, averageScore: 56 });
    expect(all.level).toBe('branch');
    expect(all.groups.map((g) => [g.value, g.students])).toEqual([['CSE', 1], ['IT', 2]]);
    expect(all.top[0].userId).toBe('s1');
    // 10 of 18 correct is 56%, under the 60% line; s2 and s3 are individually weak.
    expect(all.weakTopics).toMatchObject([{ topic: 'Graphs', accuracy: 56, students: 3, weakStudents: 2 }]);
    expect((await overview(db, viewer, {}, NOW)).students.map((s) => s.userId)).not.toContain('x1');

    const it3 = await overview(db, viewer, { branch: 'IT', year: 3 }, NOW);
    expect(it3.level).toBe('section');
    expect(it3.summary.students).toBe(2);
    expect((await overview(db, viewer, { section: 'A' }, NOW)).weakTopics).toEqual([]); // 9 of 12
  });

  it('filters by topic and by date', async () => {
    const viewer = await resolveViewer(db, 'adminA', 'A');
    const none = await overview(db, viewer, { subject: 'DBMS' }, NOW);
    expect(none.summary).toMatchObject({ attempted: 0, mastery: null, averageScore: null });
    const recent = await overview(db, viewer, { from: NOW - 86_400_000, to: NOW }, NOW);
    expect(recent.summary).toMatchObject({ students: 3, active: 2, attempted: 12, submissions: 2, averageScore: 75 });
  });
});

describe('faculty', () => {
  it('sees only assigned classes, including in filter choices', async () => {
    const viewer = await resolveViewer(db, 'fac', 'A');
    const view = await overview(db, viewer, {}, NOW);
    expect(view.students.map((s) => s.userId)).toEqual(['s1', 's2']);
    expect(view.options.branches).toEqual(['IT']);
    expect((await overview(db, viewer, { branch: 'CSE' }, NOW)).summary.students).toBe(0);
    await expect(studentDetail(db, viewer, 's1')).resolves.toMatchObject({ student: { userId: 's1' } });
    for (const other of ['s3', 'x1', 'adminA']) {
      await expect(studentDetail(db, viewer, other)).rejects.toMatchObject({ status: 404 });
    }
  });

  it('with no class sees nobody', async () => {
    expect((await overview(db, await resolveViewer(db, 'idle', 'A'), {}, NOW)).summary.students).toBe(0);
  });

  it('is created and assigned only by the college’s admin', async () => {
    const ctx = await authorize(deps, 'adminA', 'A');
    const { uid } = await createFaculty(deps, ctx, 'New Faculty', 'new@a.test');
    await setFacultyClasses(deps, ctx, uid, [{ branch: 'CSE', year: null, section: 'a' }]);
    expect((await overview(db, await resolveViewer(db, uid, 'A'), {}, NOW)).students.map((s) => s.userId)).toEqual(['s3']);
    await expect(authorize(deps, uid, 'A')).rejects.toMatchObject({ status: 403 });
    await expect(setFacultyClasses(deps, ctx, 's1', [])).rejects.toMatchObject({ status: 404 });
    await expect(setFacultyClasses(deps, ctx, uid, [{ branch: '' }])).rejects.toMatchObject({ status: 400 });
    await expect(createFaculty(deps, ctx, 'Dup', 'new@a.test')).rejects.toMatchObject({ status: 409 });
  });
});
