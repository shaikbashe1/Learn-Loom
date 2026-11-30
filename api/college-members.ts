import { adminAuth, adminDb } from './_shared/firebase-setup';
import {
  ServiceError, assignCollegeAdmin, authorize, createFaculty, createStudents, previewStudents, setFacultyClasses,
  setMemberSuspended,
} from './_shared/college-service';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Same-origin only: no CORS headers on purpose.
export async function POST(req: Request): Promise<Response> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return json(401, { error: 'Sign in first' });

  let caller;
  try {
    // checkRevoked: a suspended admin loses access at once.
    caller = await adminAuth.verifyIdToken(token, true);
  } catch {
    return json(401, { error: 'Your session has expired. Sign in again.' });
  }
  if (!caller.email_verified) return json(403, { error: 'Verify your email first' });

  try {
    const body: any = await req.json().catch(() => null);
    if (!body) return json(400, { error: 'Invalid request' });

    const deps = { auth: adminAuth, db: adminDb };
    const ctx = await authorize(deps, caller.uid, body.organizationId);

    switch (body.action) {
      case 'preview': return json(200, { results: await previewStudents(deps, ctx, body.rows) });
      case 'create': return json(200, { results: await createStudents(deps, ctx, body.rows) });
      case 'set-status':
        await setMemberSuspended(deps, ctx, body.userId, body.suspended);
        return json(200, { ok: true });
      case 'create-faculty': return json(200, await createFaculty(deps, ctx, body.name, body.email));
      case 'set-classes':
        await setFacultyClasses(deps, ctx, body.userId, body.classes);
        return json(200, { ok: true });
      case 'assign-admin': return json(200, await assignCollegeAdmin(deps, ctx, body.name, body.email));
      default: return json(400, { error: 'Unknown action' });
    }
  } catch (error) {
    if (error instanceof ServiceError) return json(error.status, { error: error.message });
    console.error('college-members failed', error);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
