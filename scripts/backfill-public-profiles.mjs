// Creates public_profiles entries for existing users who belong to no college.
// Dry run by default; pass --apply to write.
// Credentials come from GOOGLE_APPLICATION_CREDENTIALS (never commit that file).
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Keep in step with PUBLIC_PROFILE_FIELDS in src/lib/publicProfile.ts.
const FIELDS = ['full_name', 'username', 'avatar_url', 'role', 'bio', 'github_url',
  'linkedin_url', 'portfolio_url', 'credits', 'streak_days', 'created_at'];

const apply = process.argv.includes('--apply');
initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID || 'quovexi' });
const db = getFirestore();

let last = null;
let written = 0;
let skipped = 0;
for (;;) {
  let q = db.collection('profiles').orderBy('__name__').limit(400);
  if (last) q = q.startAfter(last);
  const page = await q.get();
  if (page.empty) break;

  const batch = db.batch();
  for (const doc of page.docs) {
    const data = doc.data();
    if (data.organization_id) { skipped++; continue; }
    const entry = Object.fromEntries(FIELDS.filter((f) => data[f] !== undefined).map((f) => [f, data[f]]));
    batch.set(db.collection('public_profiles').doc(doc.id), entry);
    written++;
  }
  if (apply) await batch.commit();
  last = page.docs[page.docs.length - 1];
}
console.log(`${apply ? 'Wrote' : 'Would write'} ${written} public profiles; skipped ${skipped} college members.`);
