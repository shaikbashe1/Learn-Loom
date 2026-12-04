// Pure helpers for the AI Roadmap page: ordering, progress and labels.

export interface RoadmapItem {
  id: string;
  stage_id: string;
  title: string;
  item_type: string;
  status: string;
  duration_minutes?: number | null;
  order_index?: number;
}

export interface RoadmapStage {
  id: string;
  title: string;
  description?: string | null;
  phase_number: number;
  status: string;
  xp_reward?: number | null;
  items: RoadmapItem[];
}

export const isProject = (item: RoadmapItem) => item.item_type === 'project';
export const isDone = (item: RoadmapItem) => item.status === 'completed';

/** "Learn HTML5/CSS3" -> "HTML5/CSS3"; "Assignment: Build X" -> "Build X". */
export const cleanTitle = (title: string) => title.replace(/^\s*(learn|assignment:)\s*/i, '').trim() || title;

/** Learning topics first, then hands-on projects, each in their saved order. */
export function orderItems(items: RoadmapItem[]): { topics: RoadmapItem[]; projects: RoadmapItem[] } {
  // Older roadmaps have no saved order, so fall back to the title.
  const sorted = [...items].sort((a, b) =>
    (a.order_index ?? Number.MAX_SAFE_INTEGER) - (b.order_index ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title));
  return { topics: sorted.filter((i) => !isProject(i)), projects: sorted.filter(isProject) };
}

export function durationLabel(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `~${minutes} min`;
  const hours = Math.round((minutes / 60) * 2) / 2;
  return `~${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
}

export function stageProgress(stage: RoadmapStage) {
  const done = stage.items.filter(isDone).length;
  return { done, total: stage.items.length, percent: stage.items.length ? Math.round((done / stage.items.length) * 100) : 0 };
}

export function roadmapProgress(stages: RoadmapStage[]) {
  const items = stages.flatMap((s) => s.items);
  const done = items.filter(isDone).length;
  const completed = stages.filter((s) => s.status === 'completed');
  return {
    done,
    total: items.length,
    percent: items.length ? Math.round((done / items.length) * 100) : 0,
    stagesDone: completed.length,
    xpEarned: completed.reduce((n, s) => n + (s.xp_reward ?? 0), 0),
    xpTotal: stages.reduce((n, s) => n + (s.xp_reward ?? 0), 0),
  };
}

/** What a stage's status should be once its items look like this. */
export function statusAfterChange(current: string, items: RoadmapItem[]): string {
  if (items.length && items.every(isDone)) return 'completed';
  return current === 'completed' ? 'in_progress' : current;
}

export type StageFilter = 'all' | 'in_progress' | 'completed';

export function filterStages(stages: RoadmapStage[], filter: StageFilter): RoadmapStage[] {
  return filter === 'all' ? stages : stages.filter((s) => s.status === filter);
}

/** The stage's real content, so the mentor answers about this stage and not in general. */
export function mentorPrompt(roadmapTitle: string, stage: RoadmapStage, focus?: RoadmapItem): string {
  const { topics, projects } = orderItems(stage.items);
  const list = (items: RoadmapItem[]) => items.map((i) => `${cleanTitle(i.title)}${isDone(i) ? ' (done)' : ''}`).join('; ') || 'none';
  const ask = focus
    ? `Explain "${cleanTitle(focus.title)}": the key concepts I should know, in order, and one small exercise to practise it.`
    : 'Suggest how to work through this stage, what to focus on first, and good resources for the topics I have not finished.';
  return [
    `I am following the roadmap "${roadmapTitle}".`,
    `Stage ${stage.phase_number}: ${stage.title}.`,
    `Topics: ${list(topics)}.`,
    `Projects: ${list(projects)}.`,
    ask,
  ].join(' ');
}
