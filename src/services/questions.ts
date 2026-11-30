// Question bank access. Takes the Firestore instance so the same code is tested
// against the real security rules. Answers live in a separate `question_keys`
// collection that students cannot read.
import {
  collection, doc, documentId, getDocs, limit, orderBy, query, serverTimestamp, setDoc, startAfter, where,
  writeBatch, type Firestore,
} from 'firebase/firestore';
import { applyTaxonomy, questionId, type QuestionInput, type QuestionRow, type Subject } from '../lib/question-import';

/** `orgId: null` is the global bank. */
export interface Scope { db: Firestore; orgId: string | null; uid: string }

export interface Exam { id: string; name: string; subjects: Subject[] }

export interface StoredQuestion extends Omit<QuestionInput, 'answer' | 'explanation'> {
  id: string;
  exam: string;
}

export interface CheckedRow extends QuestionRow {
  id: string | null;
  status: 'ready' | 'invalid' | 'duplicate';
}

const BATCH_QUESTIONS = 200; // two writes each; Firestore allows 500 per batch

const path = (orgId: string | null, name: string) => (orgId ? `organizations/${orgId}/${name}` : name);

export const examId = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function listExams(db: Firestore): Promise<Exam[]> {
  const snap = await getDocs(query(collection(db, 'exams'), limit(100)));
  return snap.docs.map((d) => ({ id: d.id, name: d.data().name, subjects: d.data().subjects ?? [] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveExam(db: Firestore, exam: Exam): Promise<void> {
  await setDoc(doc(db, 'exams', exam.id), { name: exam.name, subjects: exam.subjects });
}

async function existingIds(scope: Scope, ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await getDocs(query(
      collection(scope.db, path(scope.orgId, 'questions')), where(documentId(), 'in', ids.slice(i, i + 30)),
    ));
    snap.forEach((d) => found.add(d.id));
  }
  return found;
}

/** Validates subjects and topics and finds duplicates. Writes nothing. */
export async function checkRows(
  scope: Scope, exam: Exam, rows: QuestionRow[], allowNewTopics: boolean,
): Promise<{ rows: CheckedRow[]; subjects: Subject[] }> {
  let subjects = exam.subjects;
  const seen = new Set<string>();
  const checked: CheckedRow[] = [];

  for (const row of rows) {
    if (!row.value) { checked.push({ ...row, id: null, status: 'invalid' }); continue; }
    const result = applyTaxonomy(row.value, subjects, allowNewTopics);
    if (result.error) {
      checked.push({ ...row, value: null, errors: [result.error], id: null, status: 'invalid' });
      continue;
    }
    subjects = result.subjects;
    const id = await questionId(result.value);
    const repeated = seen.has(id);
    seen.add(id);
    checked.push(repeated
      ? { ...row, value: result.value, errors: ['duplicate of an earlier row'], id, status: 'duplicate' }
      : { ...row, value: result.value, id, status: 'ready' });
  }

  const stored = await existingIds(scope, checked.filter((r) => r.status === 'ready').map((r) => r.id!));
  return {
    subjects,
    rows: checked.map((r) => (r.status === 'ready' && stored.has(r.id!)
      ? { ...r, errors: ['already in the question bank'], status: 'duplicate' }
      : r)),
  };
}

/** Writes each question and its key together. `onProgress` reports committed questions. */
export async function importQuestions(
  scope: Scope, exam: string, rows: CheckedRow[], onProgress?: (done: number) => void,
): Promise<number> {
  const ready = rows.filter((r) => r.status === 'ready');
  for (let i = 0; i < ready.length; i += BATCH_QUESTIONS) {
    const batch = writeBatch(scope.db);
    for (const row of ready.slice(i, i + BATCH_QUESTIONS)) {
      const { answer, explanation, ...question } = row.value!;
      batch.set(doc(scope.db, path(scope.orgId, 'questions'), row.id!), {
        ...question,
        questionId: row.id,
        exam,
        organizationId: scope.orgId,
        isGlobal: scope.orgId === null,
        createdBy: scope.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(scope.db, path(scope.orgId, 'question_keys'), row.id!), { answer, explanation });
    }
    await batch.commit();
    onProgress?.(Math.min(i + BATCH_QUESTIONS, ready.length));
  }
  return ready.length;
}

export async function logQuestionAudit(scope: Scope, action: string, resource: string): Promise<void> {
  const ref = doc(collection(scope.db, path(scope.orgId, 'audit_logs')));
  await setDoc(ref, {
    actorId: scope.uid, organizationId: scope.orgId, action, resource, timestamp: serverTimestamp(),
  });
}

export async function listQuestions(
  scope: Scope, filters: { exam?: string; difficulty?: string }, pageSize: number, after?: string,
) {
  // Equality filters ordered by id need no composite index.
  const snap = await getDocs(query(
    collection(scope.db, path(scope.orgId, 'questions')),
    ...(filters.exam ? [where('exam', '==', filters.exam)] : []),
    ...(filters.difficulty ? [where('difficulty', '==', filters.difficulty)] : []),
    orderBy(documentId()),
    ...(after ? [startAfter(after)] : []),
    limit(pageSize + 1),
  ));
  return {
    questions: snap.docs.slice(0, pageSize).map((d) => ({ ...d.data(), id: d.id } as StoredQuestion)),
    hasNext: snap.docs.length > pageSize,
  };
}

export async function deleteQuestion(scope: Scope, id: string): Promise<void> {
  const batch = writeBatch(scope.db);
  batch.delete(doc(scope.db, path(scope.orgId, 'questions'), id));
  batch.delete(doc(scope.db, path(scope.orgId, 'question_keys'), id));
  await batch.commit();
  await logQuestionAudit(scope, 'question.deleted', `questions/${id}`);
}
