import { describe, expect, it } from 'vitest';
import { addAttempt, emptyStats, levelFor, streakDays, summarize, type Outcome } from '../../api/_shared/mastery';

const answers = (topic: string, correct: number, wrong: number, difficulty = 'EASY'): Outcome[] =>
  Array.from({ length: correct + wrong }, (_, i) => ({ subject: 'S', topic, difficulty, attempted: true, correct: i < correct }));
const entry = (n: number, at = n) => ({ attemptId: `a${n}`, title: 'T', percentage: 50, submittedAt: at });

describe('levelFor', () => {
  it('uses the product bands at their edges', () => {
    expect([100, 90, 89, 75, 74, 60, 59, 40, 39, 0].map(levelFor)).toEqual([
      'MASTERED', 'MASTERED', 'STRONG', 'STRONG', 'DEVELOPING', 'DEVELOPING', 'WEAK', 'WEAK', 'CRITICAL', 'CRITICAL',
    ]);
  });
});

describe('addAttempt and summarize', () => {
  it('ignores unanswered questions and does not mutate the input', () => {
    const before = emptyStats();
    const after = addAttempt(before, [{ subject: 'S', topic: 'T', difficulty: 'EASY', attempted: false, correct: false }], entry(1), 10);
    expect(after.topics).toHaveLength(0);
    expect(after.assessments).toBe(1);
    expect(before).toEqual(emptyStats());
  });

  it('does not rate a topic on too little data', () => {
    const s = summarize(addAttempt(emptyStats(), answers('T', 0, 4), entry(1), 1));
    expect(s.topics[0].level).toBe('NOT_ENOUGH_DATA');
    expect(s.weak).toHaveLength(0);
    expect(s.mastery).toBeNull();
  });

  it('separates weak and strong topics and counts assessments once each', () => {
    let stats = addAttempt(emptyStats(), [...answers('Weak', 1, 4), ...answers('Strong', 5, 0)], entry(1), 100);
    stats = addAttempt(stats, answers('Weak', 0, 1), entry(2), 50);
    const s = summarize(stats);
    expect(s.weak.map((t) => t.topic)).toEqual(['Weak']);
    expect(s.strong.map((t) => t.topic)).toEqual(['Strong']);
    expect(s.topics[0]).toMatchObject({ topic: 'Weak', attempted: 6, correct: 1, accuracy: 17, assessments: 2, level: 'CRITICAL' });
    expect(s).toMatchObject({ attempted: 11, correct: 6, assessments: 2, timeMs: 150, mastery: 55 });
  });

  it('lets recent improvement raise mastery above lifetime accuracy', () => {
    let stats = addAttempt(emptyStats(), answers('T', 0, 20), entry(1), 1);
    stats = addAttempt(stats, answers('T', 20, 0), entry(2), 1);
    const [t] = summarize(stats).topics;
    expect(t).toMatchObject({ accuracy: 50, recentAccuracy: 100, mastery: 75, level: 'STRONG' });
  });

  it('weighs harder questions more', () => {
    const stats = addAttempt(emptyStats(), [...answers('T', 0, 5, 'EASY'), ...answers('T', 5, 0, 'HARD')], entry(1), 1);
    // Lifetime: 7.5 of 12.5 weighted = 60; recent: 5 of 10 = 50.
    expect(summarize(stats).topics[0].mastery).toBe(55);
  });

  it('orders history by submission time even when graded late', () => {
    let stats = addAttempt(emptyStats(), [], entry(2, 200), 0);
    stats = addAttempt(stats, [], entry(1, 100), 0);
    expect(stats.history.map((h) => h.attemptId)).toEqual(['a2', 'a1']);
  });
});

describe('streakDays', () => {
  const at = (day: number) => new Date(2030, 0, day, 12).getTime();
  it('counts consecutive days ending today or yesterday', () => {
    expect(streakDays([at(10), at(10), at(9), at(8), at(6)], at(10))).toBe(3);
    expect(streakDays([at(9)], at(10))).toBe(1);
    expect(streakDays([at(8)], at(10))).toBe(0);
    expect(streakDays([], at(10))).toBe(0);
  });
});
