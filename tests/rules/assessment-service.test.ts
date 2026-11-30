// The real assessment server code against the Firestore emulator, plus proof that
// clients cannot reach its data directly.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  createAssessment, getAttempt, getProgress, listForStudent, listResults, resolveCaller, saveResponses, setAssessmentStatus,
  startAttempt, submitAttempt,
} from '../../api/_shared/assessment-service';

let db: Firestore;
let env: RulesTestEnvironment;
const who = (uid: string) => resolveCaller(db, uid);
const T0 = Date.UTC(2030, 0, 1);
const definition = {
  title: 'Mock', exam: 'gate', questionCount: 3, durationMinutes: 10, maxAttempts: 2, randomize: true, showAnswers: false,
};
/** Answers every question correctly: the seeded key is always option 1. */
const correct = (view: { questions: { id: string }[] }) =>
  Object.fromEntries(view.questions.map((q) => [q.id, { answer: [1], marked: false, timeMs: 5000 }]));

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-quovexi', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  db = getFirestore(initializeApp({ projectId: 'demo-quovexi' }, 'assessment-test'));
  const profiles: Record<string, object> = {
    root: { role: 'super_admin' },
    adminA: { role: 'college_admin', organization_id: 'A' },
    adminB: { role: 'college_admin', organization_id: 'B' },
    a1: { role: 'student', organization_id: 'A', branch: 'IT', year: 3, section: 'A', full_name: 'A One' },
    a2: { role: 'student', organization_id: 'A', branch: 'CSE', year: 3, section: 'A' },
    b1: { role: 'student', organization_id: 'B', branch: 'IT', year: 3, section: 'A' },
    pub: { role: 'student' },
    banned: { role: 'student', is_suspended: true },
  };
  for (const [id, data] of Object.entries(profiles)) await db.doc(`profiles/${id}`).set(data);
  for (let i = 0; i < 5; i++) {
    await db.doc(`organizations/A/questions/q${i}`).set({
      exam: 'gate', subject: 'DBMS', topic: 'SQL', difficulty: 'EASY', type: 'MCQ', question: `Q${i}`,
      options: ['x', 'y'], marks: 2, negativeMarks: 1,
    });
    await db.doc(`organizations/A/question_keys/q${i}`).set({ answer: [1], explanation: 'secret' });
  }
});
afterAll(() => env.cleanup());

describe('publishing', () => {
  it('is limited to admins and to banks they may use', async () => {
    await expect(createAssessment(db, await who('a1'), definition)).rejects.toMatchObject({ status: 403 });
    // College B has no questions and must not draw on college A's.
    await expect(createAssessment(db, await who('adminB'), definition)).rejects.toMatchObject({ status: 400 });
    await expect(createAssessment(db, await who('adminA'), { ...definition, questionCount: 6 })).rejects.toThrow('Only 5');
    await expect(resolveCaller(db, 'banned')).rejects.toMatchObject({ status: 403 });
  });
});

describe('attempts', () => {
  let id: string;
  beforeAll(async () => {
    id = (await createAssessment(db, await who('adminA'), { ...definition, audience: { branches: ['it'] } })).id;
  });

  it('is offered only to the assigned college and batch', async () => {
    expect(await listForStudent(db, await who('a1'), T0)).toHaveLength(1);
    for (const other of ['a2', 'b1', 'pub']) {
      expect(await listForStudent(db, await who(other), T0)).toHaveLength(0);
      await expect(startAttempt(db, await who(other), id, 'A', T0)).rejects.toMatchObject({ status: 404 });
    }
  });

  it('creates one attempt under concurrent starts and leaks no answers', async () => {
    const caller = await who('a1');
    const [first, second] = await Promise.all([startAttempt(db, caller, id, 'A', T0), startAttempt(db, caller, id, 'A', T0)]);
    expect(first.id).toBe(second.id);
    expect(first.questions).toHaveLength(3);
    expect(JSON.stringify(first)).not.toMatch(/secret|"explanation"|"answer":\[1\]/);
    expect(first.remainingMs).toBe(600_000);
  });

  it('grades on the server, once, and records every question', async () => {
    const caller = await who('a1');
    const attempt = await startAttempt(db, caller, id, 'A', T0);
    const answers = correct(attempt);
    const wrongId = attempt.questions[0].id;
    answers[wrongId] = { answer: [0], marked: true, timeMs: 1000 };
    answers.injected = { answer: [1], marked: false, timeMs: 1 };
    await saveResponses(db, caller, attempt.id, answers, T0 + 1000);
    const done = await submitAttempt(db, caller, attempt.id, {}, T0 + 60_000);
    expect(done.result).toMatchObject({ correct: 2, incorrect: 1, score: 3, maxScore: 6, percentage: 50, timeSpentMs: 60_000 });
    expect(done.questions[0]).not.toHaveProperty('answer');

    const again = await submitAttempt(db, caller, attempt.id, correct(attempt), T0 + 61_000);
    expect(again.result!.score).toBe(3);
    await expect(saveResponses(db, caller, attempt.id, answers, T0 + 62_000)).rejects.toMatchObject({ status: 409 });
    const rows = await db.collection('organizations/A/question_responses').where('attemptId', '==', attempt.id).get();
    expect(rows.size).toBe(3);
    expect(rows.docs[0].data()).toMatchObject({ userId: 'a1', organizationId: 'A', assessmentId: id });
  });

  it('keeps earlier attempts, ignores late answers and enforces the limit', async () => {
    const caller = await who('a1');
    const second = await startAttempt(db, caller, id, 'A', T0 + 100_000);
    expect(second.number).toBe(2);
    const late = await submitAttempt(db, caller, second.id, correct(second), T0 + 100_000 + 700_000);
    expect(late.result).toMatchObject({ attempted: 0, score: 0, timeSpentMs: 600_000 });
    await expect(startAttempt(db, caller, id, 'A', T0 + 900_000)).rejects.toThrow('all your attempts');
    const [listed] = await listForStudent(db, caller, T0 + 900_000);
    expect(listed.attempts.map((a) => a.percentage)).toEqual([50, 0]);
  });

  it('builds mastery from graded attempts, once per attempt', async () => {
    const progress = await getProgress(db, await who('a1'), T0 + 900_000);
    // Attempt 1 answered 3 (2 right); attempt 2 was submitted late with nothing counted.
    expect(progress).toMatchObject({ assessments: 2, attempted: 3, correct: 2, accuracy: 67 });
    expect(progress.topics[0]).toMatchObject({ subject: 'DBMS', topic: 'SQL', attempted: 3, level: 'NOT_ENOUGH_DATA' });
    expect(progress.history).toHaveLength(2);
    expect(await getProgress(db, await who('a2'))).toMatchObject({ assessments: 0, topics: [] });
    await assertFails(getDoc(doc(env.authenticatedContext('a1').firestore(), 'organizations/A/student_stats/a1')));
    await assertFails(setDoc(doc(env.authenticatedContext('a1').firestore(), 'organizations/A/student_stats/a1'), { correct: 99 }));
  });

  it('never lets another user touch an attempt', async () => {
    const attemptId = `${id}_a1_1`;
    for (const other of ['a2', 'b1', 'adminA']) {
      await expect(getAttempt(db, await who(other), attemptId)).rejects.toMatchObject({ status: 404 });
      await expect(submitAttempt(db, await who(other), attemptId, {})).rejects.toMatchObject({ status: 404 });
    }
  });

  it('shows results to the college’s admin only', async () => {
    expect(await listResults(db, await who('adminA'), id, 'B')).toHaveLength(2);
    expect(await listResults(db, await who('adminB'), id, 'A')).toHaveLength(0);
    await expect(listResults(db, await who('a1'), id, 'A')).rejects.toMatchObject({ status: 403 });
  });

  it('blocks direct client access to assessments, attempts and responses', async () => {
    const client = env.authenticatedContext('a1').firestore();
    for (const path of [
      `organizations/A/assessments/${id}`, `organizations/A/attempts/${id}_a1_1`,
      `organizations/A/question_responses/${id}_a1_1_q0`, `organizations/A/attempt_counters/${id}_a1`,
    ]) {
      await assertFails(getDoc(doc(client, path)));
      await assertFails(setDoc(doc(client, path), { count: 0, userId: 'a1' }));
    }
  });

  it('counts an abandoned attempt once its time has passed', async () => {
    const id2 = (await createAssessment(db, await who('adminA'), definition)).id;
    const caller = await who('a2');
    const attempt = await startAttempt(db, caller, id2, 'A', T0);
    await saveResponses(db, caller, attempt.id, correct(attempt), T0 + 1000);
    expect((await getProgress(db, caller, T0 + 2000)).assessments).toBe(0);
    expect(await getProgress(db, caller, T0 + 700_000)).toMatchObject({ assessments: 1, correct: 3 });
    expect((await getProgress(db, caller, T0 + 800_000)).assessments).toBe(1);
  });

  it('respects the window and closing', async () => {
    const admin = await who('adminA');
    const caller = await who('a2');
    const windowed = (await createAssessment(db, admin, { ...definition, startsAt: T0, endsAt: T0 + 120_000 })).id;
    await expect(startAttempt(db, caller, windowed, 'A', T0 - 1)).rejects.toThrow('not started');
    expect((await startAttempt(db, caller, windowed, 'A', T0 + 60_000)).remainingMs).toBe(60_000);
    await expect(startAttempt(db, await who('a1'), windowed, 'A', T0 + 120_000)).rejects.toThrow('ended');
    await setAssessmentStatus(db, admin, windowed, 'closed');
    await expect(startAttempt(db, await who('a1'), windowed, 'A', T0 + 1000)).rejects.toThrow('closed');
    await expect(setAssessmentStatus(db, await who('adminB'), windowed, 'published')).rejects.toMatchObject({ status: 404 });
  });
});
