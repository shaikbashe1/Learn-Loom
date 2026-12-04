// Decides the one thing the dashboard tells a learner to do next. Pure, so it is testable.

export interface NextStep { title: string; detail: string; cta: string; to: string }

interface ScoredItem { score: number | null }
interface AssignmentLike { title: string; dueAt: number | null; quizzes: ScoredItem[]; problems: ScoredItem[] }
interface TopicLike { subject: string; topic: string; mastery: number }
interface CourseLike { id: string; title: string; progress: number; completed: boolean }

export interface NextStepInput {
  assignments: AssignmentLike[];
  weakTopics: TopicLike[];
  courses: CourseLike[];
  hasRoadmap: boolean;
}

export const openItems = (a: AssignmentLike) => [...a.quizzes, ...a.problems].filter((i) => i.score === null).length;

/** Assigned work first, then the weakest topic, then learning already started. */
export function nextStep({ assignments, weakTopics, courses, hasRoadmap }: NextStepInput): NextStep {
  const pending = assignments
    .filter((a) => openItems(a) > 0)
    .sort((a, b) => (a.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.dueAt ?? Number.MAX_SAFE_INTEGER))[0];
  if (pending) {
    const left = openItems(pending);
    return {
      title: `Finish “${pending.title}”`,
      detail: `${left} ${left === 1 ? 'item' : 'items'} left to attempt${pending.dueAt ? `, due ${new Date(pending.dueAt).toLocaleDateString()}` : ''}.`,
      cta: 'Open assignment',
      to: '/assigned-work',
    };
  }

  const weakest = [...weakTopics].sort((a, b) => a.mastery - b.mastery)[0];
  if (weakest) {
    return {
      title: `Practise ${weakest.topic}`,
      detail: `Your mastery in ${weakest.subject} · ${weakest.topic} is ${weakest.mastery}%. A short test will show what to revise.`,
      cta: 'Go to assessments',
      to: '/assessments',
    };
  }

  const course = courses.filter((c) => !c.completed).sort((a, b) => b.progress - a.progress)[0];
  if (course) {
    return {
      title: `Continue “${course.title}”`,
      detail: `You are ${course.progress}% through this course.`,
      cta: 'Resume course',
      to: `/courses/${course.id}`,
    };
  }

  if (hasRoadmap) {
    return { title: 'Continue your roadmap', detail: 'Pick up the next topic in your learning plan.', cta: 'Open roadmap', to: '/ai-roadmap' };
  }
  return { title: 'Start learning', detail: 'Choose a course to begin. Your progress will appear here.', cta: 'Browse courses', to: '/courses' };
}
