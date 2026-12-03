// Assignment scoring, ranking and college separation against the emulator.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc } from 'firebase/firestore';
import { resolveCaller } from '../../api/_shared/assessment-service';
import {
  createAssignment, leaderboard, listForStudent, listManaged, results, setAssignmentStatus,
} from '../../api/_shared/assignment-service';

let db: Firestore;
let env: RulesTestEnvironment;
let id: string;
const who = (uid: string) => resolveCaller(db, uid);
const tests = Array.from({ length: 7 }, () => ({ input: '', expected: '1', hidden: true }));

async function attempt(org: string | null, user: string, percentage: number, status = 'submitted', n = 1) {
  const base = org ? `organizations/${org}/attempts` : 'attempts';
  await db.doc(`${base}/quiz1_${user}_${n}`).set({ userId: user, assessmentId: 'quiz1', status, result: { percentage } });
}
async function submission(org: string | null, user: string, passed: number, judged = true) {
  await db.collection('coding_submissions').add({
    user_id: user, organizationId: org, problem_id: 'prob1', testCasesPassed: passed, totalTestCases: 7, judged,
  });
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-quovexi', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  db = getFirestore(initializeApp({ projectId: 'demo-quovexi' }, 'assignment-test'));
  const profiles: Record<string, object> = {
    root: { role: 'super_admin' },
    adminA: { role: 'college_admin', organization_id: 'A' },
    adminB: { role: 'college_admin', organization_id: 'B' },
    a1: { role: 'student', organization_id: 'A', full_name: 'Asha', email: 'a1@x.test' },
    a2: { role: 'student', organization_id: 'A', full_name: 'Bala', email: 'a2@x.test' },
    a3: { role: 'student', organization_id: 'A', full_name: 'Chitra', email: 'a3@x.test' },
    b1: { role: 'student', organization_id: 'B', full_name: 'Dev', email: 'b1@x.test' },
    pub: { role: 'student', full_name: 'Esha', email: 'p@x.test' },
  };
  for (const [uid, data] of Object.entries(profiles)) await db.doc(`profiles/${uid}`).set(data);
  await db.doc('organizations/A').set({ name: 'College A' });
  await db.doc('organizations/B').set({ name: 'College B' });
  await db.doc('assessments/quiz1').set({ title: 'Quiz One', status: 'published' });
  await db.doc('coding_problems/prob1').set({ title: 'Problem One' });
  await db.doc('coding_problem_tests/prob1').set({ tests });
  await db.doc('coding_problems/thin').set({ title: 'Thin' });
  await db.doc('coding_problem_tests/thin').set({ tests: tests.slice(0, 2) });

  // a1: quiz 80 (best of two) + 7/7. a2: quiz 80 only. a3: 100 but unjudged code. b1: 100 + 7/7. pub: 50.
  await attempt('A', 'a1', 60, 'submitted', 1);
  await attempt('A', 'a1', 80, 'submitted', 2);
  await submission('A', 'a1', 3);
  await submission('A', 'a1', 7);
  await attempt('A', 'a2', 80);
  await attempt('A', 'a3', 100, 'in_progress');
  await submission('A', 'a3', 7, false);
  await attempt('B', 'b1', 100);
  await submission('B', 'b1', 7);
  await attempt(null, 'pub', 50);
});
afterAll(() => env.cleanup());

describe('creating', () => {
  it('is for platform admins, with real items that can be judged', async () => {
    const input = { title: 'Week 1', quizIds: ['quiz1'], problemIds: ['prob1'] };
    await expect(createAssignment(db, await who('adminA'), input)).rejects.toMatchObject({ status: 403 });
    await expect(createAssignment(db, await who('a1'), input)).rejects.toMatchObject({ status: 403 });
    const root = await who('root');
    await expect(createAssignment(db, root, { title: 'Empty' })).rejects.toMatchObject({ status: 400 });
    await expect(createAssignment(db, root, { ...input, quizIds: ['nope'] })).rejects.toMatchObject({ status: 400 });
    await expect(createAssignment(db, root, { ...input, problemIds: ['thin'] })).rejects.toThrow('7 test cases');
    id = (await createAssignment(db, root, input)).id;
  });
});

describe('scores', () => {
  it('use each learner’s best server-graded result and rank with ties', async () => {
    const { rows } = await results(db, await who('root'), id, '');
    expect(rows.map((r) => [r.name, r.college, r.total, r.rank])).toEqual([
      ['Dev', 'College B', 200, 1], ['Asha', 'College A', 180, 2], ['Bala', 'College A', 80, 3], ['Esha', 'No college', 50, 4],
    ]);
    expect(rows[1]).toMatchObject({ quiz: { quiz1: 80 }, code: { prob1: 100 }, max: 200, percent: 90, email: 'a1@x.test' });
  });

  it('filter by college for the platform admin', async () => {
    const root = await who('root');
    expect((await results(db, root, id, 'A')).rows.map((r) => r.name)).toEqual(['Asha', 'Bala']);
    expect((await results(db, root, id, 'none')).rows.map((r) => r.name)).toEqual(['Esha']);
  });

  it('never show a college admin another college', async () => {
    const own = await results(db, await who('adminA'), id, 'B');
    expect(own.rows.map((r) => r.name)).toEqual(['Asha', 'Bala']);
    expect((await listManaged(db, await who('adminA'))).colleges).toEqual([{ id: 'A', name: 'College A' }]);
    await expect(results(db, await who('a1'), id, '')).rejects.toMatchObject({ status: 403 });
  });
});

describe('learners', () => {
  it('see their own scores and a leaderboard limited to their college', async () => {
    const [mine] = await listForStudent(db, await who('a1'));
    expect(mine).toMatchObject({ total: 180, max: 200, quizzes: [{ score: 80 }], problems: [{ score: 100 }] });
    expect((await listForStudent(db, await who('a3')))[0]).toMatchObject({ total: 0, quizzes: [{ score: null }] });

    const board = await leaderboard(db, await who('a2'), id);
    expect(board.top.map((r) => [r.rank, r.name, r.isMe])).toEqual([[1, 'Asha', false], [2, 'Bala', true]]);
    expect(board.me).toMatchObject({ rank: 2, total: 80 });
    expect(JSON.stringify(board)).not.toMatch(/Dev|@x\.test/);
    expect((await leaderboard(db, await who('pub'), id)).top.map((r) => r.name)).toEqual(['Esha']);
  });

  it('only get assignments given to their college, and none once closed', async () => {
    const root = await who('root');
    const onlyB = (await createAssignment(db, root, { title: 'B only', quizIds: ['quiz1'], orgIds: ['B'] })).id;
    expect((await listForStudent(db, await who('b1'))).map((a) => a.title).sort()).toEqual(['B only', 'Week 1']);
    expect((await listForStudent(db, await who('a1'))).map((a) => a.title)).toEqual(['Week 1']);
    await expect(leaderboard(db, await who('a1'), onlyB)).rejects.toMatchObject({ status: 404 });
    await expect(results(db, await who('adminA'), onlyB, '')).rejects.toMatchObject({ status: 404 });
    await setAssignmentStatus(db, root, onlyB, 'closed');
    expect((await listForStudent(db, await who('b1'))).map((a) => a.title)).toEqual(['Week 1']);
    await expect(setAssignmentStatus(db, await who('adminB'), onlyB, 'published')).rejects.toMatchObject({ status: 403 });
  });

  it('cannot read assignment data directly', async () => {
    await assertFails(getDoc(doc(env.authenticatedContext('a1').firestore(), `work_assignments/${id}`)));
  });
});
