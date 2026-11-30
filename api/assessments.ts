import { adminAuth, adminDb } from './_shared/firebase-setup';
import { ServiceError } from './_shared/college-service';
import {
  createAssessment, getAttempt, getProgress, listForStudent, listManaged, listResults, resolveCaller, saveResponses,
  setAssessmentStatus, startAttempt, submitAttempt,
} from './_shared/assessment-service';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Same-origin only: no CORS headers on purpose.
export async function POST(req: Request): Promise<Response> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return json(401, { error: 'Sign in first' });

  let user;
  try {
    user = await adminAuth.verifyIdToken(token);
  } catch {
    return json(401, { error: 'Your session has expired. Sign in again.' });
  }
  if (!user.email_verified) return json(403, { error: 'Verify your email first' });

  try {
    const body: any = await req.json().catch(() => null);
    if (!body) return json(400, { error: 'Invalid request' });
    const db = adminDb;
    const caller = await resolveCaller(db, user.uid);

    switch (body.action) {
      case 'list': return json(200, { assessments: await listForStudent(db, caller) });
      case 'progress': return json(200, await getProgress(db, caller));
      case 'start': return json(200, await startAttempt(db, caller, body.assessmentId, body.organizationId));
      case 'attempt': return json(200, await getAttempt(db, caller, body.attemptId));
      case 'save':
        await saveResponses(db, caller, body.attemptId, body.responses);
        return json(200, { ok: true });
      case 'submit': return json(200, await submitAttempt(db, caller, body.attemptId, body.responses));
      case 'managed': return json(200, { assessments: await listManaged(db, caller) });
      case 'create': return json(200, await createAssessment(db, caller, body.assessment));
      case 'set-status':
        await setAssessmentStatus(db, caller, body.assessmentId, body.status);
        return json(200, { ok: true });
      case 'results':
        return json(200, { results: await listResults(db, caller, body.assessmentId, body.organizationId) });
      default: return json(400, { error: 'Unknown action' });
    }
  } catch (error) {
    if (error instanceof ServiceError) return json(error.status, { error: error.message });
    console.error('assessments failed', error);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
