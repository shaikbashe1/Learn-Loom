import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { startAttempt } from '@/services/assessments';
import { getLeaderboard, listMyAssignments, type Leaderboard, type MyAssignment } from '@/services/assignments';

const score = (value: number | null) => (value === null ? 'Not attempted' : `${value} / 100`);

export default function AssignedWorkPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<MyAssignment[] | null>(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState('');
  const [board, setBoard] = useState<(Leaderboard & { id: string }) | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setItems(await listMyAssignments());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function openQuiz(quizId: string) {
    setOpening(quizId);
    try {
      const attempt = await startAttempt(quizId, null);
      navigate(`/assessments/attempt/${attempt.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setOpening('');
    }
  }

  async function showBoard(id: string) {
    if (board?.id === id) return setBoard(null);
    try {
      setBoard({ ...(await getLeaderboard(id)), id });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <AppLayout title="Assigned Work">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-4 w-full">
        <h1 className="font-display text-2xl font-bold">Assigned work</h1>
        {error ? (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        ) : !items ? <Skeleton className="h-40 w-full" /> : !items.length ? (
          <p className="text-sm text-muted-foreground">Nothing has been assigned to you yet.</p>
        ) : items.map((a) => (
          <article key={a.id} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold">{a.title}</h2>
                {a.description && <p className="text-xs text-muted-foreground mt-1">{a.description}</p>}
                {a.dueAt && <p className="text-xs text-muted-foreground mt-1">Due {new Date(a.dueAt).toLocaleString()}</p>}
              </div>
              <p className="text-sm font-bold">Score: {a.total} / {a.max}</p>
            </div>

            <ul className="flex flex-col gap-2">
              {a.quizzes.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 border border-border rounded-xl p-3 text-sm">
                  <span>Quiz: {q.title} · <span className="text-muted-foreground">{score(q.score)}</span></span>
                  <Button size="sm" variant="outline" disabled={opening === q.id} onClick={() => openQuiz(q.id)}>
                    {opening === q.id ? 'Opening…' : q.score === null ? 'Attempt quiz' : 'Retake quiz'}
                  </Button>
                </li>
              ))}
              {a.problems.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border border-border rounded-xl p-3 text-sm">
                  <span>Programming: {p.title} · <span className="text-muted-foreground">{score(p.score)}</span></span>
                  <Button size="sm" variant="outline" asChild><Link to={`/coding/problems/${p.id}`}>Solve problem</Link></Button>
                </li>
              ))}
            </ul>

            <div><Button variant="ghost" size="sm" onClick={() => showBoard(a.id)}>{board?.id === a.id ? 'Hide leaderboard' : 'View leaderboard'}</Button></div>

            {board?.id === a.id && (
              <div className="flex flex-col gap-2" aria-live="polite">
                <p className="text-xs text-muted-foreground">
                  {board.me ? `Your rank: ${board.me.rank} of ${board.participants}.` : 'Attempt something to appear on the leaderboard.'}
                  {' '}Ranked among learners in your college.
                </p>
                {board.top.length > 0 && (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>{['Rank', 'Learner', 'Score', 'Percent'].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
                      </TableHeader>
                      <TableBody>
                        {board.top.map((r, i) => (
                          <TableRow key={`${r.rank}-${r.name}-${i}`} className={r.isMe ? 'font-bold bg-primary/5' : ''}>
                            <TableCell>{r.rank}</TableCell>
                            <TableCell>{r.name}{r.isMe ? ' (you)' : ''}</TableCell>
                            <TableCell>{r.total} / {board.max}</TableCell>
                            <TableCell>{r.percent}%</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </AppLayout>
  );
}
