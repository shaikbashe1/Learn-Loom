import { describe, expect, it } from 'vitest';
import { canOpenCollegePath, homePathFor, normalizeRole } from '@/lib/roles';
import { toPublicProfile } from '@/lib/publicProfile';

describe('roles', () => {
  it('maps current and legacy stored values', () => {
    expect(normalizeRole('admin')).toBe('SUPER_ADMIN');
    expect(normalizeRole('org_admin')).toBe('COLLEGE_ADMIN');
    expect(normalizeRole('instructor')).toBe('FACULTY');
    expect(normalizeRole('user')).toBe('STUDENT');
  });
  it('gives unknown values the least privilege', () => {
    for (const value of [undefined, null, '', 'root', 'toString']) {
      expect(normalizeRole(value)).toBe('STUDENT');
    }
  });
  it('sends each role to its home', () => {
    expect(homePathFor('super_admin')).toBe('/admin');
    expect(homePathFor('college_admin')).toBe('/college/dashboard');
    expect(homePathFor('faculty', 'A')).toBe('/college/dashboard');
    expect(homePathFor('instructor')).toBe('/dashboard');
  });
  it('limits faculty to the college dashboard', () => {
    expect(canOpenCollegePath('faculty', '/college/dashboard')).toBe(true);
    expect(canOpenCollegePath('faculty', '/college/students')).toBe(false);
    expect(canOpenCollegePath('student', '/college/dashboard')).toBe(false);
    expect(canOpenCollegePath('college_admin', '/college/faculty')).toBe(true);
  });
});

describe('toPublicProfile', () => {
  it('drops private fields', () => {
    expect(toPublicProfile({ full_name: 'A', email: 'a@b.test', mobile_number: '1', organization_id: 'X' }))
      .toEqual({ full_name: 'A' });
  });
});
