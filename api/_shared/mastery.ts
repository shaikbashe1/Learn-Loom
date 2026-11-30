// Topic mastery. Pure functions: the server updates stored counters after grading,
// and every level or score shown anywhere is derived here.

export type MasteryLevel = 'MASTERED' | 'STRONG' | 'DEVELOPING' | 'WEAK' | 'CRITICAL' | 'NOT_ENOUGH_DATA';

/** Fewer answered questions than this is too little to call a topic weak or strong. */
export const MIN_ATTEMPTED = 5;
const RECENT = 20;
const HISTORY = 30;
const ACTIVITY = 400;
const WEIGHTS: Record<string, number> = { EASY: 1, MEDIUM: 1.25, HARD: 1.5 };

export interface Tally { attempted: number; correct: number }

export interface TopicStats extends Tally {
  subject: string;
  topic: string;
  difficulties: Record<string, Tally>;
  /** Outcomes of the latest answers, oldest first. */
  recent: boolean[];
  assessments: number;
  lastPracticed: number;
}

export interface HistoryEntry { attemptId: string; title: string; percentage: number; submittedAt: number }

export interface StudentStats {
  attempted: number;
  correct: number;
  assessments: number;
  timeMs: number;
  topics: TopicStats[];
  /** Newest first. */
  history: HistoryEntry[];
  /** Submission times, newest first, for streaks in the viewer's time zone. */
  activity: number[];
}

export const emptyStats = (): StudentStats =>
  ({ attempted: 0, correct: 0, assessments: 0, timeMs: 0, topics: [], history: [], activity: [] });

export interface Outcome { subject: string; topic: string; difficulty: string; attempted: boolean; correct: boolean }

/** Returns new stats with one graded attempt added. Unanswered questions do not count against mastery. */
export function addAttempt(
  stats: StudentStats, outcomes: Outcome[], entry: HistoryEntry, timeMs: number,
): StudentStats {
  const topics = stats.topics.map((t) => ({ ...t, difficulties: { ...t.difficulties }, recent: [...t.recent] }));
  const touched = new Set<TopicStats>();
  let attempted = 0;
  let correct = 0;

  for (const o of outcomes) {
    if (!o.attempted) continue;
    let t = topics.find((x) => x.subject === o.subject && x.topic === o.topic);
    if (!t) {
      t = { subject: o.subject, topic: o.topic, attempted: 0, correct: 0, difficulties: {}, recent: [], assessments: 0, lastPracticed: 0 };
      topics.push(t);
    }
    const level = t.difficulties[o.difficulty] ?? { attempted: 0, correct: 0 };
    t.difficulties[o.difficulty] = { attempted: level.attempted + 1, correct: level.correct + (o.correct ? 1 : 0) };
    t.attempted += 1;
    t.correct += o.correct ? 1 : 0;
    t.recent = [...t.recent, o.correct].slice(-RECENT);
    t.lastPracticed = Math.max(t.lastPracticed, entry.submittedAt);
    touched.add(t);
    attempted += 1;
    correct += o.correct ? 1 : 0;
  }
  for (const t of touched) t.assessments += 1;

  return {
    attempted: stats.attempted + attempted,
    correct: stats.correct + correct,
    assessments: stats.assessments + 1,
    timeMs: stats.timeMs + timeMs,
    topics,
    // Expired attempts are graded late, so order by when they happened.
    history: [entry, ...stats.history].sort((a, b) => b.submittedAt - a.submittedAt).slice(0, HISTORY),
    activity: [entry.submittedAt, ...stats.activity].sort((a, b) => b - a).slice(0, ACTIVITY),
  };
}

export function levelFor(score: number): MasteryLevel {
  if (score >= 90) return 'MASTERED';
  if (score >= 75) return 'STRONG';
  if (score >= 60) return 'DEVELOPING';
  if (score >= 40) return 'WEAK';
  return 'CRITICAL';
}

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/**
 * Mastery is half lifetime accuracy (harder questions weigh more) and half
 * accuracy over the latest answers, so improvement shows without erasing history.
 */
export function summarizeTopic(t: TopicStats) {
  let weighted = 0;
  let total = 0;
  for (const [difficulty, tally] of Object.entries(t.difficulties)) {
    const weight = WEIGHTS[difficulty] ?? 1;
    weighted += tally.correct * weight;
    total += tally.attempted * weight;
  }
  const recentAccuracy = percent(t.recent.filter(Boolean).length, t.recent.length);
  const mastery = Math.round(((total ? (weighted / total) * 100 : 0) + recentAccuracy) / 2);
  return {
    subject: t.subject,
    topic: t.topic,
    attempted: t.attempted,
    correct: t.correct,
    accuracy: percent(t.correct, t.attempted),
    recentAccuracy,
    difficulties: t.difficulties,
    assessments: t.assessments,
    lastPracticed: t.lastPracticed,
    mastery,
    level: t.attempted < MIN_ATTEMPTED ? ('NOT_ENOUGH_DATA' as const) : levelFor(mastery),
  };
}

export function summarize(stats: StudentStats) {
  const topics = stats.topics.map(summarizeTopic).sort((a, b) => a.mastery - b.mastery);
  const rated = topics.filter((t) => t.level !== 'NOT_ENOUGH_DATA');
  const weight = rated.reduce((n, t) => n + t.attempted, 0);
  return {
    attempted: stats.attempted,
    correct: stats.correct,
    accuracy: percent(stats.correct, stats.attempted),
    assessments: stats.assessments,
    timeMs: stats.timeMs,
    averageScore: stats.history.length
      ? Math.round(stats.history.reduce((n, h) => n + h.percentage, 0) / stats.history.length) : null,
    /** null until at least one topic has enough answers. */
    mastery: weight ? Math.round(rated.reduce((n, t) => n + t.mastery * t.attempted, 0) / weight) : null,
    weak: rated.filter((t) => t.mastery < 60),
    strong: rated.filter((t) => t.mastery >= 75).reverse(),
    topics,
    history: stats.history,
    activity: stats.activity,
  };
}

export type Progress = ReturnType<typeof summarize>;

/** Consecutive days with a submission, ending today or yesterday, in local time. */
export function streakDays(activity: number[], now = Date.now()): number {
  const day = (time: number) => {
    const d = new Date(time);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  };
  const days = new Set(activity.map(day));
  let cursor = day(now);
  if (!days.has(cursor)) cursor -= 1;
  let streak = 0;
  while (days.has(cursor)) { streak += 1; cursor -= 1; }
  return streak;
}
