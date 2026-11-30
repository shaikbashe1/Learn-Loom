// Runs the real server code against the Auth and Firestore emulators.
import { beforeAll, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  assignCollegeAdmin, authorize, createStudents, previewStudents, setMemberSuspended, type Deps,
} from '../../api/_shared/college-service';

// Must match the emulator's project, or its auth REST endpoints reject the codes.
const PROJECT = 'demo-quovexi';
let deps: Deps;
const row = (n: string, roll = `R${n}`) =>
  ({ name: `S ${n}`, email: `s${n}@x.test`, rollNumber: roll, branch: 'IT', year: 3, section: 'A' });

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Run with npm run test:rules');
  }
  const app = initializeApp({ projectId: PROJECT }, 'service-test');
  deps = { auth: getAuth(app), db: getFirestore(app) };
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  const { db } = deps;
  await db.doc('organizations/A').set({ name: 'College A', status: 'approved' });
  await db.doc('organizations/B').set({ name: 'College B', status: 'approved' });
  await db.doc('organizations/P').set({ name: 'Pending', status: 'pending' });
  await db.doc('profiles/root').set({ role: 'super_admin' });
  await db.doc('profiles/adminA').set({ role: 'college_admin', organization_id: 'A' });
  await db.doc('profiles/adminB').set({ role: 'college_admin', organization_id: 'B' });
  await db.doc('profiles/pupil').set({ role: 'student', organization_id: 'A' });
});

describe('authorization', () => {
  it('allows only the own-college admin or a super admin', async () => {
    await expect(authorize(deps, 'adminA', 'A')).resolves.toMatchObject({ orgId: 'A' });
    await expect(authorize(deps, 'root', 'B')).resolves.toMatchObject({ isSuperAdmin: true });
    for (const [actor, org] of [['adminA', 'B'], ['pupil', 'A'], ['nobody', 'A'], ['root', 'P']]) {
      await expect(authorize(deps, actor, org)).rejects.toMatchObject({ status: 403 });
    }
    await expect(authorize(deps, 'root', 'A/x')).rejects.toMatchObject({ status: 400 });
  });
});

describe('students', () => {
  it('creates accounts without passwords, scoped and audited', async () => {
    const ctx = await authorize(deps, 'adminA', 'A');
    const [result] = await createStudents(deps, ctx, [{ ...row('1'), role: 'super_admin', organization_id: 'B' }]);
    expect(result.status).toBe('created');
    const profile = (await deps.db.doc(`profiles/${result.uid}`).get()).data();
    expect(profile).toMatchObject({ role: 'student', organization_id: 'A', roll_number: 'R1', onboarding_completed: true });
    expect((await deps.auth.getUser(result.uid!)).passwordHash).toBeUndefined();
    expect((await deps.db.collection('organizations/A/audit_logs').get()).size).toBe(1);
  });

  it('skips duplicate emails and roll numbers, and preview writes nothing', async () => {
    const ctx = await authorize(deps, 'adminA', 'A');
    const preview = await previewStudents(deps, ctx, [row('1', 'NEW'), row('2', 'r1'), row('3'), { name: 'x' }]);
    expect(preview.map((r) => r.status)).toEqual(['skipped', 'skipped', 'ready', 'failed']);
    await expect(deps.auth.getUserByEmail('s3@x.test')).rejects.toBeTruthy();
    const created = await createStudents(deps, ctx, [row('1', 'NEW'), row('2', 'r1')]);
    expect(created.map((r) => r.status)).toEqual(['skipped', 'skipped']);
  });

  it('keeps a roll number unique under concurrent requests', async () => {
    const ctx = await authorize(deps, 'adminA', 'A');
    const results = await Promise.all([
      createStudents(deps, ctx, [row('10', 'SAME')]), createStudents(deps, ctx, [row('11', 'SAME')]),
    ]);
    expect(results.flat().map((r) => r.status).sort()).toEqual(['created', 'skipped']);
  });

  it('lets a roll number repeat in another college', async () => {
    const ctx = await authorize(deps, 'adminB', 'B');
    expect((await createStudents(deps, ctx, [row('20', 'R1')]))[0].status).toBe('created');
  });

  it('rejects oversized batches', async () => {
    const ctx = await authorize(deps, 'adminA', 'A');
    await expect(createStudents(deps, ctx, Array(26).fill(row('9')))).rejects.toMatchObject({ status: 400 });
  });

  it('suspends only members of the same college', async () => {
    const uid = (await deps.auth.getUserByEmail('s1@x.test')).uid;
    const ctxB = await authorize(deps, 'adminB', 'B');
    await expect(setMemberSuspended(deps, ctxB, uid, true)).rejects.toMatchObject({ status: 404 });
    const ctxA = await authorize(deps, 'adminA', 'A');
    await expect(setMemberSuspended(deps, ctxA, 'adminA', true)).rejects.toMatchObject({ status: 403 });
    await setMemberSuspended(deps, ctxA, uid, true);
    expect((await deps.auth.getUser(uid)).disabled).toBe(true);
    await setMemberSuspended(deps, ctxA, uid, false);
    expect((await deps.auth.getUser(uid)).disabled).toBe(false);
  });

  it('lets an invited student set a password and sign in as verified', async () => {
    const link = await deps.auth.generatePasswordResetLink('s1@x.test');
    const oobCode = new URL(link).searchParams.get('oobCode');
    const res = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=test`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oobCode, newPassword: 'Emulator-only-1' }),
    });
    expect(res.ok, await res.clone().text()).toBe(true);
    const signIn = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 's1@x.test', password: 'Emulator-only-1', returnSecureToken: true }),
    });
    const { idToken } = await signIn.json() as { idToken: string };
    expect((await deps.auth.verifyIdToken(idToken)).email_verified).toBe(true);
  });
});

describe('college admins', () => {
  it('never promote an unverified existing account', async () => {
    await deps.auth.createUser({ email: 'squat@x.test', password: 'Emulator-only-1' });
    await expect(assignCollegeAdmin(deps, await authorize(deps, 'root', 'A'), 'N', 'squat@x.test'))
      .rejects.toMatchObject({ status: 409 });
  });

  it('are appointed by super admins only, never across colleges', async () => {
    await expect(assignCollegeAdmin(deps, await authorize(deps, 'adminA', 'A'), 'N', 'n@x.test'))
      .rejects.toMatchObject({ status: 403 });
    const ctxA = await authorize(deps, 'root', 'A');
    const created = await assignCollegeAdmin(deps, ctxA, 'New Admin', 'n@x.test');
    expect(created.created).toBe(true);
    await expect(assignCollegeAdmin(deps, await authorize(deps, 'root', 'B'), 'N', 'n@x.test'))
      .rejects.toMatchObject({ status: 409 });
  });
});
