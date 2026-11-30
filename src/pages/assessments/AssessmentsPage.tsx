import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { listAssessments, startAttempt, type StudentAssessment } from '@/services/assessments';

export default function AssessmentsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<StudentAssessment[] | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setItems(await listAssessments());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function start(a: StudentAssessment) {
    setStarting(a.id);
    try {
      const attempt = await startAttempt(a.id, a.organizationId);
      navigate(`/assessments/attempt/${attempt.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setStarting('');
    }
  }

  return (
    <AppLayout title="Assessments">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-4 w-full">
        <h1 className="font-display text-2xl font-bold">Assessments</h1>
        {error ? (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        ) : !items ? (
          <Skeleton className="h-40 w-full" />
        ) : !items.length ? (
          <p className="text-sm text-muted-foreground">No assessments are assigned to you yet.</p>
        ) : items.map((a) => {
          const running = a.attempts.find((t) => t.status === 'in_progress');
          const notYet = a.startsAt !== null && Date.now() < a.startsAt;
          const ended = a.endsAt !== null && Date.now() >= a.endsAt;
          const used = a.attempts.length >= a.maxAttempts;
          const label = running ? 'Resume' : notYet ? 'Not open yet' : ended ? 'Ended' : used ? 'No attempts left'
            : a.attempts.length ? 'Retake' : 'Start assessment';
          return (
            <article key={a.id} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
              <div>
                <h2 className="text-sm font-bold">{a.title}</h2>
                {a.description && <p className="text-xs text-muted-foreground mt-1">{a.description}</p>}
                <p className="text-xs text-muted-foreground mt-2">
                  {a.questionCount} questions · {a.durationMinutes} minutes · {a.attempts.length}/{a.maxAttempts} attempts used
                  {a.startsAt !== null && ` · opens ${new Date(a.startsAt).toLocaleString()}`}
                  {a.endsAt !== null && ` · closes ${new Date(a.endsAt).toLocaleString()}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  disabled={starting === a.id || (!running && (notYet || ended || used))}
                  onClick={() => start(a)}
                >
                  {starting === a.id ? 'Opening…' : label}
                </Button>
                {a.attempts.filter((t) => t.status === 'submitted').map((t) => (
                  <Link key={t.id} to={`/assessments/attempt/${t.id}`} className="text-xs text-primary underline">
                    Attempt {t.number}: {t.percentage}%
                  </Link>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </AppLayout>
  );
}
