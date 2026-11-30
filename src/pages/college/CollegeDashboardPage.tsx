import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getOverview, getStudentDetail, toCsv, type Filters, type Overview } from '@/services/analytics';

const SELECT = 'h-9 rounded-md border border-border bg-card px-2 text-sm';
const PAGE_SIZE = 25;
const LEVEL_NAMES = { branch: 'Branch', year: 'Year', section: 'Section' } as const;
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

function Grid({ head, rows, empty }: { head: string[]; rows: { key: string; cells: React.ReactNode[] }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>{head.map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>{r.cells.map((c, i) => <TableCell key={head[i]}>{c}</TableCell>)}</TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function CollegeDashboardPage() {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  const orgId = isSuperAdmin(profile?.role) ? params.get('org') : profile?.organization_id;

  const [filters, setFilters] = useState<Filters>({ branch: '', year: null, section: '', subject: '', topic: '' });
  const [dates, setDates] = useState({ from: '', to: '' });
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof getStudentDetail>> | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!orgId) return setLoading(false);
    // Only the newest request may update the screen.
    const id = ++request.current;
    setLoading(true);
    setError('');
    try {
      const result = await getOverview(orgId, {
        ...filters,
        from: dates.from ? new Date(`${dates.from}T00:00:00`).getTime() : null,
        to: dates.to ? new Date(`${dates.to}T23:59:59.999`).getTime() : null,
      });
      if (id !== request.current) return;
      setData(result);
      setPage(0);
      setDetail(null);
    } catch (e) {
      if (id !== request.current) return;
      setData(null);
      setError((e as Error).message);
    }
    setLoading(false);
  }, [orgId, filters, dates]);
  useEffect(() => { void load(); }, [load]);

  async function open(userId: string) {
    try {
      setDetail(await getStudentDetail(orgId!, userId));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function exportCsv() {
    const csv = toCsv([
      ['Roll number', 'Name', 'Email', 'Branch', 'Year', 'Section', 'Questions attempted', 'Accuracy %', 'Average score %', 'Mastery %', 'Coding solved', 'Active'],
      ...data!.students.map((s) => [s.rollNumber, s.name, s.email, s.branch, s.year, s.section, s.attempted, s.accuracy, s.averageScore, s.mastery, s.codingSolved, s.active ? 'yes' : 'no']),
    ]);
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'student-performance.csv' }).click();
    URL.revokeObjectURL(url);
  }

  function drill(value: string | number | null) {
    if (value === null || value === '') return;
    if (data!.level === 'branch') setFilters({ ...filters, branch: String(value) });
    else if (data!.level === 'year') setFilters({ ...filters, year: Number(value) });
    else setFilters({ ...filters, section: String(value) });
  }

  if (!orgId) {
    return (
      <AppLayout title="College Dashboard">
        <div className="p-8 text-sm">
          {isSuperAdmin(profile?.role)
            ? <>Choose a college on the <Link className="text-primary underline" to="/admin/organizations">Colleges page</Link>.</>
            : 'Your account is not linked to a college. Ask the platform admin.'}
        </div>
      </AppLayout>
    );
  }

  const choose = (label: string, value: string, values: (string | number | null)[], apply: (v: string) => void) => (
    <label className="text-xs font-semibold flex flex-col gap-1">
      {label}
      <select className={SELECT} value={value} onChange={(e) => apply(e.target.value)}>
        <option value="">All</option>
        {values.map((v) => <option key={String(v)} value={String(v)}>{v}</option>)}
      </select>
    </label>
  );
  const options = data?.options;
  const subject = options?.subjects.find((s) => s.name === filters.subject);
  const summary = data?.summary;
  const stats: [string, string | number][] = summary ? [
    ['Students', summary.students],
    [dates.from || dates.to ? 'Active in range' : 'Active (30 days)', summary.active],
    ['College assessments', summary.assessments],
    ['Submissions', summary.submissions],
    ['Questions attempted', summary.attempted],
    ['Average score', pct(summary.averageScore)],
    ['Average mastery', pct(summary.mastery)],
    ['Coding problems solved', summary.codingSolved],
  ] : [];

  return (
    <AppLayout title="College Dashboard">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header>
          <h1 className="font-display text-2xl font-bold">{data?.role === 'faculty' ? 'My classes' : 'College dashboard'}</h1>
          <nav aria-label="Drill-down" className="text-xs mt-1 flex flex-wrap items-center gap-2">
            <button type="button" className="text-primary underline" onClick={() => setFilters({ ...filters, branch: '', year: null, section: '' })}>All students</button>
            {filters.branch && <button type="button" className="text-primary underline" onClick={() => setFilters({ ...filters, year: null, section: '' })}>› {filters.branch}</button>}
            {filters.year != null && <button type="button" className="text-primary underline" onClick={() => setFilters({ ...filters, section: '' })}>› Year {filters.year}</button>}
            {filters.section && <span>› Section {filters.section}</span>}
          </nav>
        </header>

        <div className="flex flex-wrap items-end gap-3">
          {choose('Branch', filters.branch ?? '', options?.branches ?? [], (v) => setFilters({ ...filters, branch: v }))}
          {choose('Year', filters.year == null ? '' : String(filters.year), options?.years ?? [], (v) => setFilters({ ...filters, year: v ? Number(v) : null }))}
          {choose('Section', filters.section ?? '', options?.sections ?? [], (v) => setFilters({ ...filters, section: v }))}
          {choose('Subject', filters.subject ?? '', options?.subjects.map((s) => s.name) ?? [], (v) => setFilters({ ...filters, subject: v, topic: '' }))}
          {choose('Topic', filters.topic ?? '', subject?.topics ?? [], (v) => setFilters({ ...filters, topic: v }))}
          <label className="text-xs font-semibold flex flex-col gap-1">
            From
            <Input type="date" value={dates.from} onChange={(e) => setDates({ ...dates, from: e.target.value })} />
          </label>
          <label className="text-xs font-semibold flex flex-col gap-1">
            To
            <Input type="date" value={dates.to} onChange={(e) => setDates({ ...dates, to: e.target.value })} />
          </label>
        </div>

        {error ? (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        ) : !data || loading ? <Skeleton className="h-64 w-full" /> : (
          <>
            {data.truncated && <p role="alert" className="text-xs text-destructive">There is too much data to include all of it. Narrow the date range.</p>}
            {data.role === 'faculty' && !data.summary.students && (
              <p className="text-sm text-muted-foreground">No students match. Your college admin assigns your classes.</p>
            )}

            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {stats.map(([label, value]) => (
                <div key={label} className="bg-card border border-border rounded-xl p-4">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-bold">{value}</dd>
                </div>
              ))}
            </dl>

            {data.level && (
              <section className="bg-card border border-border rounded-2xl p-5">
                <h2 className="text-sm font-bold mb-3">By {LEVEL_NAMES[data.level].toLowerCase()}</h2>
                <Grid
                  head={[LEVEL_NAMES[data.level], 'Students', 'Active', 'Average score', 'Average mastery']}
                  empty="No students yet."
                  rows={data.groups.map((g) => ({
                    key: String(g.value),
                    cells: [
                      <Button key="open" variant="ghost" size="sm" onClick={() => drill(g.value)}>{g.value ?? 'Not set'}</Button>,
                      g.students, g.active, pct(g.averageScore), pct(g.mastery),
                    ],
                  }))}
                />
              </section>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="bg-card border border-border rounded-2xl p-5">
                <h2 className="text-sm font-bold mb-3">Weak topics</h2>
                <Grid
                  head={['Subject', 'Topic', 'Accuracy', 'Weak students']}
                  empty="No topic is below 60% accuracy with enough answers."
                  rows={data.weakTopics.map((t) => ({ key: `${t.subject}/${t.topic}`, cells: [t.subject, t.topic, `${t.accuracy}%`, `${t.weakStudents} of ${t.students}`] }))}
                />
              </section>
              <section className="bg-card border border-border rounded-2xl p-5">
                <h2 className="text-sm font-bold mb-3">Top students</h2>
                <Grid
                  head={['Roll number', 'Name', 'Mastery']}
                  empty="No student has enough answers to be rated."
                  rows={data.top.map((s) => ({ key: s.userId, cells: [s.rollNumber, s.name, pct(s.mastery)] }))}
                />
              </section>
            </div>

            <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold">Students</h2>
                <Button variant="outline" size="sm" onClick={exportCsv} disabled={!data.students.length}>Export CSV</Button>
              </div>
              <Grid
                head={['Roll number', 'Name', 'Branch', 'Year', 'Section', 'Attempted', 'Accuracy', 'Average score', 'Mastery', 'Coding']}
                empty="No students match these filters."
                rows={data.students.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((s) => ({
                  key: s.userId,
                  cells: [
                    s.rollNumber,
                    <button key="name" type="button" className="text-primary underline text-left" onClick={() => open(s.userId)}>{s.name || s.email}</button>,
                    s.branch, s.year ?? '—', s.section, s.attempted, pct(s.accuracy), pct(s.averageScore), pct(s.mastery), s.codingSolved,
                  ],
                }))}
              />
              <div className="flex items-center justify-end gap-3 text-xs">
                <span>Page {page + 1} of {Math.max(1, Math.ceil(data.students.length / PAGE_SIZE))}</span>
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="outline" size="sm" disabled={(page + 1) * PAGE_SIZE >= data.students.length} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </section>

            {detail && (
              <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3" aria-live="polite">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-bold">{detail.student.name} ({detail.student.rollNumber})</h2>
                  <Button variant="ghost" size="sm" onClick={() => setDetail(null)}>Close student</Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  All time: {detail.progress.assessments} assessments · {detail.progress.attempted} questions · mastery {pct(detail.progress.mastery)}
                </p>
                <Grid
                  head={['Subject', 'Topic', 'Mastery', 'Correct']}
                  empty="No assessment data yet."
                  rows={detail.progress.topics.map((t) => ({
                    key: `${t.subject}/${t.topic}`,
                    cells: [t.subject, t.topic, t.level === 'NOT_ENOUGH_DATA' ? 'Not enough data' : `${t.mastery}%`, `${t.correct}/${t.attempted}`],
                  }))}
                />
                <Grid
                  head={['Recent assessment', 'Score', 'Submitted']}
                  empty="No submissions yet."
                  rows={detail.progress.history.map((h) => ({ key: h.attemptId, cells: [h.title, `${h.percentage}%`, new Date(h.submittedAt).toLocaleString()] }))}
                />
              </section>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
