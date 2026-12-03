import { adminAuth, adminDb } from './_shared/firebase-setup';
import { ServiceError } from './_shared/college-service';
import { judge0Runner, pistonRunner, runCode, submitCode } from './_shared/judge';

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

  // No built-in default: student code goes only to a runner the owner chose.
  const { PISTON_URL, JUDGE0_URL } = process.env;
  if (!PISTON_URL && !JUDGE0_URL) return json(503, { error: 'Code execution is not configured on this server.' });

  try {
    const body: any = await req.json().catch(() => null);
    if (!body) return json(400, { error: 'Invalid request' });
    const profile = (await adminDb.doc(`profiles/${user.uid}`).get()).data();
    if (!profile || profile.is_suspended === true) return json(403, { error: 'Your account cannot run code' });
    const runner = PISTON_URL ? pistonRunner(PISTON_URL) : judge0Runner(JUDGE0_URL!);

    switch (body.action) {
      case 'run':
        return json(200, await runCode(adminDb, runner, user.uid, body.problemId, body.language, body.code, body.stdin));
      case 'submit':
        return json(200, await submitCode(adminDb, runner, user.uid, body.problemId, body.language, body.code));
      default: return json(400, { error: 'Unknown action' });
    }
  } catch (error) {
    if (error instanceof ServiceError) return json(error.status, { error: error.message });
    console.error('coding failed', error);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
