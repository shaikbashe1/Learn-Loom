import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listMyAssignments, type MyAssignment } from '@/services/assignments';

/** Profile section. Renders nothing if the service is unavailable or nothing is assigned. */
export function MyAssignmentScores() {
  const [items, setItems] = useState<MyAssignment[]>([]);

  useEffect(() => {
    listMyAssignments().then(setItems).catch((e) => console.warn('Assignment scores unavailable:', e.message));
  }, []);

  if (!items.length) return null;

  return (
    <section className="bg-card border border-border rounded-2xl p-6 shadow-sm mt-6">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="text-lg font-bold">Assignment scores</h3>
        <Link to="/assigned-work" className="text-primary text-xs font-semibold hover:underline">Open assignments and leaderboards</Link>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((a) => (
          <li key={a.id} className="flex justify-between gap-3 text-sm">
            <span>{a.title}</span>
            <span className="font-bold">{a.total} / {a.max}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
