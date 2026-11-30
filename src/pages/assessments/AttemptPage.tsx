import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { AttemptResult } from '@/components/assessments/AttemptResult';
import { getAttempt, saveResponses, submitAttempt, type AttemptView, type Response } from '@/services/assessments';

const SAVE_DELAY_MS = 1500;
const NONE: Response = { answer: [], marked: false, timeMs: 0 };

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function AttemptPage() {
  const { attemptId } = useParams();
  const [attempt, setAttempt] = useState<AttemptView | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [responses, setResponses] = useState<Record<string, Response>>({});
  const [numberText, setNumberText] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Refs let timers read current values without restarting.
  const latest = useRef<Record<string, Response>>({});
  const shownAt = useRef(Date.now());
  const currentId = useRef('');
  const endsAt = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await getAttempt(attemptId!);
      latest.current = data.responses;
      setResponses(data.responses);
      // The server sends time left, so a wrong device clock does not matter.
      endsAt.current = Date.now() + data.remainingMs;
      setRemaining(data.remainingMs);
      setAttempt(data);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [attemptId]);
  useEffect(() => { void load(); }, [load]);

  const question = attempt?.questions[index];
  const running = attempt?.status === 'in_progress';

  useEffect(() => {
    currentId.current = question?.id ?? '';
    shownAt.current = Date.now();
    setNumberText(question ? String(latest.current[question.id]?.answer[0] ?? '') : '');
  }, [question]);

  /** Adds the time spent on the visible question, then applies a change to it. */
  const update = useCallback((change: Partial<Response> = {}) => {
    const id = currentId.current;
    if (!id) return;
    const now = Date.now();
    const old = latest.current[id] ?? NONE;
    latest.current = { ...latest.current, [id]: { ...old, ...change, timeMs: old.timeMs + (now - shownAt.current) } };
    shownAt.current = now;
    setResponses(latest.current);
  }, []);

  const save = useCallback(async () => {
    setSaveState('saving');
    try {
      await saveResponses(attemptId!, latest.current);
      setSaveState('saved');
    } catch (e) {
      console.error(e);
      setSaveState('failed');
    }
  }, [attemptId]);

  function change(next: Partial<Response>) {
    update(next);
    setSaveState('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, SAVE_DELAY_MS);
  }

  const submit = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    clearTimeout(saveTimer.current);
    update();
    try {
      setAttempt(await submitAttempt(attemptId!, latest.current));
    } catch (e) {
      toast.error(`Not submitted: ${(e as Error).message}`);
    }
    inFlight.current = false;
    setSubmitting(false);
    setConfirming(false);
  }, [attemptId, update]);

  useEffect(() => {
    if (!running) return;
    let retryAt = 0;
    const timer = setInterval(() => {
      const left = Math.max(0, endsAt.current - Date.now());
      setRemaining(left);
      if (left === 0 && Date.now() >= retryAt) {
        retryAt = Date.now() + 5000;
        void submit();
      }
    }, 500);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      clearInterval(timer);
      window.removeEventListener('beforeunload', warn);
    };
  }, [running, submit]);

  // Keep unsaved answers when the student navigates away inside the app.
  useEffect(() => () => {
    if (saveTimer.current !== undefined) {
      clearTimeout(saveTimer.current);
      void saveResponses(attemptId!, latest.current).catch(console.error);
    }
  }, [attemptId]);

  if (error) {
    return (
      <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-sm">
        <p>{error}</p>
        <Button variant="outline" onClick={load}>Retry</Button>
        <Link to="/assessments" className="text-primary underline">Back to assessments</Link>
      </div>
    );
  }
  if (!attempt || !question) return <p role="status" className="p-6 text-sm">Loading…</p>;
  if (!running) return <AttemptResult attempt={attempt} />;

  const response = responses[question.id] ?? NONE;
  const answered = attempt.questions.filter((q) => responses[q.id]?.answer.length).length;
  const marked = attempt.questions.filter((q) => responses[q.id]?.marked).length;

  function choose(option: number) {
    if (question!.type !== 'MSQ') return change({ answer: [option] });
    const set = response.answer.includes(option)
      ? response.answer.filter((i) => i !== option)
      : [...response.answer, option];
    change({ answer: set });
  }

  function go(to: number) {
    update();
    setIndex(to);
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 bg-card border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-bold">{attempt.title}</h1>
          <p className="text-xs text-muted-foreground" role="status">
            {saveState === 'saved' ? 'Answers saved' : saveState === 'saving' ? 'Saving…' : 'Not saved — check your connection'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-sm font-bold tabular-nums ${remaining < 60_000 ? 'text-destructive' : ''}`} aria-label="Time left">
            {clock(remaining)}
          </span>
          <Button size="sm" onClick={() => setConfirming(true)} disabled={submitting}>Submit assessment</Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 grid gap-4 md:grid-cols-[1fr_16rem]">
        <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            Question {index + 1} of {attempt.questions.length} · {question.subject} · +{question.marks}
            {question.negativeMarks > 0 && ` / −${question.negativeMarks}`}
            {question.type === 'MSQ' && ' · choose all that apply'}
          </p>
          <p className="text-base whitespace-pre-wrap break-words">{question.question}</p>

          {question.type === 'NUMERICAL' ? (
            <label className="text-xs font-semibold flex flex-col gap-1 max-w-xs">
              Your answer (number)
              <Input
                inputMode="decimal"
                value={numberText}
                onChange={(e) => {
                  setNumberText(e.target.value);
                  const n = Number(e.target.value);
                  change({ answer: e.target.value.trim() && Number.isFinite(n) ? [n] : [] });
                }}
              />
            </label>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Options</legend>
              {question.options.map((option, i) => (
                <label key={option} className={`flex items-start gap-3 border rounded-xl p-3 text-sm cursor-pointer ${response.answer.includes(i) ? 'border-primary bg-primary/5' : 'border-border'}`}>
                  <input
                    type={question.type === 'MSQ' ? 'checkbox' : 'radio'}
                    name={question.id}
                    checked={response.answer.includes(i)}
                    onChange={() => choose(i)}
                    className="mt-1"
                  />
                  <span className="break-words">{option}</span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={index === 0} onClick={() => go(index - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={index === attempt.questions.length - 1} onClick={() => go(index + 1)}>Next</Button>
            <Button variant="ghost" size="sm" aria-pressed={response.marked} onClick={() => change({ marked: !response.marked })}>
              {response.marked ? 'Unmark review' : 'Mark for review'}
            </Button>
            <Button variant="ghost" size="sm" disabled={!response.answer.length} onClick={() => { setNumberText(''); change({ answer: [] }); }}>
              Clear answer
            </Button>
          </div>
        </section>

        <nav aria-label="Questions" className="bg-card border border-border rounded-2xl p-4 h-fit">
          <p className="text-xs text-muted-foreground mb-3">{answered} answered · {marked} marked</p>
          <div className="grid grid-cols-5 gap-2">
            {attempt.questions.map((q, i) => {
              const r = responses[q.id];
              return (
                <button
                  type="button"
                  key={q.id}
                  onClick={() => go(i)}
                  aria-current={i === index}
                  aria-label={`Question ${i + 1}${r?.answer.length ? ', answered' : ''}${r?.marked ? ', marked' : ''}`}
                  className={`h-9 rounded-lg border text-xs font-bold ${r?.marked ? 'bg-amber-500/20 border-amber-500' : r?.answer.length ? 'bg-primary text-primary-foreground border-primary' : 'border-border'} ${i === index ? 'ring-2 ring-ring' : ''}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </nav>
      </main>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit this assessment?</AlertDialogTitle>
            <AlertDialogDescription>
              {attempt.questions.length - answered} unanswered, {marked} marked for review. You cannot change answers afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep working</AlertDialogCancel>
            <AlertDialogAction disabled={submitting} onClick={(e) => { e.preventDefault(); void submit(); }}>
              {submitting ? 'Submitting…' : 'Submit'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
