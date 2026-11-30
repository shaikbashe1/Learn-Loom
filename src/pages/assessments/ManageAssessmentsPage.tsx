import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { DIFFICULTIES } from '@/lib/question-import';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listExams, type Exam } from '@/services/questions';
import {
  createAssessment, listManaged, listResults, setAssessmentStatus, type AssessmentSummary, type ResultRow,
} from '@/services/assessments';

const SELECT = 'h-9 rounded-md border border-border bg-card px-2 text-sm';
const EMPTY = {
  title: '', description: '', exam: '', subject: '', topics: '', difficulty: '', questionCount: '10',
  durationMinutes: '15', marks: '', negativeMarks: '', maxAttempts: '1', startsAt: '', endsAt: '',
  branches: '', years: '', sections: '', orgIds: '', randomize: true, showAnswers: false,
};
type Form = typeof EMPTY;

const split = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const optionalNumber = (s: string) => (s.trim() ? Number(s) : null);
const time = (s: string) => (s ? new Date(s).getTime() : null);

export default function ManageAssessmentsPage() {
  const { profile } = useAuth();
  const { pathname } = useLocation();
  const isGlobal = pathname.startsWith('/admin');
  const allowed = isGlobal ? isSuperAdmin(profile?.role) : !isSuperAdmin(profile?.role) && !!profile?.organization_id;

  const [exams, setExams] = useState<Exam[]>([]);
  const [items, setItems] = useState<AssessmentSummary[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<{ title: string; rows: ResultRow[] } | null>(null);
  const [resultsOrg, setResultsOrg] = useState('');

  const load = useCallback(async () => {
    if (!allowed) return;
    setError('');
    try {
      const [examList, assessments] = await Promise.all([listExams(db), listManaged()]);
      setExams(examList);
      setItems(assessments);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [allowed]);
  useEffect(() => { void load(); }, [load]);

  const exam = exams.find((e) => e.id === form.exam);
  const set = (key: keyof Form, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }));
  const field = (key: keyof Form, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <label className="text-xs font-semibold flex flex-col gap-1">
      {label}
      <Input value={form[key] as string} onChange={(e) => set(key, e.target.value)} {...props} />
    </label>
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await createAssessment({
        title: form.title,
        description: form.description,
        exam: form.exam,
        subject: form.subject,
        topics: split(form.topics),
        difficulty: form.difficulty,
        questionCount: Number(form.questionCount),
        durationMinutes: Number(form.durationMinutes),
        marks: optionalNumber(form.marks),
        negativeMarks: optionalNumber(form.negativeMarks),
        maxAttempts: Number(form.maxAttempts),
        randomize: form.randomize,
        showAnswers: form.showAnswers,
        startsAt: time(form.startsAt),
        endsAt: time(form.endsAt),
        orgIds: split(form.orgIds),
        audience: { branches: split(form.branches), years: split(form.years).map(Number), sections: split(form.sections) },
      });
      toast.success('Assessment published');
      setForm(EMPTY);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setSaving(false);
  }

  async function toggle(a: AssessmentSummary) {
    const next = a.status === 'published' ? 'closed' : 'published';
    if (next === 'closed' && !window.confirm(`Close "${a.title}"? Students cannot start new attempts.`)) return;
    try {
      await setAssessmentStatus(a.id, next);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function showResults(a: AssessmentSummary) {
    try {
      setResults({ title: a.title, rows: await listResults(a.id, resultsOrg.trim() || null) });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (!allowed) {
    return (
      <AppLayout title="Manage Assessments">
        <p className="p-8 text-sm">This page is for platform admins (under /admin) and college admins (under /college).</p>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Manage Assessments">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <h1 className="font-display text-2xl font-bold">{isGlobal ? 'Platform assessments' : 'College assessments'}</h1>
        {error && (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        )}

        <form onSubmit={submit} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-bold">Create an assessment</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {field('title', 'Title', { required: true, maxLength: 200 })}
            {field('description', 'Description (optional)')}
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="text-xs font-semibold flex flex-col gap-1">
              Exam
              <select className={SELECT} required value={form.exam} onChange={(e) => setForm({ ...form, exam: e.target.value, subject: '' })}>
                <option value="">Choose…</option>
                {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold flex flex-col gap-1">
              Subject
              <select className={SELECT} value={form.subject} onChange={(e) => set('subject', e.target.value)}>
                <option value="">All subjects</option>
                {exam?.subjects.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </label>
            {field('topics', 'Topics (comma separated, optional)')}
            <label className="text-xs font-semibold flex flex-col gap-1">
              Difficulty
              <select className={SELECT} value={form.difficulty} onChange={(e) => set('difficulty', e.target.value)}>
                <option value="">Any</option>
                {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            {field('questionCount', 'Questions', { type: 'number', min: 1, max: 200, required: true })}
            {field('durationMinutes', 'Minutes', { type: 'number', min: 1, max: 600, required: true })}
            {field('maxAttempts', 'Attempt limit', { type: 'number', min: 1, max: 20, required: true })}
            {field('marks', 'Marks each (blank: per question)', { type: 'number', min: 0, step: 'any' })}
            {field('negativeMarks', 'Negative marks (blank: per question)', { type: 'number', min: 0, step: 'any' })}
            {field('startsAt', 'Opens (optional)', { type: 'datetime-local' })}
            {field('endsAt', 'Closes (optional)', { type: 'datetime-local' })}
          </div>
          <fieldset className="grid gap-3 sm:grid-cols-4">
            <legend className="text-xs text-muted-foreground mb-2">Who gets it (comma separated; blank means everyone{isGlobal ? '' : ' in your college'})</legend>
            {field('branches', 'Branches')}
            {field('years', 'Years')}
            {field('sections', 'Sections')}
            {isGlobal && field('orgIds', 'College ids')}
          </fieldset>
          <label className="text-xs flex items-center gap-2">
            <input type="checkbox" checked={form.randomize} onChange={(e) => set('randomize', e.target.checked)} />
            Randomize: each attempt draws and orders questions from all matches
          </label>
          <label className="text-xs flex items-center gap-2">
            <input type="checkbox" checked={form.showAnswers} onChange={(e) => set('showAnswers', e.target.checked)} />
            Show answers and explanations after submitting
          </label>
          <div><Button type="submit" disabled={saving}>{saving ? 'Publishing…' : 'Publish assessment'}</Button></div>
        </form>

        <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold">Published and closed</h2>
          {isGlobal && (
            <label className="text-xs font-semibold flex flex-col gap-1 max-w-xs">
              Results for college id (blank: learners without a college)
              <Input value={resultsOrg} onChange={(e) => setResultsOrg(e.target.value)} />
            </label>
          )}
          {!items.length ? <p className="text-sm text-muted-foreground">No assessments yet.</p> : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>{['Title', 'Questions', 'Minutes', 'Status', 'Actions'].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{a.title}</TableCell>
                      <TableCell>{a.questionCount}</TableCell>
                      <TableCell>{a.durationMinutes}</TableCell>
                      <TableCell>{a.status}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => showResults(a)}>View results</Button>
                        <Button variant="ghost" size="sm" onClick={() => toggle(a)}>{a.status === 'published' ? 'Close' : 'Reopen'}</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        {results && (
          <section className="bg-card border border-border rounded-2xl p-5">
            <h2 className="text-sm font-bold mb-3">Results: {results.title}</h2>
            {!results.rows.length ? <p className="text-sm text-muted-foreground">No attempts yet.</p> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>{['Student', 'Email', 'Attempt', 'Score', 'Percentage'].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
                  </TableHeader>
                  <TableBody>
                    {results.rows.map((r) => (
                      <TableRow key={r.attemptId}>
                        <TableCell>{r.name}</TableCell>
                        <TableCell>{r.email}</TableCell>
                        <TableCell>{r.number}</TableCell>
                        <TableCell>{r.status === 'submitted' ? `${r.score} / ${r.maxScore}` : 'In progress'}</TableCell>
                        <TableCell>{r.percentage === null ? '—' : `${r.percentage}%`}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        )}
      </div>
    </AppLayout>
  );
}
