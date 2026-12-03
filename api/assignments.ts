import { adminAuth, adminDb } from './_shared/firebase-setup';
import { ServiceError } from './_shared/college-service';
import { resolveCaller } from './_shared/assessment-service';
import {
  createAssignment, leaderboard, listForStudent, listManaged, results, setAssignmentStatus,
} from './_shared/assignment-service';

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
    const caller = await resolveCaller(adminDb, user.uid);

    switch (body.action) {
      case 'list': return json(200, { assignments: await listForStudent(adminDb, caller) });
      case 'leaderboard': return json(200, await leaderboard(adminDb, caller, body.assignmentId));
      case 'managed': return json(200, await listManaged(adminDb, caller));
      case 'create': return json(200, await createAssignment(adminDb, caller, body.assignment));
      case 'set-status':
        await setAssignmentStatus(adminDb, caller, body.assignmentId, body.status);
        return json(200, { ok: true });
      case 'results': return json(200, await results(adminDb, caller, body.assignmentId, body.college));
      default: return json(400, { error: 'Unknown action' });
    }
  } catch (error) {
    if (error instanceof ServiceError) return json(error.status, { error: error.message });
    console.error('assignments failed', error);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
