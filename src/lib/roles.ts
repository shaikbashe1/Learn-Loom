/**
 * Single source of truth for roles on the client.
 *
 * Mirrors the role helpers in `firestore.rules` — change both together.
 * Client checks only decide what to show; the rules decide what is allowed.
 */
export type Role = 'SUPER_ADMIN' | 'COLLEGE_ADMIN' | 'FACULTY' | 'STUDENT';

// Stored `profiles.role` values, including the legacy ones already in the database.
const STORED_ROLES: Record<string, Role> = {
  super_admin: 'SUPER_ADMIN',
  admin: 'SUPER_ADMIN',
  college_admin: 'COLLEGE_ADMIN',
  org_admin: 'COLLEGE_ADMIN',
  faculty: 'FACULTY',
  instructor: 'FACULTY',
  student: 'STUDENT',
  user: 'STUDENT',
};

/** Unknown or missing values get the least privileged role. */
export function normalizeRole(stored: string | null | undefined): Role {
  const known = !!stored && Object.prototype.hasOwnProperty.call(STORED_ROLES, stored);
  return known ? STORED_ROLES[stored] : 'STUDENT';
}

export function isSuperAdmin(stored: string | null | undefined): boolean {
  return normalizeRole(stored) === 'SUPER_ADMIN';
}

export function canManageCollege(stored: string | null | undefined): boolean {
  const role = normalizeRole(stored);
  return role === 'SUPER_ADMIN' || role === 'COLLEGE_ADMIN';
}

/** Faculty get the dashboard only; the rest of /college is for admins. */
export function canOpenCollegePath(stored: string | null | undefined, path: string): boolean {
  return canManageCollege(stored) || (normalizeRole(stored) === 'FACULTY' && path === '/college/dashboard');
}

/** Where a user lands after signing in. */
export function homePathFor(stored: string | null | undefined, orgId?: string | null): string {
  if (isSuperAdmin(stored)) return '/admin';
  const role = normalizeRole(stored);
  if (role === 'COLLEGE_ADMIN') return '/college/dashboard';
  // Older platform instructors have the faculty role but no college.
  return role === 'FACULTY' && orgId ? '/college/dashboard' : '/dashboard';
}
