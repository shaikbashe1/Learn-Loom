import { describe, expect, it } from 'vitest';
import {
  cleanTitle, durationLabel, filterStages, mentorPrompt, orderItems, roadmapProgress, stageProgress, statusAfterChange,
  type RoadmapItem, type RoadmapStage,
} from '@/lib/roadmap';

const item = (title: string, type: string, status = 'pending', order?: number): RoadmapItem =>
  ({ id: title, stage_id: 's', title, item_type: type, status, duration_minutes: 60, order_index: order });
const stage = (n: number, status: string, items: RoadmapItem[], xp = 100): RoadmapStage =>
  ({ id: `s${n}`, title: `Stage ${n}`, phase_number: n, status, xp_reward: xp, items });

describe('orderItems', () => {
  it('puts topics before projects and keeps the saved order', () => {
    const { topics, projects } = orderItems([
      item('Assignment: Build a site', 'project', 'pending', 2), item('Learn JavaScript', 'course', 'pending', 1),
      item('Learn HTML', 'course', 'pending', 0),
    ]);
    expect(topics.map((i) => i.title)).toEqual(['Learn HTML', 'Learn JavaScript']);
    expect(projects.map((i) => i.title)).toEqual(['Assignment: Build a site']);
  });
  it('falls back to the title for older roadmaps without an order', () => {
    expect(orderItems([item('Learn B', 'course'), item('Learn A', 'course')]).topics.map((i) => i.title)).toEqual(['Learn A', 'Learn B']);
  });
});

describe('labels', () => {
  it('cleans titles and formats durations', () => {
    expect(cleanTitle('Learn HTML5/CSS3')).toBe('HTML5/CSS3');
    expect(cleanTitle('Assignment: Build a portfolio')).toBe('Build a portfolio');
    expect([30, 60, 90, 120, 0, null].map(durationLabel)).toEqual(['~30 min', '~1 hr', '~1.5 hrs', '~2 hrs', null, null]);
  });
});

describe('progress', () => {
  const stages = [
    stage(1, 'completed', [item('a', 'course', 'completed'), item('b', 'project', 'completed')], 150),
    stage(2, 'in_progress', [item('c', 'course', 'completed'), item('d', 'course')], 200),
    stage(3, 'locked', [item('e', 'course')], 50),
  ];
  it('counts items, stages and XP from completed stages only', () => {
    expect(roadmapProgress(stages)).toEqual({ done: 3, total: 5, percent: 60, stagesDone: 1, xpEarned: 150, xpTotal: 400 });
    expect(stageProgress(stages[1])).toEqual({ done: 1, total: 2, percent: 50 });
    expect(roadmapProgress([])).toMatchObject({ percent: 0, total: 0 });
  });
  it('filters by status', () => {
    expect(filterStages(stages, 'all')).toHaveLength(3);
    expect(filterStages(stages, 'in_progress').map((s) => s.id)).toEqual(['s2']);
    expect(filterStages(stages, 'completed').map((s) => s.id)).toEqual(['s1']);
  });
  it('completes a stage when everything is ticked and reopens it when something is unticked', () => {
    expect(statusAfterChange('in_progress', stages[0].items)).toBe('completed');
    expect(statusAfterChange('completed', stages[1].items)).toBe('in_progress');
    expect(statusAfterChange('in_progress', stages[1].items)).toBe('in_progress');
    expect(statusAfterChange('in_progress', [])).toBe('in_progress');
  });
});

describe('mentorPrompt', () => {
  const s = stage(2, 'in_progress', [item('Learn React', 'course', 'completed'), item('Assignment: Todo app', 'project')]);
  it('carries the stage, its topics and what is already done', () => {
    const prompt = mentorPrompt('Web Dev', s);
    expect(prompt).toContain('"Web Dev"');
    expect(prompt).toContain('Stage 2: Stage 2');
    expect(prompt).toContain('React (done)');
    expect(prompt).toContain('Todo app');
  });
  it('focuses on one topic when asked', () => {
    expect(mentorPrompt('Web Dev', s, s.items[0])).toContain('Explain "React"');
  });
});
