// Coding problems. `db` is passed in so writes are tested under the real rules.
import { collection, doc, getDoc, writeBatch, type Firestore } from 'firebase/firestore';
import { slugify, validateProblem, type ProblemInput } from '../../api/_shared/coding';

/** Test cases are stored apart so learners can never read the hidden ones. */
export async function saveProblem(db: Firestore, input: ProblemInput, id?: string): Promise<string> {
  const errors = validateProblem(input);
  if (errors.length) throw new Error(errors.join('. '));
  const ref = id ? doc(db, 'coding_problems', id) : doc(collection(db, 'coding_problems'));
  const existing = id ? (await getDoc(ref)).data() : undefined;
  const { tests, ...problem } = input;
  const now = new Date().toISOString();

  const batch = writeBatch(db);
  batch.set(ref, {
    ...problem,
    slug: existing?.slug ?? `${slugify(input.title)}-${ref.id.slice(0, 5).toLowerCase()}`,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }, { merge: true });
  batch.set(doc(db, 'coding_problem_tests', ref.id), { tests, updatedAt: now });
  await batch.commit();
  return ref.id;
}

export async function loadTests(db: Firestore, id: string): Promise<ProblemInput['tests']> {
  return (await getDoc(doc(db, 'coding_problem_tests', id))).data()?.tests ?? [];
}
