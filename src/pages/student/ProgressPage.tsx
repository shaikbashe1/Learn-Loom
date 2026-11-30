import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/db/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getProgress, type Progress } from '@/services/assessments';
import { MIN_ATTEMPTED, streakDays } from '../../../api/_shared/mastery';

const LEVELS: Record<string, string> = {
  MASTERED: 'Mastered', STRONG: 'Strong', DEVELOPING: 'Developing', WEAK: 'Weak', CRITICAL: 'Critical',
  NOT_ENOUGH_DATA: 'Not enough data',
};

const duration = (ms: number) => {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

/** Course and coding figures come from records the older features keep. */
async function otherActivity(uid: string) {
  const mine = (name: string) => getDocs(query(collection(db, name), where('user_id', '==', uid)));
  const [enrollments, submissions] = await Promise.all([mine('user_course_enrollments'), mine('coding_submissions')]);
  const percents = enrollments.docs.map((d) => Number(d.data().progress_percent) || 0);
  const solved = new Set(submissions.docs.filter((d) => d.data().verdict === 'Accepted' && d.data().judged === true).map((d) => d.data().problem_id));
  return {
    courseProgress: percents.length ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length) : null,
    solved: solved.size,
  };
}

export default function ProgressPage() {
  const { user } = useAuth();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [other, setOther] = useState<Awaited<ReturnType<typeof otherActivity>> | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setError('');
    otherActivity(user.uid).then(setOther).catch(console.error);
    try {
      setProgress(await getProgress());
    } catch (e) {
      setError((e as Error).message);
    }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const stats: [string, string | number][] = progress ? [
    ['Overall mastery', progress.mastery === null ? '—' : `${progress.mastery}%`],
    ['Questions attempted', progress.attempted],
    ['Questions correct', progress.correct],
    ['Accuracy', progress.attempted ? `${progress.accuracy}%` : '—'],
    ['Assessments taken', progress.assessments],
    ['Average recent score', progress.averageScore === null ? '—' : `${progress.averageScore}%`],
    ['Assessment streak (days)', streakDays(progress.activity)],
    ['Time in assessments', duration(progress.timeMs)],
    ['Course progress', other?.courseProgress == null ? '—' : `${other.courseProgress}%`],
    ['Coding problems solved', other ? other.solved : '—'],
  ] : [];

  return (
    <AppLayout title="Progress">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <h1 className="font-display text-2xl font-bold">Your progress</h1>

        {error ? (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        ) : !progress ? <Skeleton className="h-40 w-full" /> : (
          <>
            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {stats.map(([label, value]) => (
                <div key={label} className="bg-card border border-border rounded-xl p-4">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-bold">{value}</dd>
                </div>
              ))}
            </dl>

            {!progress.assessments ? (
              <p className="text-sm text-muted-foreground">
                No assessment data yet. <Link to="/assessments" className="text-primary underline">Take an assessment</Link> to see your topics.
              </p>
            ) : (
              <>
                <section className="bg-card border border-border rounded-2xl p-5">
                  <h2 className="text-sm font-bold">Topic mastery</h2>
                  <p className="text-xs text-muted-foreground mb-3">
                    Weakest first. A topic is rated after {MIN_ATTEMPTED} answered questions. Mastery weighs harder questions more and your latest answers heavily.
                  </p>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {['Subject', 'Topic', 'Mastery', 'Level', 'Accuracy', 'Recent', 'Easy', 'Medium', 'Hard', 'Assessments', 'Last practised']
                            .map((h) => <TableHead key={h}>{h}</TableHead>)}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {progress.topics.map((t) => (
                          <TableRow key={`${t.subject}/${t.topic}`}>
                            <TableCell>{t.subject}</TableCell>
                            <TableCell>{t.topic}</TableCell>
                            <TableCell className="font-bold">{t.level === 'NOT_ENOUGH_DATA' ? '—' : `${t.mastery}%`}</TableCell>
                            <TableCell>{LEVELS[t.level]}</TableCell>
                            <TableCell>{t.correct}/{t.attempted} ({t.accuracy}%)</TableCell>
                            <TableCell>{t.recentAccuracy}%</TableCell>
                            {['EASY', 'MEDIUM', 'HARD'].map((d) => (
                              <TableCell key={d}>{t.difficulties[d] ? `${t.difficulties[d].correct}/${t.difficulties[d].attempted}` : '—'}</TableCell>
                            ))}
                            <TableCell>{t.assessments}</TableCell>
                            <TableCell>{new Date(t.lastPracticed).toLocaleDateString()}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </section>

                <section className="bg-card border border-border rounded-2xl p-5">
                  <h2 className="text-sm font-bold mb-3">Recent assessments</h2>
                  <ul className="flex flex-col gap-2">
                    {progress.history.map((h) => (
                      <li key={h.attemptId} className="flex flex-wrap justify-between gap-2 text-sm">
                        <Link to={`/assessments/attempt/${h.attemptId}`} className="text-primary underline">{h.title}</Link>
                        <span className="text-muted-foreground">{h.percentage}% · {new Date(h.submittedAt).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
