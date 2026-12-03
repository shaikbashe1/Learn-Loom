import { auth } from '@/db/firebase';
import type { AssignmentSummary } from '../../api/_shared/assignment-service';

export type { AssignmentSummary };

export interface ScoredItem { id: string; title: string; score: number | null }
export interface MyAssignment {
  id: string; title: string; description: string; dueAt: number | null;
  quizzes: ScoredItem[]; problems: ScoredItem[]; total: number; max: number;
}
export interface RankRow { rank: number; name: string; total: number; percent: number; isMe: boolean }
export interface Leaderboard { title: string; max: number; participants: number; top: RankRow[]; me: RankRow | null }
export interface College { id: string; name: string }
export interface ResultRow {
  rank: number; userId: string; name: string; email: string; college: string; orgId: string | null;
  quiz: Record<string, number>; code: Record<string, number>; total: number; max: number; percent: number;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/assignments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? 'The assignment service is not available on this server.');
  return data as T;
}

export const listMyAssignments = async () => (await call<{ assignments: MyAssignment[] }>({ action: 'list' })).assignments;
export const getLeaderboard = (assignmentId: string) => call<Leaderboard>({ action: 'leaderboard', assignmentId });
export const listManagedAssignments = () =>
  call<{ canCreate: boolean; assignments: AssignmentSummary[]; colleges: College[] }>({ action: 'managed' });
export const createAssignment = (assignment: Record<string, unknown>) => call<{ id: string }>({ action: 'create', assignment });
export const setAssignmentStatus = (assignmentId: string, status: 'published' | 'closed') =>
  call<{ ok: true }>({ action: 'set-status', assignmentId, status });
export const getAssignmentResults = (assignmentId: string, college: string) =>
  call<{ assignment: AssignmentSummary; rows: ResultRow[] }>({ action: 'results', assignmentId, college });
