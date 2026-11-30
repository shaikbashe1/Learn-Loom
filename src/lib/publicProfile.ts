/**
 * `profiles` is private (it holds email, phone and address). Anything one user
 * may see about another comes from `public_profiles`.
 *
 * College members get no public entry, so they cannot be listed or looked up
 * from outside their college.
 */
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '@/db/firebase';

export const PUBLIC_PROFILE_FIELDS = [
  'full_name', 'username', 'avatar_url', 'role', 'bio',
  'github_url', 'linkedin_url', 'portfolio_url',
  'credits', 'streak_days', 'created_at',
] as const;

export function toPublicProfile(profile: object): Record<string, unknown> {
  const source = profile as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of PUBLIC_PROFILE_FIELDS) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

/** Keeps the caller's own public entry in step with their private profile. Never throws. */
export async function syncPublicProfile(uid: string, profile: object & { organization_id?: string | null }) {
  try {
    const ref = doc(db, 'public_profiles', uid);
    if (profile.organization_id) {
      if ((await getDoc(ref)).exists()) await deleteDoc(ref);
      return;
    }
    await setDoc(ref, toPublicProfile(profile));
  } catch (error) {
    console.error('Failed to sync public profile:', error);
  }
}

/** Returns null when the user has no public entry or it cannot be read. */
export async function getPublicProfile(uid: string): Promise<Record<string, any> | null> {
  try {
    const snap = await getDoc(doc(db, 'public_profiles', uid));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (error) {
    console.error('Failed to read public profile:', error);
    return null;
  }
}
