// College member management. Runs only on the server with the Admin SDK, so every
// check here replaces what the security rules would otherwise do.
import type { Auth } from 'firebase-admin/auth';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { BATCH_SIZE, validateMember, type MemberInput } from './student-import';

export interface Deps { auth: Auth; db: Firestore }

export class ServiceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface RowResult {
  email: string;
  status: 'ready' | 'created' | 'skipped' | 'failed';
  reason?: string;
  uid?: string;
}

interface Context { actorId: string; orgId: string; orgName: string; isSuperAdmin: boolean }

const SUPER = ['super_admin', 'admin'];
const COLLEGE_ADMIN = ['college_admin', 'org_admin'];

/** Resolves who is calling and whether they may manage this college. */
export async function authorize(deps: Deps, actorId: string, orgId: unknown): Promise<Context> {
  if (typeof orgId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(orgId)) {
    throw new ServiceError(400, 'organizationId is required');
  }
  const actor = (await deps.db.doc(`profiles/${actorId}`).get()).data();
  const isSuperAdmin = !!actor && SUPER.includes(actor.role);
  const isOwnAdmin = !!actor && COLLEGE_ADMIN.includes(actor.role) && actor.organization_id === orgId;
  if (!actor || actor.is_suspended === true || !(isSuperAdmin || isOwnAdmin)) {
    throw new ServiceError(403, 'You cannot manage this college');
  }
  const org = (await deps.db.doc(`organizations/${orgId}`).get()).data();
  if (!org) throw new ServiceError(404, 'College not found');
  if (org.status !== 'approved') throw new ServiceError(403, 'This college is not approved');
  return { actorId, orgId, orgName: String(org.name ?? ''), isSuperAdmin };
}

const rollRef = (deps: Deps, orgId: string, roll: string) =>
  deps.db.doc(`organizations/${orgId}/roll_numbers/${encodeURIComponent(roll)}`);

function audit(deps: Deps, ctx: Context, action: string, resource: string) {
  return deps.db.collection(`organizations/${ctx.orgId}/audit_logs`).add({
    actorId: ctx.actorId,
    organizationId: ctx.orgId,
    action,
    resource,
    timestamp: FieldValue.serverTimestamp(),
  });
}

async function findAccount(deps: Deps, email: string) {
  try {
    return await deps.auth.getUserByEmail(email);
  } catch (error: any) {
    if (error?.code === 'auth/user-not-found') return null;
    throw error;
  }
}

function requireRows(rows: unknown): Record<string, unknown>[] {
  if (!Array.isArray(rows) || !rows.length || rows.length > BATCH_SIZE || rows.some((r) => !r || typeof r !== 'object')) {
    throw new ServiceError(400, `Send between 1 and ${BATCH_SIZE} rows`);
  }
  return rows;
}

/** Why a valid row cannot be created, or null. Writes nothing. */
async function conflict(deps: Deps, ctx: Context, member: MemberInput): Promise<string | null> {
  // An existing account is never taken over: its owner did not agree to join.
  if (await findAccount(deps, member.email)) return 'an account with this email already exists';
  if ((await rollRef(deps, ctx.orgId, member.rollNumber).get()).exists) return 'roll number already in use';
  return null;
}

export async function previewStudents(deps: Deps, ctx: Context, rows: unknown): Promise<RowResult[]> {
  const results: RowResult[] = [];
  for (const raw of requireRows(rows)) {
    const { value, errors } = validateMember(raw);
    if (!value) { results.push({ email: String(raw.email ?? ''), status: 'failed', reason: errors.join('; ') }); continue; }
    const reason = await conflict(deps, ctx, value);
    results.push(reason ? { email: value.email, status: 'skipped', reason } : { email: value.email, status: 'ready' });
  }
  return results;
}

async function createStudent(deps: Deps, ctx: Context, member: MemberInput): Promise<RowResult> {
  const { email, rollNumber } = member;
  const existing = await conflict(deps, ctx, member);
  if (existing) return { email, status: 'skipped', reason: existing };

  // create() fails if the document exists, which makes the roll number unique under concurrency.
  const roll = rollRef(deps, ctx.orgId, rollNumber);
  try {
    await roll.create({ organizationId: ctx.orgId, createdAt: FieldValue.serverTimestamp() });
  } catch (error: any) {
    if (error?.code === 6) return { email, status: 'skipped', reason: 'roll number already in use' };
    throw error;
  }

  let uid: string | undefined;
  try {
    // No password: the only way in is the invitation sent to this mailbox, so the
    // address counts as verified (setting a password does not reliably verify it).
    uid = (await deps.auth.createUser({ email, displayName: member.name, emailVerified: true })).uid;
    await deps.db.doc(`profiles/${uid}`).create({
      id: uid,
      email,
      full_name: member.name,
      role: 'student',
      organization_id: ctx.orgId,
      college_name: ctx.orgName,
      roll_number: rollNumber,
      branch: member.branch,
      year: member.year,
      section: member.section,
      onboarding_completed: true,
      credits: 0,
      streak_days: 0,
      created_at: new Date().toISOString(),
    });
    await roll.update({ uid });
  } catch (error: any) {
    if (uid) await deps.auth.deleteUser(uid).catch(console.error);
    await roll.delete().catch(console.error);
    if (error?.code === 'auth/email-already-exists') {
      return { email, status: 'skipped', reason: 'an account with this email already exists' };
    }
    console.error('Failed to create student', error);
    return { email, status: 'failed', reason: 'could not create the account' };
  }
  await audit(deps, ctx, 'student.created', `profiles/${uid}`);
  return { email, status: 'created', uid };
}

export async function createStudents(deps: Deps, ctx: Context, rows: unknown): Promise<RowResult[]> {
  const results: RowResult[] = [];
  for (const raw of requireRows(rows)) {
    const { value, errors } = validateMember(raw);
    results.push(value
      ? await createStudent(deps, ctx, value)
      : { email: String(raw.email ?? ''), status: 'failed', reason: errors.join('; ') });
  }
  return results;
}

export async function setMemberSuspended(deps: Deps, ctx: Context, uid: unknown, suspended: unknown) {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || typeof suspended !== 'boolean') {
    throw new ServiceError(400, 'userId and suspended are required');
  }
  const ref = deps.db.doc(`profiles/${uid}`);
  const member = (await ref.get()).data();
  // Same answer for "does not exist" and "another college", so ids cannot be probed.
  if (!member || member.organization_id !== ctx.orgId) throw new ServiceError(404, 'Member not found');
  const allowed = ctx.isSuperAdmin ? ['student', 'faculty', ...COLLEGE_ADMIN] : ['student', 'faculty'];
  if (uid === ctx.actorId || !allowed.includes(member.role)) throw new ServiceError(403, 'You cannot change this member');

  await deps.auth.updateUser(uid, { disabled: suspended });
  if (suspended) await deps.auth.revokeRefreshTokens(uid);
  await ref.update({ is_suspended: suspended });
  await audit(deps, ctx, suspended ? 'member.suspended' : 'member.reactivated', `profiles/${uid}`);
}

export async function createFaculty(deps: Deps, ctx: Context, name: unknown, email: unknown) {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !cleanName || cleanName.length > 120) {
    throw new ServiceError(400, 'A name and a valid email are required');
  }
  if (await findAccount(deps, cleanEmail)) throw new ServiceError(409, 'An account with this email already exists');

  // Same reasoning as for students: only the mailbox owner can set a password.
  const { uid } = await deps.auth.createUser({ email: cleanEmail, displayName: cleanName, emailVerified: true });
  try {
    await deps.db.doc(`profiles/${uid}`).create({
      id: uid, email: cleanEmail, full_name: cleanName, role: 'faculty', organization_id: ctx.orgId,
      college_name: ctx.orgName, assigned_classes: [], onboarding_completed: true, credits: 0, streak_days: 0,
      created_at: new Date().toISOString(),
    });
  } catch (error) {
    await deps.auth.deleteUser(uid).catch(console.error);
    throw error;
  }
  await audit(deps, ctx, 'faculty.created', `profiles/${uid}`);
  return { uid, email: cleanEmail };
}

export async function setFacultyClasses(deps: Deps, ctx: Context, uid: unknown, classes: unknown) {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !Array.isArray(classes) || classes.length > 50) {
    throw new ServiceError(400, 'userId and up to 50 classes are required');
  }
  const clean = classes.map((c: any) => {
    const branch = typeof c?.branch === 'string' ? c.branch.trim() : '';
    const section = typeof c?.section === 'string' ? c.section.trim().toUpperCase() : '';
    const year = c?.year ?? null;
    if (!branch || branch.length > 120 || section.length > 20 || !(year === null || (Number.isInteger(year) && year >= 1 && year <= 6))) {
      throw new ServiceError(400, 'Each class needs a branch; year must be 1 to 6');
    }
    return { branch, year, section };
  });
  const ref = deps.db.doc(`profiles/${uid}`);
  const member = (await ref.get()).data();
  if (!member || member.organization_id !== ctx.orgId || !['faculty', 'instructor'].includes(member.role)) {
    throw new ServiceError(404, 'Faculty member not found');
  }
  await ref.update({ assigned_classes: clean });
  await audit(deps, ctx, 'faculty.classes_changed', `profiles/${uid}`);
}

/** Super admin only. Creates the account, or promotes an existing college-less one. */
export async function assignCollegeAdmin(deps: Deps, ctx: Context, name: unknown, email: unknown) {
  if (!ctx.isSuperAdmin) throw new ServiceError(403, 'Only a super admin can appoint a college admin');
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !cleanName || cleanName.length > 120) {
    throw new ServiceError(400, 'A name and a valid email are required');
  }

  const account = await findAccount(deps, cleanEmail);
  // Anyone can register an address they do not own; promote only proven ones.
  if (account && !account.emailVerified) {
    throw new ServiceError(409, 'An unverified account uses this email. Its owner must verify it first.');
  }
  const uid = account?.uid
    ?? (await deps.auth.createUser({ email: cleanEmail, displayName: cleanName, emailVerified: true })).uid;
  const ref = deps.db.doc(`profiles/${uid}`);
  const current = (await ref.get()).data();
  if (current && SUPER.includes(current.role)) throw new ServiceError(409, 'That account is a platform admin');
  if (current?.organization_id && current.organization_id !== ctx.orgId) {
    throw new ServiceError(409, 'That account belongs to another college');
  }

  await ref.set({
    ...(current ? {} : {
      id: uid, email: cleanEmail, full_name: cleanName, credits: 0, streak_days: 0,
      created_at: new Date().toISOString(),
    }),
    role: 'college_admin',
    organization_id: ctx.orgId,
    college_name: ctx.orgName,
    onboarding_completed: true,
  }, { merge: true });
  await deps.db.doc(`public_profiles/${uid}`).delete();
  await audit(deps, ctx, 'college_admin.assigned', `profiles/${uid}`);
  return { uid, email: cleanEmail, created: !account };
}
