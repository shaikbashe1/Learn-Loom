import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, ChevronDown, Hammer, Lock, MessageSquare, PlayCircle, Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  cleanTitle, durationLabel, isDone, isProject, orderItems, stageProgress, type RoadmapItem, type RoadmapStage,
} from '@/lib/roadmap';

interface Props {
  stage: RoadmapStage;
  level: string;
  open: boolean;
  savingId: string;
  onToggleOpen: () => void;
  onToggleItem: (item: RoadmapItem) => void;
  onAskMentor: (item?: RoadmapItem) => void;
}

const TAG = 'px-2 py-0.5 rounded-md border border-border bg-muted/40 text-[11px] font-medium text-muted-foreground whitespace-nowrap';
const STATUS: Record<string, string> = { completed: 'Completed', in_progress: 'In progress', locked: 'Locked' };

function ItemRow({ item, level, locked, saving, onToggle, onAskMentor }: {
  item: RoadmapItem; level: string; locked: boolean; saving: boolean; onToggle: () => void; onAskMentor: () => void;
}) {
  const [open, setOpen] = useState(false);
  const done = isDone(item);
  const project = isProject(item);
  const duration = durationLabel(item.duration_minutes);
  const name = cleanTitle(item.title);

  return (
    <li className="rounded-xl border border-border bg-card">
      <div className="flex items-start gap-3 p-3">
        <input
          type="checkbox"
          checked={done}
          disabled={locked || saving}
          onChange={onToggle}
          aria-label={`${done ? 'Mark as not done' : 'Mark as done'}: ${name}`}
          className="mt-1 h-4 w-4 shrink-0 accent-primary"
        />
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex-1 min-w-0 text-left flex flex-wrap items-center gap-x-3 gap-y-1.5"
        >
          <span className={cn('text-sm font-medium break-words', done ? 'text-muted-foreground line-through' : 'text-foreground')}>{name}</span>
          <span className="flex flex-wrap gap-1.5">
            {duration && <span className={TAG}>{duration}</span>}
            <span className={cn(TAG, 'capitalize')}>{level}</span>
            <span className={cn(TAG, project && 'border-primary/30 bg-primary/5 text-primary')}>{project ? 'Project' : 'Topic'}</span>
          </span>
        </button>
        <ChevronDown aria-hidden className={cn('mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </div>

      {open && (
        <div className="border-t border-border px-3 py-3 pl-10 text-sm text-muted-foreground space-y-3">
          <p>
            {project
              ? 'Build this once you have covered the topics above. Tick it off when it works end to end.'
              : 'Study the topic, then practise it. Tick it off when you can explain it without notes.'}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
            {!project && <Link to="/mls" className="text-primary hover:underline">Modular Learning</Link>}
            {!project && <Link to="/courses" className="text-primary hover:underline">Courses</Link>}
            <Link to="/coding/practice" className="text-primary hover:underline">Coding Practice</Link>
            <button type="button" onClick={onAskMentor} className="text-primary hover:underline">
              Ask the mentor to explain this
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export function RoadmapStageCard({ stage, level, open, savingId, onToggleOpen, onToggleItem, onAskMentor }: Props) {
  const locked = stage.status === 'locked';
  const completed = stage.status === 'completed';
  const progress = stageProgress(stage);
  const { topics, projects } = orderItems(stage.items);
  const Marker = completed ? CheckCircle2 : locked ? Lock : PlayCircle;
  const rows = (items: RoadmapItem[]) => items.map((item) => (
    <ItemRow
      key={item.id} item={item} level={level} locked={locked} saving={savingId === item.id}
      onToggle={() => onToggleItem(item)} onAskMentor={() => onAskMentor(item)}
    />
  ));

  return (
    <li className="relative pl-12 sm:pl-14">
      <span
        aria-hidden
        className={cn(
          'absolute left-0 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full border-4 border-background shadow-sm',
          completed ? 'bg-primary text-primary-foreground' : locked ? 'bg-muted text-muted-foreground' : 'bg-primary/15 text-primary',
        )}
      >
        <Marker className="h-4 w-4" />
      </span>

      <article className={cn('rounded-2xl border border-border bg-card shadow-sm', locked && 'opacity-70')}>
        <button type="button" onClick={onToggleOpen} aria-expanded={open} className="w-full text-left p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Stage {stage.phase_number} · {STATUS[stage.status] ?? stage.status}
              </p>
              <h3 className="text-base sm:text-lg font-bold text-foreground break-words">{stage.title}</h3>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="flex items-center gap-1 rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                <Trophy className="h-3.5 w-3.5" /> {stage.xp_reward ?? 0} XP
              </span>
              <ChevronDown aria-hidden className={cn('h-5 w-5 text-muted-foreground transition-transform', open && 'rotate-180')} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.percent}%` }} />
            </div>
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">{progress.done} of {progress.total} done</span>
          </div>
        </button>

        {open && (
          <div className="border-t border-border p-5 flex flex-col gap-5">
            {stage.description && <p className="text-sm text-muted-foreground">{stage.description}</p>}
            {locked && <p className="text-sm text-muted-foreground">Finish the previous stage to unlock this one.</p>}

            {topics.length > 0 && (
              <section className="flex flex-col gap-2">
                <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><BookOpen className="h-4 w-4 text-primary" /> Learn</h4>
                <ul className="flex flex-col gap-2">{rows(topics)}</ul>
              </section>
            )}

            {projects.length > 0 && (
              <section className="flex flex-col gap-2 rounded-xl border border-primary/20 bg-primary/5 p-4">
                <h4 className="flex items-center gap-2 text-sm font-bold text-foreground"><Hammer className="h-4 w-4 text-primary" /> Stage project</h4>
                <p className="text-xs text-muted-foreground">Apply what you learned above.</p>
                <ul className="flex flex-col gap-2">{rows(projects)}</ul>
              </section>
            )}

            <div className="flex justify-end">
              <button type="button" onClick={() => onAskMentor()} className="flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                <MessageSquare className="h-4 w-4" /> Ask Mentor about this stage
              </button>
            </div>
          </div>
        )}
      </article>
    </li>
  );
}
