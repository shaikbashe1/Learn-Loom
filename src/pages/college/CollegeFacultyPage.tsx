import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { isSuperAdmin } from '@/lib/roles';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createFaculty, sendInvite, setFacultyClasses, setMemberSuspended } from '@/services/college';
import type { Profile } from '@/types/types';

interface ClassScope { branch: string; year: number | null; section: string }
type Faculty = Profile & { assigned_classes?: ClassScope[] };

const describe = (c: ClassScope) =>
  [c.branch, c.year === null ? 'all years' : `year ${c.year}`, c.section ? `section ${c.section}` : 'all sections'].join(', ');

function ClassForm({ onAdd }: { onAdd: (c: ClassScope) => void }) {
  const [value, setValue] = useState({ branch: '', year: '', section: '' });
  function submit(event: FormEvent) {
    event.preventDefault();
    onAdd({ branch: value.branch.trim(), year: value.year ? Number(value.year) : null, section: value.section.trim().toUpperCase() });
    setValue({ branch: '', year: '', section: '' });
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="text-xs font-semibold flex flex-col gap-1">
        Branch
        <Input required value={value.branch} onChange={(e) => setValue({ ...value, branch: e.target.value })} />
      </label>
      <label className="text-xs font-semibold flex flex-col gap-1">
        Year (blank: all)
        <Input type="number" min={1} max={6} value={value.year} onChange={(e) => setValue({ ...value, year: e.target.value })} />
      </label>
      <label className="text-xs font-semibold flex flex-col gap-1">
        Section (blank: all)
        <Input value={value.section} onChange={(e) => setValue({ ...value, section: e.target.value })} />
      </label>
      <Button type="submit" variant="outline" size="sm">Assign class</Button>
    </form>
  );
}

export default function CollegeFacultyPage() {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  const orgId = isSuperAdmin(profile?.role) ? params.get('org') : profile?.organization_id;
  const [faculty, setFaculty] = useState<Faculty[] | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!orgId) return;
    setError('');
    try {
      const snap = await getDocs(query(
        collection(db, 'profiles'), where('organization_id', '==', orgId), where('role', '==', 'faculty'), limit(200),
      ));
      setFaculty(snap.docs.map((d) => ({ ...(d.data() as Faculty), id: d.id })));
    } catch (e) {
      console.error(e);
      setError('Could not load faculty.');
    }
  }, [orgId]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const result = await createFaculty(orgId!, form.name, form.email);
      setForm({ name: '', email: '' });
      await sendInvite(result.email).catch(() => {
        throw new Error('Account created, but the invitation was not sent. Use “Resend invite”.');
      });
    }, 'Faculty member invited');
  }

  if (!orgId) {
    return (
      <AppLayout title="Faculty">
        <p className="p-8 text-sm">Choose a college on the <Link className="text-primary underline" to="/admin/organizations">Colleges page</Link>.</p>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Faculty">
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header>
          <h1 className="font-display text-2xl font-bold">Faculty</h1>
          <p className="text-xs text-muted-foreground mt-1">Faculty see only the students in their assigned classes.</p>
        </header>

        <form onSubmit={add} className="bg-card border border-border rounded-2xl p-5 flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold flex flex-col gap-1">
            Name
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="text-xs font-semibold flex flex-col gap-1">
            Email
            <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <Button type="submit" disabled={busy}>Invite faculty</Button>
        </form>

        {error && (
          <div role="alert" className="text-sm text-destructive flex items-center gap-3">
            {error} <Button variant="outline" size="sm" onClick={load}>Retry</Button>
          </div>
        )}
        {faculty && !faculty.length && <p className="text-sm text-muted-foreground">No faculty yet. Invite one above.</p>}

        {faculty?.map((f) => {
          const classes = f.assigned_classes ?? [];
          return (
            <article key={f.id} className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold">{f.full_name}</h2>
                  <p className="text-xs text-muted-foreground">{f.email} · {f.is_suspended ? 'Suspended' : 'Active'}</p>
                </div>
                <div>
                  <Button variant="ghost" size="sm" disabled={busy || f.is_suspended} onClick={() => run(() => sendInvite(f.email!), 'Invitation sent')}>Resend invite</Button>
                  <Button
                    variant="ghost" size="sm" disabled={busy}
                    onClick={() => {
                      if (!f.is_suspended && !window.confirm(`Suspend ${f.full_name}? They will be signed out.`)) return;
                      void run(() => setMemberSuspended(orgId, f.id, !f.is_suspended), f.is_suspended ? 'Reactivated' : 'Suspended');
                    }}
                  >
                    {f.is_suspended ? 'Reactivate' : 'Suspend'}
                  </Button>
                </div>
              </div>
              <ul className="flex flex-col gap-1">
                {!classes.length && <li className="text-xs text-muted-foreground">No classes assigned, so they see no students.</li>}
                {classes.map((c, i) => (
                  <li key={describe(c)} className="text-sm flex items-center gap-2">
                    {describe(c)}
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => setFacultyClasses(orgId, f.id, classes.filter((_, j) => j !== i)), 'Class removed')}>Remove class</Button>
                  </li>
                ))}
              </ul>
              <ClassForm onAdd={(c) => run(() => setFacultyClasses(orgId, f.id, [...classes, c]), 'Class assigned')} />
            </article>
          );
        })}
      </div>
    </AppLayout>
  );
}
