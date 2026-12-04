import { describe, expect, it } from 'vitest';
import { nextStep } from '@/lib/dashboard';

const assignment = (title: string, scores: (number | null)[], dueAt: number | null = null) =>
  ({ title, dueAt, quizzes: scores.map((score) => ({ score })), problems: [] });
const base = { assignments: [], weakTopics: [], courses: [], hasRoadmap: false };

describe('nextStep', () => {
  it('puts unfinished assigned work first, earliest due date first', () => {
    const step = nextStep({
      ...base,
      assignments: [assignment('Later', [null], 200), assignment('Done', [80]), assignment('Sooner', [null, 50], 100)],
      weakTopics: [{ subject: 'DSA', topic: 'Graphs', mastery: 20 }],
    });
    expect(step).toMatchObject({ to: '/assigned-work' });
    expect(step.title).toContain('Sooner');
    expect(step.detail).toContain('1 item left');
  });
  it('then the weakest topic', () => {
    const step = nextStep({ ...base, assignments: [assignment('Done', [80])], weakTopics: [
      { subject: 'DSA', topic: 'Trees', mastery: 55 }, { subject: 'DSA', topic: 'Graphs', mastery: 42 },
    ] });
    expect(step).toMatchObject({ title: 'Practise Graphs', to: '/assessments' });
  });
  it('then the course furthest along that is not finished', () => {
    const step = nextStep({ ...base, courses: [
      { id: 'a', title: 'A', progress: 100, completed: true }, { id: 'b', title: 'B', progress: 30, completed: false },
      { id: 'c', title: 'C', progress: 70, completed: false },
    ] });
    expect(step.to).toBe('/courses/c');
  });
  it('then the roadmap, then browsing courses', () => {
    expect(nextStep({ ...base, hasRoadmap: true }).to).toBe('/ai-roadmap');
    expect(nextStep(base).to).toBe('/courses');
  });
});
