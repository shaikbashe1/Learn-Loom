// Pure scoring. Runs on the server only; the browser never grades.

export interface GradedQuestion {
  id: string;
  type: string;
  /** Option indexes, or the number for NUMERICAL. */
  answer: number[];
  subject: string;
  topic: string;
  difficulty: string;
  marks: number;
  negativeMarks: number;
}

export interface Response { answer: number[]; marked: boolean; timeMs: number }

export interface Bucket { total: number; attempted: number; correct: number; score: number; maxScore: number }

export interface Result extends Bucket {
  incorrect: number;
  unanswered: number;
  percentage: number;
  accuracy: number;
  timeSpentMs: number;
  topics: (Bucket & { subject: string; topic: string })[];
  difficulties: (Bucket & { difficulty: string })[];
}

export function isCorrect(q: Pick<GradedQuestion, 'type' | 'answer'>, given: number[]): boolean {
  if (!given.length) return false;
  if (q.type === 'NUMERICAL') {
    const expected = q.answer[0];
    return given.length === 1 && Math.abs(given[0] - expected) <= 1e-6 * Math.max(1, Math.abs(expected));
  }
  // MSQ gets no partial credit: the chosen set must match exactly.
  return given.length === q.answer.length && q.answer.every((i) => given.includes(i));
}

const round = (n: number) => Math.round(n * 100) / 100;
const empty = (): Bucket => ({ total: 0, attempted: 0, correct: 0, score: 0, maxScore: 0 });

export function grade(
  questions: GradedQuestion[], responses: Record<string, Response>, timeSpentMs: number,
) {
  const overall = empty();
  const topics = new Map<string, Bucket & { subject: string; topic: string }>();
  const difficulties = new Map<string, Bucket & { difficulty: string }>();

  const items = questions.map((q) => {
    const response = responses[q.id];
    const selected = response?.answer ?? [];
    const attempted = selected.length > 0;
    const correct = isCorrect(q, selected);
    const score = correct ? q.marks : attempted ? -q.negativeMarks : 0;

    const topicKey = JSON.stringify([q.subject, q.topic]);
    if (!topics.has(topicKey)) topics.set(topicKey, { ...empty(), subject: q.subject, topic: q.topic });
    if (!difficulties.has(q.difficulty)) difficulties.set(q.difficulty, { ...empty(), difficulty: q.difficulty });
    for (const bucket of [overall, topics.get(topicKey)!, difficulties.get(q.difficulty)!]) {
      bucket.total += 1;
      bucket.attempted += attempted ? 1 : 0;
      bucket.correct += correct ? 1 : 0;
      bucket.score = round(bucket.score + score);
      bucket.maxScore = round(bucket.maxScore + q.marks);
    }
    return {
      questionId: q.id, selected, correctAnswer: q.answer, isCorrect: correct, score,
      timeMs: response?.timeMs ?? 0,
    };
  });

  const result: Result = {
    ...overall,
    incorrect: overall.attempted - overall.correct,
    unanswered: overall.total - overall.attempted,
    // Negative marking can take the score below zero; the percentage stops at zero.
    percentage: overall.maxScore ? round((Math.max(0, overall.score) / overall.maxScore) * 100) : 0,
    accuracy: overall.attempted ? round((overall.correct / overall.attempted) * 100) : 0,
    timeSpentMs,
    topics: [...topics.values()],
    difficulties: [...difficulties.values()],
  };
  return { result, items };
}
