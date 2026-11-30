import { auth } from '@/db/firebase';
import type { Filters, Overview, StudentRow } from '../../api/_shared/analytics-service';
import type { Progress } from '../../api/_shared/mastery';

export type { Filters, Overview, StudentRow };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/analytics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? 'The analytics service is not available on this server.');
  return data as T;
}

export const getOverview = (organizationId: string, filters: Filters) =>
  call<Overview>({ action: 'overview', organizationId, filters });

export const getStudentDetail = (organizationId: string, userId: string) =>
  call<{ student: { name: string; rollNumber: string }; progress: Progress }>({ action: 'student', organizationId, userId });

/** Quotes every cell and defuses values a spreadsheet would run as a formula. */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const text = v === null ? '' : String(v);
    const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
