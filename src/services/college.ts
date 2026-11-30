import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '@/db/firebase';
import { BATCH_SIZE, type MemberInput } from '../../api/_shared/student-import';
import type { RowResult } from '../../api/_shared/college-service';

export type { RowResult };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/college-members', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error ?? 'The member service is not available on this server.');
  }
  return data as T;
}

/**
 * Runs preview or create in batches. On a failed batch, `onProgress` has already
 * reported everything that finished, so nothing done is lost from view.
 */
export async function processStudents(
  action: 'preview' | 'create',
  organizationId: string,
  rows: MemberInput[],
  onProgress?: (done: RowResult[]) => void,
): Promise<RowResult[]> {
  const all: RowResult[] = [];
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const { results } = await call<{ results: RowResult[] }>({
      action, organizationId, rows: rows.slice(i, i + BATCH_SIZE),
    });
    all.push(...results);
    onProgress?.([...all]);
  }
  return all;
}

export const setMemberSuspended = (organizationId: string, userId: string, suspended: boolean) =>
  call<{ ok: true }>({ action: 'set-status', organizationId, userId, suspended });

export const assignCollegeAdmin = (organizationId: string, name: string, email: string) =>
  call<{ uid: string; email: string; created: boolean }>({ action: 'assign-admin', organizationId, name, email });

export const createFaculty = (organizationId: string, name: string, email: string) =>
  call<{ uid: string; email: string }>({ action: 'create-faculty', organizationId, name, email });

export const setFacultyClasses = (
  organizationId: string, userId: string, classes: { branch: string; year: number | null; section: string }[],
) => call<{ ok: true }>({ action: 'set-classes', organizationId, userId, classes });

/** The invitation is Firebase's password-setup email. */
export const sendInvite = (email: string) => sendPasswordResetEmail(auth, email);

export async function sendInvites(emails: string[]): Promise<string[]> {
  const failed: string[] = [];
  for (const email of emails) {
    try { await sendInvite(email); } catch { failed.push(email); }
  }
  return failed;
}
