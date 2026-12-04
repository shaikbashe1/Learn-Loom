import React, { useState, useEffect, useMemo } from 'react';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/ui/loading';
import { useAuth } from '@/contexts/AuthContext';
import { db } from '@/db/firebase';
import { collection, doc, getDocs, updateDoc, deleteDoc, query, where, orderBy, limit } from 'firebase/firestore';
import { generateAndSaveRoadmap } from '@/lib/roadmapGenerator';
import { toast } from 'sonner';
import { 
  Loader2, 
  Trophy, 
  Clock, 
  Target, 
  Trash2, 
  Bot, 
  X,
  Globe,
  BarChart,
  Cpu,
  Shield,
  Code
} from 'lucide-react';
import { AIMentorChat } from '@/components/chat/AIMentorChat';
import type { DBUserRoadmap, DBRoadmapStage, DBRoadmapItem } from '@/types/types';
import { cn } from '@/lib/utils';
import { RoadmapStageCard } from '@/components/roadmap/RoadmapStageCard';
import {
  filterStages, mentorPrompt as buildMentorPrompt, roadmapProgress, statusAfterChange,
  type RoadmapItem, type RoadmapStage, type StageFilter,
} from '@/lib/roadmap';

const DOMAINS = [
  { id: 'web-development', label: 'Full Stack Web Development', icon: Globe },
  { id: 'data-science', label: 'Data Science & Analytics', icon: BarChart },
  { id: 'ai-ml', label: 'Artificial Intelligence & ML', icon: Cpu },
  { id: 'cybersecurity', label: 'Cybersecurity', icon: Shield },
  { id: 'dsa', label: 'Data Structures & Algorithms', icon: Code },
];

export default function AIRoadmapPage() {
  const { user } = useAuth();
  const [activeRoadmap, setActiveRoadmap] = useState<DBUserRoadmap | null>(null);
  const [stages, setStages] = useState<(DBRoadmapStage & { items: DBRoadmapItem[] })[]>([]);
  const [loading, setLoading] = useState(true);

  // Wizard State
  const [domain, setDomain] = useState('');
  const [role, setRole] = useState('');
  const [difficulty, setDifficulty] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');
  const [generating, setGenerating] = useState(false);

  // Mentor State
  const [showMentor, setShowMentor] = useState(false);
  const [mentorPrompt, setMentorPrompt] = useState('');

  // Roadmap view state
  const [filter, setFilter] = useState<StageFilter>('all');
  const [openStages, setOpenStages] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState('');
  const progress = useMemo(() => roadmapProgress(stages as unknown as RoadmapStage[]), [stages]);

  const fetchRoadmap = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const q = query(
        collection(db, 'user_roadmaps'),
        where('user_id', '==', user.uid)
      );
      const snapshot = await getDocs(q);
      let roadmaps = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)) as DBUserRoadmap[];
      
      // Sort in memory to avoid needing a Firestore composite index
      roadmaps.sort((a, b) => {
        if (!a.created_at || !b.created_at) return 0;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });

      if (roadmaps.length > 0) {
        const rm = roadmaps[0];
        setActiveRoadmap(rm);
        
        const stagesQ = query(
          collection(db, 'roadmap_stages'),
          where('roadmap_id', '==', rm.id)
        );
        const stagesSnap = await getDocs(stagesQ);
        let stgData = stagesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)) as DBRoadmapStage[];
        
        // Sort stages by order_index manually
        stgData.sort((a, b) => (a.order_index || 0) - (b.order_index || 0));

        if (stgData.length > 0) {
          const finalStages = await Promise.all(
            stgData.map(async (s) => {
              const itemsQ = query(collection(db, 'roadmap_items'), where('stage_id', '==', s.id));
              const itemsSnap = await getDocs(itemsQ);
              const items = itemsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)) as DBRoadmapItem[];
              return { ...s, items };
            })
          );
          setStages(finalStages);
        }
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load roadmap.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoadmap();
  }, [user]);

  const handleGenerate = async () => {
    if (!user || !domain || !role) {
      toast.error('Please complete all fields.');
      return;
    }
    setGenerating(true);
    try {
      await generateAndSaveRoadmap(user.uid, domain, role, difficulty);
      toast.success('Your personalized roadmap is ready!');
      await fetchRoadmap();
    } catch (err) {
      console.error(err);
      toast.error('Failed to generate roadmap.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteRoadmap = async () => {
    if (!activeRoadmap || !user) return;
    if (!window.confirm('Are you sure? This will permanently delete your current roadmap and progress.')) return;
    
    try {
      await deleteDoc(doc(db, 'user_roadmaps', activeRoadmap.id));
      setActiveRoadmap(null);
      setStages([]);
      toast.success('Roadmap deleted. You can generate a new one.');
    } catch (err) {
      toast.error('Failed to delete roadmap.');
    }
  };

  // Ticking or unticking a topic; the stage completes when every item is done.
  const toggleItem = async (item: RoadmapItem, stage: RoadmapStage) => {
    if (!user || savingId) return;
    const status = item.status === 'completed' ? 'pending' : 'completed';
    setSavingId(item.id);
    try {
      await updateDoc(doc(db, 'roadmap_items', item.id), { status });
      const items = stage.items.map((i) => (i.id === item.id ? { ...i, status } : i));
      const stageStatus = statusAfterChange(stage.status, items);
      const index = stages.findIndex((s) => s.id === stage.id);
      const next = stages[index + 1];
      const unlockNext = stageStatus === 'completed' && next?.status === 'locked';

      if (stageStatus !== stage.status) await updateDoc(doc(db, 'roadmap_stages', stage.id), { status: stageStatus });
      if (unlockNext) await updateDoc(doc(db, 'roadmap_stages', next.id), { status: 'in_progress' });

      setStages(stages.map((s) => {
        if (s.id === stage.id) return { ...s, status: stageStatus, items } as typeof s;
        if (unlockNext && s.id === next.id) return { ...s, status: 'in_progress' } as typeof s;
        return s;
      }));
      if (stageStatus === 'completed' && stage.status !== 'completed') {
        toast.success(`Stage completed: +${stage.xp_reward ?? 0} XP${unlockNext ? '. Next stage unlocked.' : ''}`);
      }
    } catch (err) {
      console.error(err);
      toast.error('Could not save your progress. Check your connection and try again.');
    }
    setSavingId('');
  };

  const askMentor = (stage: RoadmapStage, item?: RoadmapItem) => {
    setMentorPrompt(buildMentorPrompt(activeRoadmap?.title ?? 'my roadmap', stage, item));
    setShowMentor(true);
  };

  const track = DOMAINS.find((d) => d.id === (activeRoadmap as any)?.domain)?.label ?? (activeRoadmap as any)?.domain;
  // Older roadmaps put the typed goal into the description; show only the track's own summary.
  const summary = (activeRoadmap?.description ?? '').replace(/^A personalized .*? roadmap to become an? .*?\.\s*/i, '');
  const shown = filterStages(stages as unknown as RoadmapStage[], filter);
  const isOpen = (stage: RoadmapStage) => openStages[stage.id] ?? stage.status === 'in_progress';

  if (loading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center min-h-[60vh] select-none">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
            <p className="text-xs font-bold text-muted-foreground">Loading your personalized journey...</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="flex h-[calc(100vh-80px)] overflow-hidden w-full relative bg-background">
        
        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto w-full transition-all duration-300">
          <div className="max-w-4xl mx-auto px-margin-mobile md:px-margin-desktop py-8 space-y-8 pb-20">
            
            {!activeRoadmap ? (
              <div className="max-w-xl mx-auto space-y-8 animate-fade-in mt-6">
                <div className="text-center space-y-3 select-none">
                  <div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto shadow-sm border border-primary/25">
                    <Target className="w-7 h-7 text-primary" />
                  </div>
                  <h1 className="text-2xl font-extrabold text-foreground tracking-tight">Design Your Future</h1>
                  <p className="text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
                    Our AI will generate a step-by-step learning roadmap tailored to your specific career goals and current skill level.
                  </p>
                </div>

                <div className="bg-card border border-border rounded-2xl p-6 md:p-8 shadow-sm space-y-6">
                  
                  <div className="space-y-3 select-none">
                    <label className="text-xs font-bold text-foreground block">1. What is your primary learning domain?</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {DOMAINS.map(d => {
                        const DomainIcon = d.icon;
                        const isSelected = domain === d.id;
                        return (
                          <button
                            key={d.id}
                            onClick={() => setDomain(d.id)}
                            className={cn(
                              "flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all text-xs font-semibold",
                              isSelected 
                                ? 'border-primary bg-primary/5 text-primary font-bold shadow-sm' 
                                : 'border-border text-muted-foreground hover:border-primary/20 hover:bg-muted/35 hover:text-foreground'
                            )}
                          >
                            <DomainIcon className={cn("w-4 h-4 shrink-0", isSelected ? 'text-primary' : 'text-muted-foreground')} />
                            <span>{d.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground block select-none">2. What is your target role or goal?</label>
                    <input 
                      type="text" 
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      placeholder="e.g. Frontend Developer, Machine Learning Engineer"
                      className="w-full bg-muted/20 border border-border rounded-xl px-4 py-3 text-xs text-foreground focus:outline-none focus:border-primary transition-all"
                    />
                  </div>

                  <div className="space-y-3 select-none">
                    <label className="text-xs font-bold text-foreground block">3. What is your current skill level?</label>
                    <div className="grid grid-cols-3 gap-3">
                      {(['beginner', 'intermediate', 'advanced'] as const).map(level => {
                        const isSelected = difficulty === level;
                        return (
                          <button
                            key={level}
                            onClick={() => setDifficulty(level)}
                            className={cn(
                              "py-2.5 rounded-xl border capitalize text-xs font-bold transition-all",
                              isSelected 
                                ? 'border-primary bg-primary text-primary-foreground shadow-sm' 
                                : 'border-border text-muted-foreground hover:border-primary/20 hover:bg-muted/35 hover:text-foreground'
                            )}
                          >
                            {level}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button 
                    onClick={handleGenerate}
                    disabled={generating || !domain || !role}
                    className="w-full bg-primary text-primary-foreground py-3.5 rounded-xl font-bold text-xs shadow-sm hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-1.5 select-none min-h-[44px]"
                  >
                    {generating ? <><Loader2 className="w-4 h-4 animate-spin" /> Generating AI Roadmap...</> : 'Generate My Roadmap'}
                  </button>

                </div>
              </div>
            ) : (
              <div className="space-y-6 animate-fade-in">
                {/* Roadmap Header */}
                <header className="bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-sm flex flex-col gap-5">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-md bg-primary/10 text-primary font-semibold border border-primary/15 text-xs capitalize">
                        {activeRoadmap.difficulty}
                      </span>
                      {track && (
                        <span className="px-2.5 py-0.5 rounded-md bg-muted text-foreground font-semibold border border-border text-xs">{track}</span>
                      )}
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">{activeRoadmap.title}</h1>
                    {activeRoadmap.target_role && (
                      <p className="text-sm text-foreground"><span className="text-muted-foreground">Your goal:</span> <span className="font-semibold capitalize">{activeRoadmap.target_role}</span></p>
                    )}
                    {summary && <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">{summary}</p>}
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-sm mb-1.5">
                      <span className="font-semibold text-foreground">Overall progress</span>
                      <span className="text-muted-foreground">{progress.done} of {progress.total} items · {progress.percent}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Overall roadmap progress">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.percent}%` }} />
                    </div>
                  </div>

                  <dl className="grid grid-cols-3 gap-3">
                    {[
                      { icon: Clock, label: 'Estimated time', value: `${activeRoadmap.estimated_weeks} weeks` },
                      { icon: Target, label: 'Stages done', value: `${progress.stagesDone} of ${stages.length}` },
                      { icon: Trophy, label: 'XP earned', value: `${progress.xpEarned} of ${progress.xpTotal}` },
                    ].map(({ icon: Icon, label, value }) => (
                      <div key={label} className="rounded-xl bg-muted/40 border border-border p-3">
                        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" /> {label}</dt>
                        <dd className="text-sm sm:text-base font-bold text-foreground mt-0.5">{value}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="flex flex-wrap gap-3 pt-5 border-t border-border/60">
                    <Button onClick={() => setShowMentor(true)} className="flex items-center gap-1.5 px-4 h-10 rounded-xl text-sm font-semibold">
                      <Bot className="w-4 h-4" /> Ask AI Mentor
                    </Button>
                    <Button
                      onClick={handleDeleteRoadmap}
                      variant="outline"
                      className="flex items-center gap-1.5 px-4 h-10 border-destructive/30 text-destructive hover:bg-destructive/10 rounded-xl text-sm font-semibold bg-card"
                    >
                      <Trash2 className="w-4 h-4" /> Generate New
                    </Button>
                  </div>
                </header>

                {/* View filter */}
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show stages">
                  {([['all', 'All Stages'], ['in_progress', 'In Progress'], ['completed', 'Completed']] as [StageFilter, string][]).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                      className={cn(
                        'px-3.5 h-9 rounded-full border text-sm font-semibold transition-colors',
                        filter === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Stages timeline: one column, joined by a single line */}
                {shown.length === 0 ? (
                  <p className="text-sm text-muted-foreground bg-card border border-border rounded-2xl p-6 text-center">
                    {filter === 'completed' ? 'No stage is completed yet. Tick off every item in a stage to complete it.' : 'No stage is in progress.'}
                  </p>
                ) : (
                  <ol className="relative flex flex-col gap-5 before:absolute before:left-[17px] before:top-4 before:bottom-4 before:w-px before:bg-border">
                    {shown.map((stage) => (
                      <RoadmapStageCard
                        key={stage.id}
                        stage={stage}
                        level={activeRoadmap.difficulty}
                        open={isOpen(stage)}
                        savingId={savingId}
                        onToggleOpen={() => setOpenStages({ ...openStages, [stage.id]: !isOpen(stage) })}
                        onToggleItem={(item) => toggleItem(item, stage)}
                        onAskMentor={(item) => askMentor(stage, item)}
                      />
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        </div>

        {/* AI Mentor Slide-over Panel */}
        {showMentor && (
          <div className="w-full md:w-[360px] shrink-0 border-l border-border bg-card shadow-xl z-30 flex flex-col animate-fade-in absolute right-0 top-0 bottom-0 md:relative">
            <div className="flex items-center justify-between p-4 border-b border-border bg-muted/5 select-none">
               <h2 className="text-xs sm:text-sm font-bold flex items-center gap-1.5"><Bot className="w-4.5 h-4.5 text-primary" /> Roadmap Mentor</h2>
               <button 
                 onClick={() => setShowMentor(false)} 
                 className="text-muted-foreground hover:text-foreground w-8 h-8 flex items-center justify-center rounded-xl hover:bg-muted/50 transition-colors"
                 title="Close Panel"
               >
                 <X className="w-4.5 h-4.5" />
               </button>
            </div>
            <div className="flex-1 overflow-hidden relative bg-background">
              <AIMentorChat isWidget externalPrompt={mentorPrompt} onExternalPromptHandled={() => setMentorPrompt('')} />
            </div>
          </div>
        )}

      </div>
    </AppLayout>
  );
}
