// The real question service, run under the real security rules.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { parseQuestionCsv } from '../../src/lib/question-import';
import {
  checkRows, deleteQuestion, importQuestions, listQuestions, logQuestionAudit, saveExam, type Exam, type Scope,
} from '../../src/services/questions';

let env: RulesTestEnvironment;
const db = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const scope = (uid: string, orgId: string | null): Scope => ({ db: db(uid), orgId, uid });
const exam: Exam = { id: 'gate', name: 'GATE', subjects: [{ name: 'DBMS', topics: ['SQL'] }] };
const HEADER = 'question,optionA,optionB,optionC,optionD,answer,subject,topic,difficulty,explanation';
const csv = (n: number) => parseQuestionCsv(
  [HEADER, ...Array.from({ length: n }, (_, i) => `Question ${i},a,b,c,d,A,DBMS,SQL,EASY,because`)].join('\n'),
).rows;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-quovexi', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const seed: Record<string, object> = {
      'profiles/root': { role: 'super_admin' },
      'profiles/adminA': { role: 'college_admin', organization_id: 'A' },
      'profiles/facultyA': { role: 'faculty', organization_id: 'A' },
      'profiles/studentA': { role: 'student', organization_id: 'A' },
      'profiles/adminB': { role: 'college_admin', organization_id: 'B' },
    };
    for (const [path, data] of Object.entries(seed)) await setDoc(doc(ctx.firestore(), path), data);
  });
});
afterAll(() => env.cleanup());

describe('college bank', () => {
  it('imports more than one batch and reports duplicates on a second pass', async () => {
    const own = scope('adminA', 'A');
    const first = await checkRows(own, exam, csv(450), false);
    expect(first.rows.every((r) => r.status === 'ready')).toBe(true);
    expect(await importQuestions(own, 'gate', first.rows)).toBe(450);
    await logQuestionAudit(own, 'questions.imported', 'gate: 450');
    const second = await checkRows(own, exam, csv(451), false);
    expect(second.rows.filter((r) => r.status === 'duplicate')).toHaveLength(450);
    expect(second.rows.filter((r) => r.status === 'ready')).toHaveLength(1);
    const page = await listQuestions(own, { exam: 'gate', difficulty: 'EASY' }, 25);
    expect(page.questions).toHaveLength(25);
    expect(page.hasNext).toBe(true);
    expect(page.questions[0]).not.toHaveProperty('answer');
  });

  it('hides questions and keys from students and other colleges', async () => {
    const { questions } = await listQuestions(scope('adminA', 'A'), {}, 1);
    const q = `organizations/A/questions/${questions[0].id}`;
    const key = `organizations/A/question_keys/${questions[0].id}`;
    await assertSucceeds(getDoc(doc(db('facultyA'), q)));
    await assertFails(getDoc(doc(db('facultyA'), key)));
    for (const outsider of ['studentA', 'adminB']) {
      await assertFails(getDoc(doc(db(outsider), q)));
      await assertFails(getDoc(doc(db(outsider), key)));
    }
    await assertFails(updateDoc(doc(db('adminA'), key), { answer: [1] }));
  });

  it('rejects forged questions', async () => {
    const good = { organizationId: 'A', isGlobal: false, createdBy: 'adminA', type: 'MCQ', difficulty: 'EASY', question: 'q' };
    const ref = doc(db('adminA'), 'organizations/A/questions/x');
    await assertFails(setDoc(ref, { ...good, isGlobal: true }));
    await assertFails(setDoc(ref, { ...good, answer: [0] }));
    await assertFails(setDoc(ref, { ...good, difficulty: 'X' }));
    await assertFails(setDoc(doc(db('adminB'), 'organizations/A/questions/x'), good));
    await assertSucceeds(setDoc(ref, good));
  });

  it('deletes a question and its key together', async () => {
    const own = scope('adminA', 'A');
    const { questions } = await listQuestions(own, {}, 1);
    await deleteQuestion(own, questions[0].id);
    await env.withSecurityRulesDisabled(async (ctx) => {
      expect((await getDoc(doc(ctx.firestore(), `organizations/A/question_keys/${questions[0].id}`))).exists()).toBe(false);
    });
  });
});

describe('global bank', () => {
  it('is written by super admins only; college staff cannot read keys', async () => {
    await saveExam(db('root'), exam);
    const root = scope('root', null);
    const { rows } = await checkRows(root, exam, csv(3), false);
    expect(await importQuestions(root, 'gate', rows)).toBe(3);
    await logQuestionAudit(root, 'questions.imported', 'gate: 3');
    await assertSucceeds(getDoc(doc(db('adminA'), `questions/${rows[0].id}`)));
    await assertFails(getDoc(doc(db('adminA'), `question_keys/${rows[0].id}`)));
    await assertFails(getDoc(doc(db('studentA'), `questions/${rows[0].id}`)));
    await assertFails(importQuestions(scope('adminA', null), 'gate', rows));
    await assertFails(saveExam(db('adminA'), exam));
  });
});
