import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { DIFFICULTIES } from '@/lib/question-import';
import { AppLayout } from '@/components/layouts/AppLayout';
import { ImportQuestions } from '@/components/questions/ImportQuestions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  deleteQuestion, examId, listExams, listQuestions, saveExam, type Exam, type Scope, type StoredQuestion,
} from '@/services/questions';

const PAGE_SIZE = 25;
const SELECT = 'h-9 rounded-md border border-border bg-card px-2 text-sm';

export default function QuestionBankPage() {
  const { user, profile } = useAuth();
  const { pathname } = useLocation();
  const isGlobal = pathname.startsWith('/admin');
  const orgId = isGlobal ? null : profile?.organization_id;
  const allowed = isGlobal ? isSuperAdmin(profile?.role) : !!orgId;
  const scope = useMemo<Scope | null>(
    () => (user && allowed ? { db, orgId: orgId ?? null, uid: user.uid } : null),
    [user, allowed, orgId],
  );

  const [exams, setExams] = useState<Exam[]>([]);
  const [selected, setSelected] = useState('');
  const [newExam, setNewExam] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [questions, setQuestions] = useState<StoredQuestion[]>([]);
  const [cursors, setCursors] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<StoredQuestion | null>(null);
  const exam = exams.find((e) => e.id === selected);

  const loadExams = useCallback(async () => {
    try {
      setExams(await listExams(db));
    } catch (e) {
      console.error(e);
      toast.error('Could not load exams. Reload the page.');
    }
  }, []);
  useEffect(() => { void loadExams(); }, [loadExams]);

  const load = useCallback(async (index: number, after?: string) => {
    if (!scope) return setLoading(false);
    setLoading(true);
    setError('');
    try {
      const result = await listQuestions(scope, { exam: selected, difficulty }, PAGE_SIZE, after);
      setQuestions(result.questions);
      setHasNext(result.hasNext);
      setPage(index);
      const last = result.questions[result.questions.length - 1]?.id;
      if (last) setCursors((c) => [...c.slice(0, index), last]);
    } catch (e) {
      console.error(e);
      setError('Could not load questions.');
    }
    setLoading(false);
  }, [scope, selected, difficulty]);
  useEffect(() => { void load(0); }, [load]);

  async function addExam(event: FormEvent) {
    event.preventDefault();
    const name = newExam.trim();
    const id = examId(name);
    if (!id) return toast.error('Enter an exam name using letters or digits');
    if (exams.some((e) => e.id === id)) return toast.error('That exam already exists');
    try {
      await saveExam(db, { id, name, subjects: [] });
      setNewExam('');
      await loadExams();
      setSelected(id);
    } catch (e) {
      console.error(e);
      toast.error('Could not add the exam. Try again.');
    }
  }

  async function confirmDelete() {
    if (!scope || !target) return;
    try {
      await deleteQuestion(scope, target.id);
      toast.success('Question deleted');
      void load(0);
    } catch (e) {
      console.error(e);
      toast.error('Could not delete the question. Try again.');
    }
    setTarget(null);
  }

  if (!scope) {
    return (
      <AppLayout title="Question Bank">
        <p className="p-8 text-sm">This question bank is for platform admins and college admins.</p>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Question Bank">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header>
          <h1 className="font-display text-2xl font-bold">{isGlobal ? 'Global question bank' : 'College question bank'}</h1>
          <p className="text-xs text-muted-foreground mt-1">
            {isGlobal ? 'Shared by all colleges.' : 'Visible to your college’s staff only.'}
          </p>
        </header>

        <div className="flex flex-wrap items-end gap-4">
          <label className="text-xs font-semibold flex flex-col gap-1">
            Exam or track
            <select className={SELECT} value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">All exams</option>
              {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold flex flex-col gap-1">
            Difficulty
            <select className={SELECT} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="">Any</option>
              {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          {isGlobal && (
            <form onSubmit={addExam} className="flex items-end gap-2">
              <label className="text-xs font-semibold flex flex-col gap-1">
                New exam or track
                <Input value={newExam} onChange={(e) => setNewExam(e.target.value)} maxLength={80} placeholder="e.g. JEE Main" />
              </label>
              <Button type="submit" variant="outline">Add exam</Button>
            </form>
          )}
        </div>

        {exam ? (
          <ImportQuestions key={exam.id} scope={scope} exam={exam} onImported={() => { void loadExams(); void load(0); }} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {exams.length ? 'Choose an exam to import questions.' : isGlobal
              ? 'Add an exam to start importing questions.'
              : 'The platform admin has not added any exams yet.'}
          </p>
        )}

        <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold">Questions</h2>
          {error ? (
            <div role="alert" className="text-sm text-destructive flex items-center gap-3">
              {error} <Button variant="outline" size="sm" onClick={() => load(0)}>Retry</Button>
            </div>
          ) : loading ? (
            <Skeleton className="h-40 w-full" />
          ) : !questions.length ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No questions match these filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {['Question', 'Type', 'Exam', 'Subject', 'Topic', 'Difficulty', 'Actions'].map((h) => <TableHead key={h}>{h}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {questions.map((q) => (
                    <TableRow key={q.id}>
                      <TableCell className="max-w-md break-words">{q.question}</TableCell>
                      <TableCell>{q.type}</TableCell>
                      <TableCell>{exams.find((e) => e.id === q.exam)?.name ?? q.exam}</TableCell>
                      <TableCell>{q.subject}</TableCell>
                      <TableCell>{q.topic}</TableCell>
                      <TableCell>{q.difficulty}</TableCell>
                      <TableCell><Button variant="ghost" size="sm" onClick={() => setTarget(q)}>Delete</Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="flex items-center justify-end gap-3 text-xs">
            <span>Page {page + 1}</span>
            <Button variant="outline" size="sm" disabled={loading || page === 0} onClick={() => load(page - 1, cursors[page - 2])}>Previous</Button>
            <Button variant="outline" size="sm" disabled={loading || !hasNext} onClick={() => load(page + 1, cursors[page])}>Next</Button>
          </div>
        </section>
      </div>

      <AlertDialog open={!!target} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this question?</AlertDialogTitle>
            <AlertDialogDescription>{target?.question.slice(0, 200)} — This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Delete question</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
