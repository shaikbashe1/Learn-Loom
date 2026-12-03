// Server judging under emulator, with a stand-in for the Piston sandbox.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { addDoc, collection, doc, getDoc, setDoc, type Firestore as ClientDb } from 'firebase/firestore';
import { pistonRunner, runCode, submitCode, type Execution, type Runner } from '../../api/_shared/judge';
import { loadTests, saveProblem } from '../../src/services/coding';

let db: Firestore;
let env: RulesTestEnvironment;
let id: string;
let clock = 1_000_000;
const tick = () => { clock += 10_000; return clock; };
const client = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as ClientDb;
const ok = (stdout: string, extra: Partial<Execution> = {}): Execution =>
  ({ compileError: null, stdout, stderr: '', exitCode: 0, signal: null, timeMs: 12, ...extra });
const adds: Runner = async (_l, _c, stdin) => ok(`${stdin.split(' ').reduce((a, b) => a + Number(b), 0)}\n`);

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-quovexi', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.clearFirestore();
  db = getFirestore(initializeApp({ projectId: 'demo-quovexi' }, 'coding-test'));
  await db.doc('profiles/root').set({ role: 'super_admin' });
  await db.doc('profiles/stu').set({ role: 'student', organization_id: 'A' });
  id = await saveProblem(client('root'), {
    title: 'Sum Two', description: 'Add', input_format: 'two numbers', output_format: 'sum', difficulty: 'Easy',
    topic: 'Maths', company_tags: ['X'], constraints: [], hints: ['Add them'], time_limit_ms: 1000,
    examples: [{ input: '1 2', output: '3', explanation: '' }],
    tests: [
      { input: '1 2', expected: '3', hidden: false }, { input: '40 2', expected: '42', hidden: true },
      ...[[1, 1], [5, 5], [0, 0], [7, 8], [100, 1]].map(([a, b]) => ({ input: `${a} ${b}`, expected: String(a + b), hidden: true })),
    ],
  });
});
afterAll(() => env.cleanup());

describe('hidden tests', () => {
  it('are unreadable by students and not stored on the problem', async () => {
    await assertSucceeds(getDoc(doc(client('stu'), 'coding_problems', id)));
    await assertFails(getDoc(doc(client('stu'), 'coding_problem_tests', id)));
    await assertFails(setDoc(doc(client('stu'), 'coding_problem_tests', id), { tests: [] }));
    expect(JSON.stringify((await db.doc(`coding_problems/${id}`).get()).data())).not.toContain('42');
    expect(await loadTests(client('root'), id)).toHaveLength(7);
  });
  it('cannot be bypassed by writing a submission from the browser', async () => {
    await assertFails(addDoc(collection(client('stu'), 'coding_submissions'), { user_id: 'stu', verdict: 'Accepted', judged: true }));
  });
});

describe('judging', () => {
  it('records an accepted submission with the required fields', async () => {
    const result = await submitCode(db, adds, 'stu', id, 'python', 'code', tick());
    expect(result).toMatchObject({ status: 'Accepted', passed: 7, total: 7, timeMs: 12, failure: null });
    const saved = (await db.doc(`coding_submissions/${result.submissionId}`).get()).data();
    expect(saved).toMatchObject({
      user_id: 'stu', organizationId: 'A', problem_id: id, language: 'python', verdict: 'Accepted',
      testCasesPassed: 7, totalTestCases: 7, executionTime: 12, judged: true, submittedAt: clock,
    });
    await assertSucceeds(getDoc(doc(client('stu'), 'coding_submissions', result.submissionId)));
  });

  it('reveals nothing about a failed hidden test', async () => {
    const cheat: Runner = async () => ok('3');
    const result = await submitCode(db, cheat, 'stu', id, 'c', 'code', tick());
    expect(result).toMatchObject({ status: 'Wrong Answer', passed: 1, failure: { test: 2, hidden: true } });
    expect(JSON.stringify(result)).not.toMatch(/42|40/);
  });

  it('classifies compile errors, crashes and timeouts', async () => {
    const cases: [Partial<Execution>, string][] = [
      [{ compileError: 'syntax' }, 'Compilation Error'], [{ exitCode: 1 }, 'Runtime Error'],
      [{ exitCode: null, signal: 'SIGKILL' }, 'Time Limit Exceeded'],
    ];
    for (const [extra, status] of cases) {
      const result = await submitCode(db, async () => ok('', extra), 'stu', id, 'java', 'code', tick());
      expect(result).toMatchObject({ status, passed: 0 });
    }
  });

  it('records nothing when the runner is down, and rate limits', async () => {
    const before = (await db.collection('coding_submissions').count().get()).data().count;
    await expect(submitCode(db, async () => { throw new Error('down'); }, 'stu', id, 'cpp', 'x', tick()))
      .rejects.toMatchObject({ status: 502 });
    await expect(runCode(db, adds, 'stu', id, 'cpp', 'x', '1 1', clock + 100)).rejects.toMatchObject({ status: 429 });
    expect((await db.collection('coding_submissions').count().get()).data().count).toBe(before);
    expect(await runCode(db, adds, 'stu', id, 'javascript', 'x', '5 6', tick())).toMatchObject({ status: 'Finished', output: '11\n' });
  });

  it('rejects bad requests and untested problems', async () => {
    await expect(submitCode(db, adds, 'stu', id, 'ruby', 'x', tick())).rejects.toMatchObject({ status: 400 });
    await expect(submitCode(db, adds, 'stu', id, 'toString', 'x', tick())).rejects.toMatchObject({ status: 400 });
    await expect(submitCode(db, adds, 'stu', id, 'c', 'x'.repeat(70_000), tick())).rejects.toMatchObject({ status: 400 });
    await db.doc('coding_problems/bare').set({ title: 'No tests' });
    await db.doc('coding_problem_tests/bare').set({ tests: [{ input: '', expected: '1', hidden: true }] });
    await expect(submitCode(db, adds, 'stu', 'bare', 'c', 'x', tick())).rejects.toMatchObject({ status: 409 });
  });
});

describe('pistonRunner', () => {
  it('sends the Piston request shape and reads interpreted and compiled replies', async () => {
    const seen: any[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        seen.push({ url: req.url, body: JSON.parse(body) });
        const compiled = seen.length > 1;
        res.end(JSON.stringify({
          run: { stdout: 'hi', stderr: '', code: 0, signal: null },
          ...(compiled ? { compile: { code: 1, output: 'bad' } } : {}),
        }));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const run = pistonRunner(`http://127.0.0.1:${(server.address() as any).port}/`);
    // No compile step must not look like a compile error.
    expect(await run('python', 'print()', 'in', 900)).toMatchObject({ compileError: null, stdout: 'hi', timeMs: null });
    expect((await run('java', 'x', '', 900)).compileError).toBe('bad');
    server.close();
    expect(seen[0].url).toBe('/api/v2/execute');
    expect(seen[0].body).toMatchObject({ language: 'python', version: '*', stdin: 'in', run_timeout: 900, files: [{ name: 'main.py' }] });
  });
});
