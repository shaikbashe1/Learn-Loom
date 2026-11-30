import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { processStudents, sendInvites, type RowResult } from '@/services/college';
import { CSV_HEADERS, parseMemberCsv, type ParsedRow } from '../../../api/_shared/student-import';

interface Summary { total: number; created: number; skipped: number; failed: number; unsent: string[]; interrupted: boolean }

const PREVIEW_LIMIT = 100;

export function ImportStudents({ organizationId, onImported }: { organizationId: string; onImported: () => void }) {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [server, setServer] = useState<Map<string, RowResult>>(new Map());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);

  const problem = (row: ParsedRow) =>
    row.errors.join('; ') || (row.value && server.get(row.value.email)?.reason) || '';
  const ready = rows.filter((r) => r.value && server.get(r.value.email)?.status === 'ready').map((r) => r.value!);
  const duplicates = rows.filter((r) => /duplicate|already/.test(problem(r))).length;

  async function onFile(file: File | undefined) {
    setRows([]); setServer(new Map()); setError(''); setSummary(null);
    if (!file) return;
    if (file.size > 1024 * 1024) return setError('The file is larger than 1 MB.');
    const parsed = parseMemberCsv(await file.text());
    if (parsed.fileError) return setError(parsed.fileError);

    const valid = parsed.rows.flatMap((r) => (r.value ? [r.value] : []));
    setBusy('Checking against existing records…');
    try {
      const results = await processStudents('preview', organizationId, valid);
      setServer(new Map(results.map((r) => [r.email, r])));
      setRows(parsed.rows);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy('');
  }

  async function onConfirm() {
    const total = rows.length;
    let done: RowResult[] = [];
    let interrupted = false;
    setBusy(`Creating 0 of ${ready.length}…`);
    try {
      await processStudents('create', organizationId, ready, (results) => {
        done = results;
        setBusy(`Creating ${results.length} of ${ready.length}…`);
      });
    } catch (e) {
      interrupted = true;
      toast.error((e as Error).message);
    }
    const created = done.filter((r) => r.status === 'created');
    setBusy('Sending invitation emails…');
    const unsent = await sendInvites(created.map((r) => r.email));
    setSummary({
      total,
      created: created.length,
      skipped: total - ready.length + done.filter((r) => r.status === 'skipped').length,
      failed: done.filter((r) => r.status === 'failed').length,
      unsent,
      interrupted,
    });
    setRows([]);
    setBusy('');
    onImported();
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([`${CSV_HEADERS.join(',')}\n`], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'students-template.csv' });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold">Import students from CSV</h2>
          <p className="text-xs text-muted-foreground">Columns: {CSV_HEADERS.join(', ')}. Nothing is created until you confirm.</p>
        </div>
        <Button variant="outline" size="sm" onClick={downloadTemplate}>Download template</Button>
      </div>

      <label className="text-xs font-semibold flex flex-col gap-1">
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={!!busy}
          className="text-xs"
          onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }}
        />
      </label>

      {busy && <p role="status" className="text-xs text-muted-foreground">{busy} Keep this page open.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

      {summary && (
        <div role="status" className="text-xs border border-border rounded-xl p-3 flex flex-col gap-1">
          <p className="font-bold">
            Total rows: {summary.total} · Created: {summary.created} · Skipped: {summary.skipped} · Failed: {summary.failed}
          </p>
          {summary.interrupted && <p className="text-destructive">The import stopped early. Upload the same file again; created students are skipped.</p>}
          {summary.unsent.length > 0 && (
            <p className="text-destructive">Invitation not sent to {summary.unsent.length}: {summary.unsent.join(', ')}. Use “Resend invite”.</p>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <>
          <p className="text-xs font-bold">
            Total rows: {rows.length} · Ready: {ready.length} · Not importable: {rows.length - ready.length} · Duplicates: {duplicates}
          </p>
          <div className="max-h-80 overflow-auto border border-border rounded-xl">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Line</TableHead>
                  {CSV_HEADERS.map((h) => <TableHead key={h}>{h}</TableHead>)}
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Problem rows first so they are never hidden by the preview limit. */}
                {[...rows].sort((a, b) => Number(!problem(a)) - Number(!problem(b))).slice(0, PREVIEW_LIMIT).map((row) => (
                  <TableRow key={row.line}>
                    <TableCell>{row.line}</TableCell>
                    {CSV_HEADERS.map((h) => <TableCell key={h}>{row.raw[h]}</TableCell>)}
                    <TableCell className={problem(row) ? 'text-destructive' : 'text-muted-foreground'}>
                      {problem(row) || 'Ready'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {rows.length > PREVIEW_LIMIT && <p className="text-xs text-muted-foreground">Showing {PREVIEW_LIMIT} of {rows.length} rows.</p>}
          <div className="flex gap-3">
            <Button onClick={onConfirm} disabled={!!busy || !ready.length}>Create {ready.length} students and send invites</Button>
            <Button variant="outline" onClick={() => setRows([])} disabled={!!busy}>Cancel import</Button>
          </div>
        </>
      )}
    </section>
  );
}
