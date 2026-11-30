import { auth } from '@/db/firebase';
import type { AssessmentSummary, AttemptView } from '../../api/_shared/assessment-service';
import type { Response, Result } from '../../api/_shared/grading';
import type { Progress } from '../../api/_shared/mastery';

export type { AssessmentSummary, AttemptView, Progress, Response, Result };

export type StudentAssessment = AssessmentSummary & {
  attempts: { id: string; number: number; status: string; percentage: number | null }[];
};

export interface ResultRow {
  attemptId: string; name: string; email: string; number: number; status: string;
  score: number | null; maxScore: number | null; percentage: number | null;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/assessments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? 'The assessment service is not available on this server.');
  return data as T;
}

export const listAssessments = async () =>
  (await call<{ assessments: StudentAssessment[] }>({ action: 'list' })).assessments;
export const startAttempt = (assessmentId: string, organizationId: string | null) =>
  call<AttemptView>({ action: 'start', assessmentId, organizationId });
export const getProgress = () => call<Progress>({ action: 'progress' });
export const getAttempt = (attemptId: string) => call<AttemptView>({ action: 'attempt', attemptId });
export const saveResponses = (attemptId: string, responses: Record<string, Response>) =>
  call<{ ok: true }>({ action: 'save', attemptId, responses });
export const submitAttempt = (attemptId: string, responses: Record<string, Response>) =>
  call<AttemptView>({ action: 'submit', attemptId, responses });

export const listManaged = async () =>
  (await call<{ assessments: AssessmentSummary[] }>({ action: 'managed' })).assessments;
export const createAssessment = (assessment: Record<string, unknown>) =>
  call<{ id: string }>({ action: 'create', assessment });
export const setAssessmentStatus = (assessmentId: string, status: 'published' | 'closed') =>
  call<{ ok: true }>({ action: 'set-status', assessmentId, status });
export const listResults = async (assessmentId: string, organizationId: string | null) =>
  (await call<{ results: ResultRow[] }>({ action: 'results', assessmentId, organizationId })).results;
