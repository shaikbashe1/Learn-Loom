import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { loadTests, saveProblem } from '@/services/coding';
import { LEVELS, MAX_TESTS, type ProblemInput, type TestCase } from '../../../api/_shared/coding';

const EMPTY_TEST: TestCase = { input: '', expected: '', hidden: true };
const EMPTY = {
  title: '', description: '', input_format: '', output_format: '', difficulty: 'Easy', topic: '',
  companies: '', constraints: '', time_limit_ms: '2000',
};

interface Props {
  problems: { id: string; title: string }[];
  onSaved: () => void;
}

export function ProblemEditor({ problems, onSaved }: Props) {
  const [id, setId] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [tests, setTests] = useState<(TestCase & { key: number })[]>([{ ...EMPTY_TEST, hidden: false, key: 0 }]);
  const [busy, setBusy] = useState(false);
  const [nextKey, setNextKey] = useState(1);

  async function choose(next: string) {
    setId(next);
    if (!next) {
      setForm(EMPTY);
      setTests([{ ...EMPTY_TEST, hidden: false, key: 0 }]);
      return;
    }
    setBusy(true);
    try {
      const p: any = problems.find((x) => x.id === next);
      const stored = await loadTests(db, next);
      setForm({
        title: p.title ?? '',
        description: p.description ?? '',
        input_format: p.input_format ?? '',
        output_format: p.output_format ?? '',
        difficulty: p.difficulty ?? 'Easy',
        topic: p.topic ?? '',
        companies: Array.isArray(p.company_tags) ? p.company_tags.join(', ') : '',
        constraints: Array.isArray(p.constraints) ? p.constraints.join('\n') : '',
        time_limit_ms: String(p.time_limit_ms ?? 2000),
      });
      setTests((stored.length ? stored : [EMPTY_TEST]).map((t, key) => ({ ...t, key })));
      setNextKey(Math.max(1, stored.length));
    } catch (e) {
      console.error(e);
      toast.error('Could not load that problem');
      setId('');
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const clean = tests.map(({ input, expected, hidden }) => ({ input, expected, hidden }));
    const problem: ProblemInput = {
      title: form.title.trim(),
      description: form.description,
      input_format: form.input_format,
      output_format: form.output_format,
      difficulty: form.difficulty as ProblemInput['difficulty'],
      topic: form.topic.trim(),
      company_tags: form.companies.split(',').map((s) => s.trim()).filter(Boolean),
      constraints: form.constraints.split('\n').map((s) => s.trim()).filter(Boolean),
      time_limit_ms: Number(form.time_limit_ms),
      // Examples shown to learners are exactly the visible test cases.
      examples: clean.filter((t) => !t.hidden).map((t) => ({ input: t.input, output: t.expected, explanation: '' })),
      tests: clean,
    };
    try {
      await saveProblem(db, problem, id || undefined);
      toast.success(id ? 'Problem updated' : 'Problem created');
      await choose('');
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  }

  const text = (key: keyof typeof EMPTY, label: string, multi = false, required = false) => (
    <label className="text-xs font-semibold flex flex-col gap-1">
      {label}
      {multi
        ? <Textarea required={required} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
        : <Input required={required} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />}
    </label>
  );
  const update = (key: number, change: Partial<TestCase>) =>
    setTests(tests.map((t) => (t.key === key ? { ...t, ...change } : t)));

  return (
    <form onSubmit={submit} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
      <h2 className="text-sm font-bold">Create or edit a problem</h2>
      <label className="text-xs font-semibold flex flex-col gap-1 max-w-md">
        Problem
        <select className="h-9 rounded-md border border-border bg-card px-2 text-sm" value={id} disabled={busy} onChange={(e) => choose(e.target.value)}>
          <option value="">New problem</option>
          {problems.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </label>
      {text('title', 'Title', false, true)}
      {text('description', 'Description (Markdown)', true, true)}
      <div className="grid gap-3 sm:grid-cols-2">
        {text('input_format', 'Input format (standard input)', true)}
        {text('output_format', 'Output format (standard output)', true)}
        <label className="text-xs font-semibold flex flex-col gap-1">
          Level
          <select className="h-9 rounded-md border border-border bg-card px-2 text-sm" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}>
            {Object.entries(LEVELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {text('topic', 'Topic', false, true)}
        {text('companies', 'Companies (comma separated)')}
        {text('time_limit_ms', 'Time limit (ms)', false, true)}
      </div>
      {text('constraints', 'Constraints (one per line)', true)}

      <fieldset className="flex flex-col gap-3">
        <legend className="text-xs font-bold mb-2">Test cases (visible ones are shown to learners as examples)</legend>
        {tests.map((t, i) => (
          <div key={t.key} className="grid gap-2 sm:grid-cols-2 border border-border rounded-xl p-3">
            <label className="text-xs font-semibold flex flex-col gap-1">
              Input {i + 1}
              <Textarea className="font-mono" value={t.input} onChange={(e) => update(t.key, { input: e.target.value })} />
            </label>
            <label className="text-xs font-semibold flex flex-col gap-1">
              Expected output {i + 1}
              <Textarea className="font-mono" required value={t.expected} onChange={(e) => update(t.key, { expected: e.target.value })} />
            </label>
            <label className="text-xs flex items-center gap-2">
              <input type="checkbox" checked={t.hidden} onChange={(e) => update(t.key, { hidden: e.target.checked })} />
              Hidden from learners
            </label>
            <div className="sm:text-right">
              <Button type="button" variant="ghost" size="sm" disabled={tests.length === 1} onClick={() => setTests(tests.filter((x) => x.key !== t.key))}>Remove test</Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            type="button" variant="outline" size="sm" disabled={tests.length >= MAX_TESTS}
            onClick={() => { setTests([...tests, { ...EMPTY_TEST, key: nextKey }]); setNextKey(nextKey + 1); }}
          >
            Add test case
          </Button>
        </div>
      </fieldset>
      <div><Button type="submit" disabled={busy}>{busy ? 'Saving…' : id ? 'Save problem' : 'Create problem'}</Button></div>
    </form>
  );
}
