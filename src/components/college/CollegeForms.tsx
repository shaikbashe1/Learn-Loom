import { useState, type FormEvent } from 'react';
import { addDoc, collection } from 'firebase/firestore';
import { toast } from 'sonner';
import { db } from '@/db/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { assignCollegeAdmin, sendInvite } from '@/services/college';

export function CollegeForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setSaving(true);
    try {
      await addDoc(collection(db, 'organizations'), {
        name: clean,
        slug: clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        status: 'approved',
        logo_url: null,
        website: null,
        description: null,
        created_at: new Date().toISOString(),
      });
      setName('');
      toast.success('College created');
      onCreated();
    } catch {
      toast.error('Could not create the college. Try again.');
    }
    setSaving(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="text-xs font-semibold flex flex-col gap-1">
        College name
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
      </label>
      <Button type="submit" disabled={saving}>Create college</Button>
    </form>
  );
}

export function AssignAdminForm({ organizationId }: { organizationId: string }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm(`Make ${email.trim()} an admin of this college? They will see all its students.`)) return;
    setSaving(true);
    try {
      const result = await assignCollegeAdmin(organizationId, name, email);
      if (result.created) await sendInvite(result.email);
      toast.success(result.created ? 'College admin invited' : 'Existing account is now a college admin');
      setName('');
      setEmail('');
    } catch (e) {
      toast.error((e as Error).message);
    }
    setSaving(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label className="text-xs font-semibold flex flex-col gap-1">
        Admin name
        <Input value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label className="text-xs font-semibold flex flex-col gap-1">
        Admin email
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <Button type="submit" variant="outline" size="sm" disabled={saving}>Add college admin</Button>
    </form>
  );
}
