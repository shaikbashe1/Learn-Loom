import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const profile = (id: string, role: string, org?: string) => ({
  id, role, email: `${id}@example.test`, ...(org ? { organization_id: org } : {}),
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-quovexi',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const seed: Record<string, object> = {
      'profiles/root': profile('root', 'super_admin'),
      'profiles/legacyAdmin': profile('legacyAdmin', 'admin'),
      'profiles/adminA': profile('adminA', 'college_admin', 'A'),
      'profiles/facultyA': profile('facultyA', 'faculty', 'A'),
      'profiles/studentA': profile('studentA', 'student', 'A'),
      'profiles/adminB': profile('adminB', 'college_admin', 'B'),
      'profiles/studentB': profile('studentB', 'student', 'B'),
      'profiles/pub1': profile('pub1', 'student'),
      'profiles/pub2': profile('pub2', 'student'),
      'profiles/banned': { ...profile('banned', 'student'), is_suspended: true },
      'organizations/A': { name: 'College A', status: 'approved' },
      'organizations/B': { name: 'College B', status: 'approved' },
      'organizations/B/classes/c1': { organizationId: 'B' },
      'quiz_attempts/pub1_q1': { user_id: 'pub1', score: 1 },
      'assignment_submissions/pub1_a1': { user_id: 'pub1', assignment_id: 'a1', status: 'submitted' },
      'notifications/n1': { user_id: 'pub1', read: false },
      'user_roadmaps/r1': { user_id: 'pub1' },
      'roadmap_stages/s1': { roadmap_id: 'r1', status: 'locked' },
      'roadmap_items/i1': { stage_id: 's1', status: 'pending' },
      'courses/c1': { title: 'Course' },
    };
    for (const [path, data] of Object.entries(seed)) await setDoc(doc(db, path), data);
  });
});

describe('privilege escalation', () => {
  it('blocks users from changing their own role, college or credits', async () => {
    const ref = doc(as('pub1'), 'profiles/pub1');
    await assertFails(updateDoc(ref, { role: 'super_admin' }));
    await assertFails(updateDoc(ref, { organization_id: 'A' }));
    await assertFails(updateDoc(ref, { credits: 9999 }));
    await assertSucceeds(updateDoc(ref, { full_name: 'New Name' }));
  });
  it('only allows self sign-up as a college-less student', async () => {
    const ref = doc(as('newbie'), 'profiles/newbie');
    await assertFails(setDoc(ref, profile('newbie', 'admin')));
    await assertFails(setDoc(ref, profile('newbie', 'student', 'A')));
    await assertSucceeds(setDoc(ref, profile('newbie', 'student')));
  });
  it('keeps suspended users from writing', async () => {
    await assertFails(updateDoc(doc(as('banned'), 'profiles/banned'), { full_name: 'x' }));
    await assertFails(addDoc(collection(as('banned'), 'activity_logs'), { user_id: 'banned' }));
  });
});

describe('profile privacy and tenant isolation', () => {
  it('hides private profiles from anonymous and unrelated users', async () => {
    await assertFails(getDoc(doc(anon(), 'profiles/pub1')));
    await assertFails(getDoc(doc(as('pub2'), 'profiles/pub1')));
    await assertFails(getDocs(collection(as('pub2'), 'profiles')));
    await assertSucceeds(getDoc(doc(as('pub1'), 'profiles/pub1')));
  });
  it('gives faculty no direct access to student profiles', async () => {
    await assertFails(getDoc(doc(as('facultyA'), 'profiles/studentA')));
    await assertFails(getDocs(query(collection(as('facultyA'), 'profiles'), where('organization_id', '==', 'A'))));
    await assertFails(updateDoc(doc(as('facultyA'), 'profiles/facultyA'), { assigned_classes: [{ branch: 'IT' }] }));
  });
  it('lets college admins read their own college only', async () => {
    for (const staff of ['adminA']) {
      await assertSucceeds(getDoc(doc(as(staff), 'profiles/studentA')));
      await assertSucceeds(getDocs(query(collection(as(staff), 'profiles'), where('organization_id', '==', 'A'))));
      await assertFails(getDoc(doc(as(staff), 'profiles/studentB')));
      await assertFails(getDocs(query(collection(as(staff), 'profiles'), where('organization_id', '==', 'B'))));
      await assertFails(getDocs(collection(as(staff), 'profiles')));
    }
    await assertFails(getDoc(doc(as('studentA'), 'profiles/studentB')));
  });
  it('isolates organization documents and subcollections', async () => {
    await assertSucceeds(getDoc(doc(as('studentA'), 'organizations/A')));
    await assertFails(getDoc(doc(as('adminA'), 'organizations/B')));
    await assertFails(getDoc(doc(as('adminA'), 'organizations/B/classes/c1')));
    await assertFails(setDoc(doc(as('adminA'), 'organizations/B/classes/c2'), { organizationId: 'B' }));
    await assertSucceeds(setDoc(doc(as('adminA'), 'organizations/A/classes/c2'), { organizationId: 'A' }));
    await assertFails(setDoc(doc(as('studentA'), 'organizations/A/classes/c3'), { organizationId: 'A' }));
    await assertFails(updateDoc(doc(as('adminA'), 'organizations/A'), { status: 'pending' }));
  });
  it('does not let college admins edit profiles or roll numbers directly', async () => {
    await assertFails(updateDoc(doc(as('adminA'), 'profiles/studentA'), { role: 'faculty' }));
    await assertFails(updateDoc(doc(as('adminA'), 'profiles/studentA'), { is_suspended: true }));
    await assertFails(setDoc(doc(as('adminA'), 'organizations/A/roll_numbers/X1'), { uid: 'z' }));
  });
  it('locks college-record fields for members but not public learners', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'profiles/studentA'), { branch: 'IT', year: 3 });
    });
    const member = doc(as('studentA'), 'profiles/studentA');
    await assertFails(updateDoc(member, { branch: 'CSE' }));
    await assertFails(updateDoc(member, { year: 4 }));
    await assertSucceeds(updateDoc(member, { branch: 'IT', year: 3, bio: 'hi' }));
    await assertSucceeds(updateDoc(doc(as('pub1'), 'profiles/pub1'), { branch: 'CSE' }));
  });
  it('keeps audit logs append-only and attributable', async () => {
    const entry = { actorId: 'adminA', organizationId: 'A', action: 'x', resource: 'y', timestamp: serverTimestamp() };
    const ref = doc(as('adminA'), 'organizations/A/audit_logs/l1');
    await assertSucceeds(setDoc(ref, entry));
    await assertFails(updateDoc(ref, { action: 'edited' }));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(doc(as('adminA'), 'organizations/A/audit_logs/l2'), { ...entry, actorId: 'other' }));
  });
});

describe('public directory', () => {
  it('accepts a truthful own entry and rejects forged or college entries', async () => {
    await assertSucceeds(setDoc(doc(as('pub1'), 'public_profiles/pub1'), { full_name: 'P', role: 'student' }));
    await assertSucceeds(getDoc(doc(anon(), 'public_profiles/pub1')));
    await assertSucceeds(getDocs(collection(as('pub2'), 'public_profiles')));
    await assertFails(setDoc(doc(as('pub2'), 'public_profiles/pub2'), { role: 'admin' }));
    await assertFails(setDoc(doc(as('pub2'), 'public_profiles/pub2'), { role: 'student', credits: 500 }));
    await assertFails(setDoc(doc(as('pub2'), 'public_profiles/pub2'), { role: 'student', email: 'a@b.test' }));
    await assertFails(setDoc(doc(as('studentA'), 'public_profiles/studentA'), { role: 'student' }));
  });
});

describe('learner records', () => {
  it('keeps attempts private to their owner', async () => {
    await assertSucceeds(getDoc(doc(as('pub1'), 'quiz_attempts/pub1_q1')));
    await assertFails(getDoc(doc(as('pub2'), 'quiz_attempts/pub1_q1')));
    await assertFails(updateDoc(doc(as('pub2'), 'quiz_attempts/pub1_q1'), { score: 100 }));
    await assertSucceeds(getDocs(query(collection(as('pub1'), 'quiz_attempts'), where('user_id', '==', 'pub1'))));
    await assertSucceeds(getDoc(doc(as('pub1'), 'quiz_attempts/pub1_new')));
    await assertSucceeds(setDoc(doc(as('pub1'), 'quiz_attempts/pub1_q2'), { user_id: 'pub1', score: 2 }, { merge: true }));
    await assertFails(addDoc(collection(as('pub2'), 'quiz_attempts'), { user_id: 'pub1' }));
  });
  it('stops students grading their own assignments', async () => {
    const ref = doc(as('pub1'), 'assignment_submissions/pub1_a1');
    await assertFails(updateDoc(ref, { score: 100 }));
    await assertFails(updateDoc(ref, { status: 'graded' }));
    await assertSucceeds(updateDoc(ref, { answer_text: 'v2', status: 'submitted' }));
    await assertSucceeds(updateDoc(doc(as('legacyAdmin'), 'assignment_submissions/pub1_a1'), { status: 'graded', score: 80 }));
  });
  it('protects notifications and roadmaps', async () => {
    await assertSucceeds(updateDoc(doc(as('pub1'), 'notifications/n1'), { read: true }));
    await assertFails(getDoc(doc(as('pub2'), 'notifications/n1')));
    await assertSucceeds(getDocs(query(collection(as('pub1'), 'roadmap_stages'), where('roadmap_id', '==', 'r1'))));
    await assertSucceeds(getDocs(query(collection(as('pub1'), 'roadmap_items'), where('stage_id', '==', 's1'))));
    await assertSucceeds(updateDoc(doc(as('pub1'), 'roadmap_items/i1'), { status: 'completed' }));
    await assertFails(getDoc(doc(as('pub2'), 'roadmap_items/i1')));
  });
});

describe('catalogue', () => {
  it('is readable but only super admins write it', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'courses/c1')));
    await assertFails(updateDoc(doc(as('adminA'), 'courses/c1'), { title: 'x' }));
    await assertSucceeds(updateDoc(doc(as('root'), 'courses/c1'), { title: 'x' }));
  });
  it('denies collections that have no rule', async () => {
    await assertFails(getDoc(doc(as('pub1'), 'anything_else/x')));
  });
});
