// Runs and judges code on the server. Hidden test cases never leave it.
// Code executes in a sandbox service (PISTON_URL or JUDGE0_URL), never in this process.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ServiceError } from './college-service';
import { LANGUAGES, MAX_CODE_BYTES, MAX_TESTS, MIN_TESTS, normalizeOutput, type Language, type TestCase } from './coding';

export interface Execution {
  compileError: string | null;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  timeMs: number | null;
}

export type Runner = (language: Language, code: string, stdin: string, timeLimitMs: number) => Promise<Execution>;

export type Status = 'Accepted' | 'Wrong Answer' | 'Compilation Error' | 'Runtime Error' | 'Time Limit Exceeded';

const MAX_OUTPUT = 4000;
const COOLDOWN_MS = 3000;

export function pistonRunner(baseUrl: string): Runner {
  const url = `${baseUrl.replace(/\/+$/, '')}/api/v2/execute`;
  return async (language, code, stdin, timeLimitMs) => {
    const lang = LANGUAGES[language];
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: lang.piston, version: '*', files: [{ name: lang.file, content: code }], stdin,
        run_timeout: timeLimitMs, compile_timeout: 10_000,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.run) throw new Error(`Piston ${res.status}: ${data?.message ?? 'no result'}`);
    return {
      // Interpreted languages have no compile step at all.
      compileError: data.compile && data.compile.code !== 0 ? String(data.compile.output ?? 'Compilation failed') : null,
      stdout: String(data.run.stdout ?? ''),
      stderr: String(data.run.stderr ?? ''),
      exitCode: data.run.code ?? null,
      signal: data.run.signal ?? null,
      timeMs: typeof data.run.wall_time === 'number' ? data.run.wall_time : null,
    };
  };
}

// Judge0 language ids (https://ce.judge0.com/languages).
const JUDGE0_LANGUAGES: Record<Language, number> = { c: 103, cpp: 105, java: 91, python: 109, javascript: 102 };

/** Judge0 CE: a self-hosted instance or the public one at https://ce.judge0.com. */
export function judge0Runner(baseUrl: string): Runner {
  const base = baseUrl.replace(/\/+$/, '');
  const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');
  const text = (value: unknown) => (typeof value === 'string' ? Buffer.from(value, 'base64').toString('utf8') : '');
  const fields = 'stdout,stderr,compile_output,message,status,time,token';
  return async (language, code, stdin, timeLimitMs) => {
    const created = await fetch(`${base}/submissions?base64_encoded=true&wait=true&fields=${fields}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language_id: JUDGE0_LANGUAGES[language], source_code: b64(code), stdin: b64(stdin),
        cpu_time_limit: Math.min(15, Math.max(1, timeLimitMs / 1000)),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    let data: any = await created.json().catch(() => null);
    if (!created.ok || !data) throw new Error(`Judge0 ${created.status}`);
    // 1 = queued, 2 = running: the instance did not wait, so poll for the result.
    for (let i = 0; i < 20 && data.status?.id <= 2 && data.token; i++) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const poll = await fetch(`${base}/submissions/${data.token}?base64_encoded=true&fields=${fields}`, { signal: AbortSignal.timeout(15_000) });
      data = await poll.json().catch(() => data);
    }
    const status: number = data.status?.id ?? 0;
    // 13 = internal error, 14 = exec format error: the judge failed, not the program.
    if (status <= 2 || status >= 13) throw new Error(`Judge0 status ${status}: ${data.status?.description ?? ''}`);
    const seconds = Number(data.time);
    return {
      compileError: status === 6 ? text(data.compile_output) || 'Compilation failed' : null,
      stdout: text(data.stdout),
      stderr: text(data.stderr) || (status >= 7 ? text(data.message) : ''),
      exitCode: status === 3 || status === 4 ? 0 : 1,
      signal: status === 5 ? 'SIGKILL' : null,
      timeMs: Number.isFinite(seconds) ? Math.round(seconds * 1000) : null,
    };
  };
}

function verdictOf(run: Execution, expected: string): Status {
  if (run.compileError !== null) return 'Compilation Error';
  // Piston kills a program that exceeds its time limit.
  if (run.signal === 'SIGKILL') return 'Time Limit Exceeded';
  if (run.exitCode !== 0) return 'Runtime Error';
  return normalizeOutput(run.stdout) === normalizeOutput(expected) ? 'Accepted' : 'Wrong Answer';
}

function parseRequest(language: unknown, code: unknown): [Language, string] {
  if (typeof language !== 'string' || !Object.prototype.hasOwnProperty.call(LANGUAGES, language)) {
    throw new ServiceError(400, 'Unsupported language');
  }
  if (typeof code !== 'string' || !code.trim()) throw new ServiceError(400, 'Write some code first');
  if (Buffer.byteLength(code) > MAX_CODE_BYTES) throw new ServiceError(400, 'The code is too long');
  return [language as Language, code];
}

/** One execution request at a time per user, a few seconds apart. */
async function throttle(db: Firestore, uid: string, now: number) {
  const ref = db.doc(`coding_limits/${uid}`);
  await db.runTransaction(async (tx) => {
    const last = (await tx.get(ref)).data()?.at ?? 0;
    if (now - last < COOLDOWN_MS) throw new ServiceError(429, 'Please wait a few seconds before running again');
    tx.set(ref, { at: now });
  });
}

async function loadProblem(db: Firestore, problemId: unknown) {
  if (typeof problemId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(problemId)) {
    throw new ServiceError(400, 'Invalid problem');
  }
  const problem = (await db.doc(`coding_problems/${problemId}`).get()).data();
  if (!problem) throw new ServiceError(404, 'Problem not found');
  return { id: problemId, problem, timeLimit: Number(problem.time_limit_ms) || 2000 };
}

async function execute(runner: Runner, ...args: Parameters<Runner>): Promise<Execution> {
  try {
    return await runner(...args);
  } catch (error) {
    console.error('Code execution failed', error);
    throw new ServiceError(502, 'The code runner is unavailable. Nothing was recorded; try again later.');
  }
}

/** Runs once against the student's own input. Nothing is recorded. */
export async function runCode(
  db: Firestore, runner: Runner, uid: string, problemId: unknown, language: unknown, code: unknown, stdin: unknown,
  now = Date.now(),
) {
  const [lang, source] = parseRequest(language, code);
  const { timeLimit } = await loadProblem(db, problemId);
  const input = typeof stdin === 'string' ? stdin.slice(0, 20_000) : '';
  await throttle(db, uid, now);
  const run = await execute(runner, lang, source, input, timeLimit);
  const status = run.compileError !== null ? 'Compilation Error'
    : run.signal === 'SIGKILL' ? 'Time Limit Exceeded' : run.exitCode !== 0 ? 'Runtime Error' : 'Finished';
  return {
    status,
    output: (run.compileError ?? `${run.stdout}${run.stderr}`).slice(0, MAX_OUTPUT),
    timeMs: run.timeMs,
  };
}

/** Judges against every test case and records the submission. */
export async function submitCode(
  db: Firestore, runner: Runner, uid: string, problemId: unknown, language: unknown, code: unknown, now = Date.now(),
) {
  const [lang, source] = parseRequest(language, code);
  const { id, timeLimit } = await loadProblem(db, problemId);
  const tests: TestCase[] = ((await db.doc(`coding_problem_tests/${id}`).get()).data()?.tests ?? []).slice(0, MAX_TESTS);
  if (tests.length < MIN_TESTS) {
    throw new ServiceError(409, `This problem needs at least ${MIN_TESTS} test cases before it can be submitted. Use Run Code to try your program.`);
  }
  await throttle(db, uid, now);

  let status: Status = 'Accepted';
  let passed = 0;
  let timeMs: number | null = null;
  let failure: { test: number; hidden: boolean; input?: string; expected?: string; output?: string } | null = null;

  for (const [index, test] of tests.entries()) {
    const run = await execute(runner, lang, source, test.input, timeLimit);
    if (run.timeMs !== null) timeMs = Math.max(timeMs ?? 0, run.timeMs);
    const verdict = verdictOf(run, test.expected);
    if (verdict === 'Accepted') { passed += 1; continue; }
    if (status === 'Accepted') {
      status = verdict;
      // A hidden test reveals nothing, not even what the program printed for it.
      failure = test.hidden
        ? { test: index + 1, hidden: true }
        : {
          test: index + 1, hidden: false, input: test.input, expected: test.expected,
          output: (run.compileError ?? `${run.stdout}${run.stderr}`).slice(0, MAX_OUTPUT),
        };
    }
    // The program cannot be built, or is too slow: more runs would tell us nothing.
    if (verdict === 'Compilation Error' || verdict === 'Time Limit Exceeded') {
      if (verdict === 'Compilation Error') failure = { test: index + 1, hidden: false, output: run.compileError!.slice(0, MAX_OUTPUT) };
      break;
    }
  }

  const profile = (await db.doc(`profiles/${uid}`).get()).data();
  const ref = db.collection('coding_submissions').doc();
  await ref.create({
    user_id: uid,
    organizationId: profile?.organization_id ?? null,
    problem_id: id,
    language: lang,
    source_code: source,
    verdict: status,
    testCasesPassed: passed,
    totalTestCases: tests.length,
    executionTime: timeMs,
    time_ms: timeMs,
    // Marks records graded here; older ones were written by the browser.
    judged: true,
    submittedAt: now,
    created_at: new Date(now).toISOString(),
    serverCreatedAt: FieldValue.serverTimestamp(),
  });

  return { submissionId: ref.id, status, passed, total: tests.length, timeMs, failure };
}
