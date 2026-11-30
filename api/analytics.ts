import { adminAuth, adminDb } from './_shared/firebase-setup';
import { ServiceError } from './_shared/college-service';
import { overview, resolveViewer, studentDetail } from './_shared/analytics-service';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Same-origin only: no CORS headers on purpose.
export async function POST(req: Request): Promise<Response> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return json(401, { error: 'Sign in first' });

  let user;
  try {
    user = await adminAuth.verifyIdToken(token, true);
  } catch {
    return json(401, { error: 'Your session has expired. Sign in again.' });
  }
  if (!user.email_verified) return json(403, { error: 'Verify your email first' });

  try {
    const body: any = await req.json().catch(() => null);
    if (!body) return json(400, { error: 'Invalid request' });
    const viewer = await resolveViewer(adminDb, user.uid, body.organizationId);

    switch (body.action) {
      case 'overview': return json(200, await overview(adminDb, viewer, body.filters));
      case 'student': return json(200, await studentDetail(adminDb, viewer, body.userId));
      default: return json(400, { error: 'Unknown action' });
    }
  } catch (error) {
    if (error instanceof ServiceError) return json(error.status, { error: error.message });
    console.error('analytics failed', error);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
