import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  collection, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { AppLayout } from '@/components/layouts/AppLayout';
import { ImportStudents } from '@/components/college/ImportStudents';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { processStudents, sendInvite, setMemberSuspended } from '@/services/college';
import { CSV_HEADERS, validateMember } from '../../../api/_shared/student-import';
import type { Profile } from '@/types/types';

const PAGE_SIZE = 25;
type Student = Profile & { roll_number?: string; branch?: string; year?: number; section?: string };
const EMPTY = { name: '', email: '', rollNumber: '', branch: '', year: '', section: '' };
const LABELS: Record<string, string> = {
  name: 'Name', email: 'Email', rollNumber: 'Roll number', branch: 'Branch', year: 'Year (1–6)', section: 'Section',
};

export default function CollegeStudentsPage() {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  // A super admin picks the college in the URL; a college admin only ever gets their own.
  const orgId = isSuperAdmin(profile?.role) ? params.get('org') : profile?.organization_id;

  const [students, setStudents] = useState<Student[]>([]);
  const [cursors, setCursors] = useState<QueryDocumentSnapshot<DocumentData>[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [rollSearch, setRollSearch] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState<Student | null>(null);

  const load = useCallback(async (pageIndex: number, after?: QueryDocumentSnapshot<DocumentData>) => {
    if (!orgId) return setLoading(false);
    setLoading(true);
    setError('');
    try {
      const snap = await getDocs(query(
        collection(db, 'profiles'),
        where('organization_id', '==', orgId),
        where('role', '==', 'student'),
        ...(search ? [where('roll_number', '>=', search), where('roll_number', '<=', `${search}`)] : []),
        orderBy('roll_number'),
        ...(after ? [startAfter(after)] : []),
        limit(PAGE_SIZE + 1),
      ));
      const docs = snap.docs.slice(0, PAGE_SIZE);
      setStudents(docs.map((d) => ({ ...(d.data() as Student), id: d.id })));
      setHasNext(snap.docs.length > PAGE_SIZE);
      setPage(pageIndex);
      if (docs.length) setCursors((c) => [...c.slice(0, pageIndex), docs[docs.length - 1]]);
    } catch (e) {
      console.error(e);
      setError('Could not load students.');
    }
    setLoading(false);
  }, [orgId, search]);

  useEffect(() => { void load(0); }, [load, reload]);

  const refresh = () => setReload((n) => n + 1);

  async function addStudent(event: FormEvent) {
    event.preventDefault();
    const { value, errors } = validateMember(form);
    if (!value) return toast.error(errors.join('; '));
    setAdding(true);
    try {
      const [result] = await processStudents('create', orgId!, [value]);
      if (result.status !== 'created') {
        toast.error(`Not added: ${result.reason}`);
      } else {
        setForm(EMPTY);
        refresh();
        try {
          await sendInvite(result.email);
          toast.success('Student added and invitation sent');
        } catch {
          toast.error('Student added, but the invitation was not sent. Use “Resend invite”.');
        }
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
    setAdding(false);
  }

  async function resend(student: Student) {
    try {
      await sendInvite(student.email!);
      toast.success(`Invitation sent to ${student.email}`);
    } catch {
      toast.error('Could not send the invitation. Try again later.');
    }
  }

  async function confirmStatus() {
    if (!target) return;
    const suspend = !target.is_suspended;
    try {
      await setMemberSuspended(orgId!, target.id, suspend);
      toast.success(suspend ? 'Student suspended' : 'Student reactivated');
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setTarget(null);
  }

  if (!orgId) {
    return (
      <AppLayout title="College Students">
        <div className="p-8 text-sm">
          {isSuperAdmin(profile?.role)
            ? <>Choose a college on the <Link className="text-primary underline" to="/admin/organizations">Colleges page</Link>.</>
            : 'Your account is not linked to a college. Ask the platform admin.'}
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="College Students">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header>
          <h1 className="font-display text-2xl font-bold">Students</h1>
          <p className="text-xs text-muted-foreground mt-1">Students of your college only.</p>
        </header>

        <ImportStudents organizationId={orgId} onImported={refresh} />

        <form onSubmit={addStudent} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
          <h2 className="text-sm font-bold">Add one student</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {CSV_HEADERS.map((key) => (
              <label key={key} className="text-xs font-semibold flex flex-col gap-1">
                {LABELS[key]}
                <Input
                  type={key === 'email' ? 'email' : 'text'}
                  value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  required
                />
              </label>
            ))}
          </div>
          <div><Button type="submit" disabled={adding}>{adding ? 'Adding…' : 'Add student'}</Button></div>
        </form>

        <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => { e.preventDefault(); setSearch(rollSearch.trim().toUpperCase()); }}
          >
            <label className="text-xs font-semibold flex flex-col gap-1">
              Roll number starts with
              <Input value={rollSearch} onChange={(e) => setRollSearch(e.target.value)} />
            </label>
            <Button type="submit" variant="outline">Search</Button>
          </form>

          {error ? (
            <div role="alert" className="text-sm text-destructive flex items-center gap-3">
              {error} <Button variant="outline" size="sm" onClick={refresh}>Retry</Button>
            </div>
          ) : loading ? (
            <Skeleton className="h-40 w-full" />
          ) : !students.length ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              {search ? 'No student matches that roll number.' : 'No students yet. Import a CSV or add one above.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {['Roll number', 'Name', 'Email', 'Branch', 'Year', 'Section', 'Status', 'Actions'].map((h) => <TableHead key={h}>{h}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>{s.roll_number}</TableCell>
                      <TableCell>{s.full_name}</TableCell>
                      <TableCell>{s.email}</TableCell>
                      <TableCell>{s.branch}</TableCell>
                      <TableCell>{s.year}</TableCell>
                      <TableCell>{s.section}</TableCell>
                      <TableCell>{s.is_suspended ? 'Suspended' : 'Active'}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => resend(s)} disabled={s.is_suspended}>Resend invite</Button>
                        <Button variant="ghost" size="sm" onClick={() => setTarget(s)}>{s.is_suspended ? 'Reactivate' : 'Suspend'}</Button>
                      </TableCell>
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
            <AlertDialogTitle>{target?.is_suspended ? 'Reactivate' : 'Suspend'} {target?.full_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {target?.is_suspended
                ? 'They will be able to sign in again.'
                : 'They are signed out and cannot sign in until reactivated. Their records are kept.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmStatus}>{target?.is_suspended ? 'Reactivate' : 'Suspend'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
