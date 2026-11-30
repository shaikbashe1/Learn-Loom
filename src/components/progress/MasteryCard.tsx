import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getProgress, type Progress } from '@/services/assessments';

/** Dashboard summary. Renders nothing if the service is unavailable, so the dashboard still works. */
export function MasteryCard() {
  const [progress, setProgress] = useState<Progress | null>(null);

  useEffect(() => {
    getProgress().then(setProgress).catch((e) => console.warn('Progress unavailable:', e.message));
  }, []);

  if (!progress) return null;

  const list = (title: string, topics: Progress['topics'], empty: string) => (
    <div>
      <h4 className="text-xs font-bold mb-1">{title}</h4>
      {topics.length ? (
        <ul className="text-xs text-muted-foreground space-y-1">
          {topics.slice(0, 3).map((t) => (
            <li key={`${t.subject}/${t.topic}`} className="flex justify-between gap-3">
              <span>{t.subject} · {t.topic}</span>
              <span className="font-bold">{t.mastery}%</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted-foreground">{empty}</p>}
    </div>
  );

  return (
    <section className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-bold">Topic mastery</h3>
        <Link to={progress.assessments ? '/progress' : '/assessments'} className="text-primary text-xs font-semibold hover:underline">
          {progress.assessments ? 'View progress' : 'Take an assessment'}
        </Link>
      </div>
      {!progress.assessments ? (
        <p className="text-xs text-muted-foreground">Your weak and strong topics appear after you take assessments.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {list('Weak topics', progress.weak, 'None so far.')}
          {list('Strong topics', progress.strong, 'None yet.')}
        </div>
      )}
    </section>
  );
}
