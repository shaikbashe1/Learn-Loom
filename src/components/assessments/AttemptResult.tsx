import { Link } from 'react-router-dom';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { AttemptView } from '@/services/assessments';

const LETTERS = 'ABCD';

export function AttemptResult({ attempt }: { attempt: AttemptView }) {
  const result = attempt.result!;
  const minutes = Math.floor(result.timeSpentMs / 60_000);
  const seconds = Math.round((result.timeSpentMs % 60_000) / 1000);
  const stats: [string, string | number][] = [
    ['Score', `${result.score} / ${result.maxScore}`],
    ['Percentage', `${result.percentage}%`],
    ['Accuracy', `${result.accuracy}%`],
    ['Questions', result.total],
    ['Attempted', result.attempted],
    ['Correct', result.correct],
    ['Incorrect', result.incorrect],
    ['Unanswered', result.unanswered],
    ['Time spent', `${minutes}m ${seconds}s`],
  ];
  const breakdown = [
    { title: 'By topic', rows: result.topics.map((t) => ({ ...t, label: `${t.subject} · ${t.topic}` })) },
    { title: 'By difficulty', rows: result.difficulties.map((d) => ({ ...d, label: d.difficulty })) },
  ];

  return (
    <AppLayout title="Result">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header>
          <h1 className="font-display text-2xl font-bold">{attempt.title}</h1>
          <p className="text-xs text-muted-foreground mt-1">
            Attempt {attempt.number} · <Link to="/assessments" className="text-primary underline">All assessments</Link>
          </p>
        </header>

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {stats.map(([label, value]) => (
            <div key={label} className="bg-card border border-border rounded-xl p-4">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-bold">{value}</dd>
            </div>
          ))}
        </dl>

        {breakdown.map((section) => (
          <section key={section.title} className="bg-card border border-border rounded-2xl p-5">
            <h2 className="text-sm font-bold mb-3">{section.title}</h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>{['', 'Questions', 'Attempted', 'Correct', 'Score'].map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
                </TableHeader>
                <TableBody>
                  {section.rows.map((r) => (
                    <TableRow key={r.label}>
                      <TableCell>{r.label}</TableCell>
                      <TableCell>{r.total}</TableCell>
                      <TableCell>{r.attempted}</TableCell>
                      <TableCell>{r.correct}</TableCell>
                      <TableCell>{r.score} / {r.maxScore}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        ))}

        {attempt.showAnswers ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-bold">Answers</h2>
            {attempt.questions.map((q, i) => {
              const show = (answer: number[]) => (!answer.length ? 'Not answered'
                : q.type === 'NUMERICAL' ? String(answer[0])
                  : answer.map((n) => `${LETTERS[n]}. ${q.options[n]}`).join(', '));
              return (
                <article key={q.id} className="bg-card border border-border rounded-xl p-4 text-sm flex flex-col gap-1">
                  <p className="whitespace-pre-wrap break-words">{i + 1}. {q.question}</p>
                  <p className="text-muted-foreground">Your answer: {show(attempt.responses[q.id]?.answer ?? [])}</p>
                  <p className="font-semibold">Correct answer: {show(q.answer ?? [])}</p>
                  {q.explanation && <p className="text-muted-foreground whitespace-pre-wrap">{q.explanation}</p>}
                </article>
              );
            })}
          </section>
        ) : (
          <p className="text-xs text-muted-foreground">Answers are not shown for this assessment.</p>
        )}
      </div>
    </AppLayout>
  );
}
