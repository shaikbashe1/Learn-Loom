import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  OPTIONAL_HEADERS, REQUIRED_HEADERS, parseQuestionCsv, type QuestionRow, type Subject,
} from '@/lib/question-import';
import {
  checkRows, importQuestions, logQuestionAudit, saveExam, type CheckedRow, type Exam, type Scope,
} from '@/services/questions';

const PREVIEW_LIMIT = 100;

interface Props { scope: Scope; exam: Exam; onImported: () => void }

/** Mount with `key={exam.id}` so a preview never carries over to another exam. */
export function ImportQuestions({ scope, exam, onImported }: Props) {
  const [parsed, setParsed] = useState<QuestionRow[]>([]);
  const [rows, setRows] = useState<CheckedRow[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>(exam.subjects);
  const [allowNew, setAllowNew] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [summary, setSummary] = useState('');
  // Only the global bank's owner may extend the shared subject and topic list.
  const canAddTopics = scope.orgId === null;

  const count = (status: CheckedRow['status']) => rows.filter((r) => r.status === status).length;
  const ready = count('ready');

  async function check(source: QuestionRow[], addTopics: boolean) {
    setBusy('Checking for errors and duplicates…');
    setError('');
    try {
      const result = await checkRows(scope, exam, source, addTopics);
      setRows(result.rows);
      setSubjects(result.subjects);
    } catch (e) {
      console.error(e);
      setError('Could not check the file against the question bank. Try again.');
      setRows([]);
    }
    setBusy('');
  }

  async function onFile(file: File | undefined) {
    setRows([]); setParsed([]); setError(''); setSummary('');
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB.');
    const result = parseQuestionCsv(await file.text());
    if (result.fileError) return setError(result.fileError);
    setParsed(result.rows);
    await check(result.rows, allowNew);
  }

  async function onConfirm() {
    const totals = { total: rows.length, invalid: count('invalid'), duplicate: count('duplicate') };
    let done = 0;
    setBusy(`Importing 0 of ${ready}…`);
    try {
      // Topics first: a question must never name a topic the exam does not have.
      if (canAddTopics && allowNew) await saveExam(scope.db, { ...exam, subjects });
      await importQuestions(scope, exam.id, rows, (n) => { done = n; setBusy(`Importing ${n} of ${ready}…`); });
      setSummary(`Total rows: ${totals.total} · Imported: ${done} · Invalid: ${totals.invalid} · Duplicates: ${totals.duplicate}`);
    } catch (e) {
      console.error(e);
      setSummary(`The import stopped after ${done} of ${ready} questions. Upload the same file again; imported ones are skipped as duplicates.`);
    }
    if (done) {
      try {
        await logQuestionAudit(scope, 'questions.imported', `${exam.id}: ${done} questions`);
      } catch (e) {
        console.error(e);
        toast.error('Questions were imported, but the audit entry could not be saved.');
      }
    }
    setRows([]); setParsed([]); setBusy('');
    onImported();
  }

  function downloadTemplate() {
    const header = [...REQUIRED_HEADERS, ...OPTIONAL_HEADERS].join(',');
    const url = URL.createObjectURL(new Blob([`${header}\n`], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'questions-template.csv' }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold">Import questions into {exam.name}</h2>
          <p className="text-xs text-muted-foreground">
            Columns: {REQUIRED_HEADERS.join(', ')}. Optional: {OPTIONAL_HEADERS.join(', ')}. Nothing is saved until you confirm.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={downloadTemplate}>Download template</Button>
      </div>

      {canAddTopics && (
        <label className="text-xs flex items-center gap-2">
          <input
            type="checkbox"
            checked={allowNew}
            disabled={!!busy}
            onChange={(e) => { setAllowNew(e.target.checked); if (parsed.length) void check(parsed, e.target.checked); }}
          />
          Add subjects and topics that are new to this exam
        </label>
      )}

      <label className="text-xs font-semibold flex flex-col gap-1">
        CSV file
        <input
          type="file" accept=".csv,text/csv" disabled={!!busy} className="text-xs"
          onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }}
        />
      </label>

      {busy && <p role="status" className="text-xs text-muted-foreground">{busy} Keep this page open.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {summary && <p role="status" className="text-xs font-bold border border-border rounded-xl p-3">{summary}</p>}

      {rows.length > 0 && (
        <>
          <p className="text-xs font-bold">
            Total rows: {rows.length} · Valid: {ready} · Invalid: {count('invalid')} · Duplicates: {count('duplicate')}
          </p>
          <div className="max-h-96 overflow-auto border border-border rounded-xl">
            <Table>
              <TableHeader>
                <TableRow>
                  {['Line', 'Question', 'Answer', 'Subject', 'Topic', 'Difficulty', 'Result'].map((h) => <TableHead key={h}>{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Problem rows first so the preview limit never hides them. */}
                {[...rows].sort((a, b) => Number(a.status === 'ready') - Number(b.status === 'ready')).slice(0, PREVIEW_LIMIT).map((r) => (
                  <TableRow key={r.line}>
                    <TableCell>{r.line}</TableCell>
                    <TableCell className="max-w-xs break-words">{r.raw.question}</TableCell>
                    <TableCell>{r.raw.answer}</TableCell>
                    <TableCell>{r.raw.subject}</TableCell>
                    <TableCell>{r.raw.topic}</TableCell>
                    <TableCell>{r.raw.difficulty}</TableCell>
                    <TableCell className={r.status === 'ready' ? 'text-muted-foreground' : 'text-destructive'}>
                      {r.status === 'ready' ? 'Ready' : r.errors.join('; ')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {rows.length > PREVIEW_LIMIT && <p className="text-xs text-muted-foreground">Showing {PREVIEW_LIMIT} of {rows.length} rows.</p>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={onConfirm} disabled={!!busy || !ready}>Import {ready} questions</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => { setRows([]); setParsed([]); }}>Cancel import</Button>
          </div>
        </>
      )}
    </section>
  );
}
