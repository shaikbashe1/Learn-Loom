// Serves the handlers in ../../api as one Cloud Function behind Firebase Hosting
// (`/api/**`). The handlers stay host-neutral: web Request in, web Response out.
import { Readable } from 'node:stream';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';
import { POST as analytics } from '../../api/analytics';
import { POST as assessments } from '../../api/assessments';
import { POST as assignments } from '../../api/assignments';
import { POST as coding } from '../../api/coding';
import { POST as collegeMembers } from '../../api/college-members';
import { POST as aiMentor } from '../../api/ai-mentor';
import { POST as aiRoadmap } from '../../api/ai-roadmap';
import { POST as codingAi } from '../../api/coding-ai';
import { GET as models } from '../../api/models';
import { POST as sendEmail } from '../../api/send-email';

setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

type Handler = (request: Request) => Promise<Response>;

const ROUTES: Record<string, Handler> = {
  analytics,
  assessments,
  assignments,
  coding,
  'college-members': collegeMembers,
  'ai-mentor': aiMentor,
  'ai-roadmap': aiRoadmap,
  'coding-ai': codingAi,
  models,
  'send-email': sendEmail,
};

export const api = onRequest({ memory: '512MiB', timeoutSeconds: 120 }, async (req, res) => {
  const name = req.path.replace(/^\/(api\/)?/, '').replace(/\/$/, '');
  if (!Object.prototype.hasOwnProperty.call(ROUTES, name)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';

  try {
    const response = await ROUTES[name](new Request(`https://${req.hostname}${req.originalUrl}`, {
      method: req.method,
      headers,
      body: hasBody && req.rawBody ? new Uint8Array(req.rawBody) : undefined,
    }));
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (!response.body) res.end();
    // Piped so the AI mentor's streamed reply reaches the browser as it arrives.
    else Readable.fromWeb(response.body as any).pipe(res);
  } catch (error) {
    console.error(`api/${name} failed`, error);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Try again.' });
    else res.end();
  }
});
