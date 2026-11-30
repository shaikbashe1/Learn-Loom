import { describe, expect, it } from 'vitest';
import { grade, isCorrect, type GradedQuestion } from '../../api/_shared/grading';

const q = (id: string, extra: Partial<GradedQuestion> = {}): GradedQuestion =>
  ({ id, type: 'MCQ', answer: [1], subject: 'S', topic: 'T', difficulty: 'EASY', marks: 2, negativeMarks: 0.66, ...extra });
const r = (answer: number[]) => ({ answer, marked: false, timeMs: 1000 });

describe('isCorrect', () => {
  it('needs the exact set for MSQ', () => {
    const msq = { type: 'MSQ', answer: [0, 2] };
    expect(isCorrect(msq, [2, 0])).toBe(true);
    expect(isCorrect(msq, [0])).toBe(false);
    expect(isCorrect(msq, [0, 1, 2])).toBe(false);
  });
  it('compares numbers with a small tolerance and never matches a blank', () => {
    expect(isCorrect({ type: 'NUMERICAL', answer: [0.3] }, [0.1 + 0.2])).toBe(true);
    expect(isCorrect({ type: 'NUMERICAL', answer: [0] }, [])).toBe(false);
    expect(isCorrect({ type: 'NUMERICAL', answer: [2] }, [2.01])).toBe(false);
  });
});

describe('grade', () => {
  it('applies negative marks only to wrong attempts and breaks results down', () => {
    const { result, items } = grade(
      [q('a'), q('b', { topic: 'U', difficulty: 'HARD' }), q('c')], { a: r([1]), b: r([0]) }, 5000,
    );
    expect(result).toMatchObject({
      total: 3, attempted: 2, correct: 1, incorrect: 1, unanswered: 1, score: 1.34, maxScore: 6,
      percentage: 22.33, accuracy: 50, timeSpentMs: 5000,
    });
    expect(result.topics.map((t) => [t.topic, t.total, t.correct])).toEqual([['T', 2, 1], ['U', 1, 0]]);
    expect(result.difficulties).toHaveLength(2);
    expect(items[2]).toMatchObject({ selected: [], isCorrect: false, score: 0 });
  });
  it('keeps a negative score but floors the percentage', () => {
    const { result } = grade([q('a')], { a: r([0]) }, 1);
    expect(result.score).toBe(-0.66);
    expect(result.percentage).toBe(0);
  });
});
