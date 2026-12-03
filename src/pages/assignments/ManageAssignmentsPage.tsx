import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listManaged as listQuizzes } from '@/services/assessments';
import { toCsv } from '@/services/analytics';
import {
  createAssignment, getAssignmentResults, listManagedAssignments, setAssignmentStatus,
  type AssignmentSummary, type College, type ResultRow,
} from '@/services/assignments';
import { MIN_TESTS } from '../../../api/_shared/coding';

interface Option { id: string; title: string }
const SELECT = 'h-9 rounded-md border border-border bg-card px-2 text-sm';
const EMPTY = { title: '', description: '', dueAt: '', quizIds: [] as string[], problemIds: [] as string[], orgIds: [] as string[] };

/** Only problems that can be judged: those with enough test cases. */
async function loadProblems(): Promise<Option[]> {
  const tests = await getDocs(query(collection(db, 'coding_problem_tests'), limit(300)));
  const ids = tests.docs.filter((d) => (d.data().tests?.length ?? 0) >= MIN_TESTS).map((d) => d.id);
  const docs = await Promise.all(ids.map((id) => getDoc(doc(db, 'coding_problems', id))));
  return docs.filter((d) => d.exists()).map((d) => ({ id: d.id, title: String(d.data()!.title) }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

function Checklist({ legend, options, value, onChange, empty }: {
  legend: string; options: { id: string; label: string }[]; value: string[]; onChange: (next: string[]) => void; empty: string;
}) {
  return (
    <fieldset className="border border-border rounded-xl p-3">
      <legend className="text-xs font-bold px-1">{legend}</legend>
      {!options.length ? <p className="text-xs text-muted-foreground">{empty}</p> : (
        <div className="max-h-44 overflow-y-auto flex flex-col gap-1">
          {options.map((o) => (
            <label key={o.id} className="text-sm flex items-center gap-2">
              <input
                type="checkbox"
                checked={value.includes(o.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((id) => id !== o.id))}
              />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

export default function ManageAssignmentsPage() {
  const [assignments, setAssignments] = useState<AssignmentSummary[] | null>(null);
  const [colleges, setColleges] = useState<College[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [quizzes, setQuizzes] = useState<Option[]>([]);
  const [problems, setProblems] = useState<Option[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<AssignmentSummary | null>(null);
  const [college, setCollege] = useState('');
  const [rows, setRows] = useState<ResultRow[] | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await listManagedAssignments();
      setAssignments(data.assignments);
      setColleges(data.colleges);
      setCanCreate(data.canCreate);
      if (data.canCreate) {
        const [quizList, problemList] = await Promise.all([listQuizzes(), loadProblems()]);
        setQuizzes(quizList.filter((q) => q.status === 'published').map((q) => ({ id: q.id, title: q.title })));
        setProblems(problemList);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const loadResults = useCallback(async (assignment: AssignmentSummary, collegeFilter: string) => {
    setRows(null);
    try {
      setRows((await getAssignmentResults(assignment.id, collegeFilter)).rows);
    } catch (e) {
      toast.error((e as Error).message);
      setRows([]);
    }
  }, []);

  function open(assignment: AssignmentSummary) {
    setSelected(assignment);
    setCollege('');
    void loadResults(assignment, '');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await createAssignment({ ...form, dueAt: form.dueAt ? new Date(form.dueAt).getTime() : null });
      toast.success('Assignment published');
      setForm(EMPTY);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  }

  async function toggle(assignment: AssignmentSummary) {
    const next = assignment.status === 'published' ? 'closed' : 'published';
    if (next === 'closed' && !window.confirm(`Close "${assignment.title}"? Learners will no longer see it.`)) return;
    try {
      await setAssignmentStatus(assignment.id, next);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function exportCsv() {
    const items = [...selected!.quizzes, ...selected!.problems];
    const csv = toCsv([
      ['Rank', 'Student', 'Email', 'College', ...items.map((i) => i.title), 'Total', 'Out of', 'Percent'],
      ...rows!.map((r) => [r.rank, r.name, r.email, r.college, ...items.map((i) => r.quiz[i.id] ?? r.code[i.id] ?? null), r.total, r.max, r.percent]),
    ]);
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'assignment-results.csv' }).click();
    URL.revokeObjectURL(url);
  }

  const items = selected ? [...selected.quizzes, ...selected.problems] : [];

  return (
    <AppLayout title="Assignments">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header>
          <h1 className="font-display text-2xl font-bold">Assignments</h1>
          <p className="text-xs text-muted-foreground mt-1">Bundle quizzes and programming questions, then follow every learner’s score.</p>
        </header>

        {error && (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        )}

        {canCreate && (
          <form onSubmit={submit} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
            <h2 className="text-sm font-bold">Create an assignment</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold flex flex-col gap-1">
                Title
                <Input required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </label>
              <label className="text-xs font-semibold flex flex-col gap-1">
                Description (optional)
                <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </label>
              <label className="text-xs font-semibold flex flex-col gap-1">
                Due (optional)
                <Input type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
              </label>
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              <Checklist
                legend="Quizzes" value={form.quizIds} onChange={(quizIds) => setForm({ ...form, quizIds })}
                options={quizzes.map((q) => ({ id: q.id, label: q.title }))}
                empty="No published quizzes. Create one under Assessments first."
              />
              <Checklist
                legend="Programming questions" value={form.problemIds} onChange={(problemIds) => setForm({ ...form, problemIds })}
                options={problems.map((p) => ({ id: p.id, label: p.title }))}
                empty={`No problems with ${MIN_TESTS} test cases. Add them under Coding Problems first.`}
              />
              <Checklist
                legend="Colleges (none ticked: every learner)" value={form.orgIds} onChange={(orgIds) => setForm({ ...form, orgIds })}
                options={colleges.map((c) => ({ id: c.id, label: c.name }))}
                empty="No colleges yet. The assignment will go to every learner."
              />
            </div>
            <div><Button type="submit" disabled={busy}>{busy ? 'Publishing…' : 'Publish assignment'}</Button></div>
          </form>
        )}

        <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold">All assignments</h2>
          {!assignments ? <Skeleton className="h-24 w-full" /> : !assignments.length ? (
            <p className="text-sm text-muted-foreground">No assignments yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>{['Title', 'Quizzes', 'Programming', 'Due', 'Status', 'Actions'].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
                </TableHeader>
                <TableBody>
                  {assignments.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.title}</TableCell>
                      <TableCell>{a.quizzes.length}</TableCell>
                      <TableCell>{a.problems.length}</TableCell>
                      <TableCell>{a.dueAt ? new Date(a.dueAt).toLocaleString() : '—'}</TableCell>
                      <TableCell>{a.status}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => open(a)}>View scores</Button>
                        {canCreate && <Button variant="ghost" size="sm" onClick={() => toggle(a)}>{a.status === 'published' ? 'Close' : 'Reopen'}</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        {selected && (
          <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3" aria-live="polite">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-sm font-bold">Scores: {selected.title}</h2>
              <div className="flex flex-wrap items-end gap-3">
                {canCreate && (
                  <label className="text-xs font-semibold flex flex-col gap-1">
                    College
                    <select className={SELECT} value={college} onChange={(e) => { setCollege(e.target.value); void loadResults(selected, e.target.value); }}>
                      <option value="">All colleges</option>
                      {colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value="none">No college</option>
                    </select>
                  </label>
                )}
                <Button variant="outline" size="sm" disabled={!rows?.length} onClick={exportCsv}>Export CSV</Button>
              </div>
            </div>
            {!rows ? <Skeleton className="h-24 w-full" /> : !rows.length ? (
              <p className="text-sm text-muted-foreground">No learner has a score here yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {['Rank', 'Student', 'Email', 'College', ...items.map((i) => i.title), 'Total', 'Percent'].map((h, i) => <TableHead key={`${h}-${i}`}>{h}</TableHead>)}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.userId}>
                        <TableCell>{r.rank}</TableCell>
                        <TableCell>{r.name}</TableCell>
                        <TableCell>{r.email}</TableCell>
                        <TableCell>{r.college}</TableCell>
                        {items.map((i) => <TableCell key={i.id}>{r.quiz[i.id] ?? r.code[i.id] ?? '—'}</TableCell>)}
                        <TableCell className="font-bold">{r.total} / {r.max}</TableCell>
                        <TableCell>{r.percent}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Each quiz and programming question is worth 100. A learner’s best result counts.</p>
          </section>
        )}
      </div>
    </AppLayout>
  );
}
