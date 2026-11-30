import { auth } from '@/db/firebase';

export interface RunResult { status: string; output: string; timeMs: number | null }

export interface SubmitResult {
  submissionId: string;
  status: string;
  passed: number;
  total: number;
  timeMs: number | null;
  failure: { test: number; hidden: boolean; input?: string; expected?: string; output?: string } | null;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/coding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? 'The code runner is not available on this server.');
  return data as T;
}

export const runCode = (problemId: string, language: string, code: string, stdin: string) =>
  call<RunResult>({ action: 'run', problemId, language, code, stdin });

export const submitCode = (problemId: string, language: string, code: string) =>
  call<SubmitResult>({ action: 'submit', problemId, language, code });
