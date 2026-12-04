import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AppLayout } from '@/components/layouts/AppLayout';
import { db } from '@/db/firebase';
import { collection, doc, getDoc, getDocs, query, where, orderBy, limit } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { Loading } from '@/components/ui/loading';
import { ArrowRight, BookOpen, ClipboardList, Compass, Flame, Gauge, ListChecks, Target } from 'lucide-react';
import { ProfileStrength } from '@/components/profile/ProfileStrength';
import { getProgress, type Progress } from '@/services/assessments';
import { listMyAssignments, type MyAssignment } from '@/services/assignments';
import { nextStep, openItems } from '@/lib/dashboard';
import { streakDays } from '../../../api/_shared/mastery';
import type { DBCourse, DBEnrollment, DBModule, DBUserRoadmap, DBRoadmapStage } from '@/types/types';

type EnrollWithCourse = DBEnrollment & {
  course: DBCourse;
  last_module: DBModule | null;
};

const CARD = 'bg-card border border-border rounded-2xl shadow-sm';

function SectionTitle({ icon: Icon, title, to, link }: { icon: React.ComponentType<{ className?: string }>; title: string; to?: string; link?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <h3 className="text-base font-bold text-foreground flex items-center gap-2"><Icon className="w-4 h-4 text-primary" /> {title}</h3>
      {to && <Link to={to} className="text-primary font-semibold text-sm hover:underline whitespace-nowrap">{link}</Link>}
    </div>
  );
}

function TopicList({ title, topics, empty }: { title: string; topics: Progress['topics']; empty: string }) {
  return (
    <div>
      <h4 className="text-sm font-semibold text-foreground mb-2">{title}</h4>
      {topics.length ? (
        <ul className="space-y-2">
          {topics.slice(0, 3).map((t) => (
            <li key={`${t.subject}/${t.topic}`} className="text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-foreground break-words">{t.topic}</span>
                <span className="font-semibold text-foreground">{t.mastery}%</span>
              </div>
              <div className="h-1.5 mt-1 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-primary" style={{ width: `${t.mastery}%` }} /></div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{empty}</p>}
    </div>
  );
}

export default function StudentDashboard() {
  const { user, profile } = useAuth();
  const [enrollments, setEnrollments] = useState<EnrollWithCourse[]>([]);
  const [recommended, setRecommended] = useState<DBCourse[]>([]);
  const [activeRoadmap, setActiveRoadmap] = useState<(DBUserRoadmap & { stages: DBRoadmapStage[] }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [assignments, setAssignments] = useState<MyAssignment[]>([]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    
    const load = async () => {
      const [enrollRes, roadmapRes] = await Promise.all([
        (async () => {
          try {
            const q = query(collection(db, 'user_course_enrollments'), where('user_id', '==', user.uid), orderBy('enrolled_at', 'desc'), limit(4));
            const snap = await getDocs(q);
            const enrollments = await Promise.all(snap.docs.map(async (d) => {
              const data = d.data();
              let course = null;
              if (data.course_id) {
                const cSnap = await getDoc(doc(db, 'courses', data.course_id));
                if (cSnap.exists()) course = { id: cSnap.id, ...cSnap.data() } as any;
              }
              let last_module = null;
              if (data.last_module_id) {
                const mSnap = await getDoc(doc(db, 'course_modules', data.last_module_id));
                if (mSnap.exists()) last_module = { id: mSnap.id, ...mSnap.data() } as any;
              }
              return { id: d.id, ...data, course, last_module };
            }));
            return { data: enrollments };
          } catch (e) {
            console.error(e);
            return { data: [] };
          }
        })(),
        (async () => {
          try {
            const q = query(collection(db, 'user_roadmaps'), where('user_id', '==', user.uid), orderBy('created_at', 'desc'), limit(1));
            const snap = await getDocs(q);
            if (!snap.empty) {
              const d = snap.docs[0];
              const roadmapData = d.data();
              const stagesQ = query(collection(db, 'roadmap_stages'), where('roadmap_id', '==', d.id));
              const stagesSnap = await getDocs(stagesQ);
              const stages = stagesSnap.docs.map(sd => ({ id: sd.id, ...sd.data() }));
              return { data: [{ id: d.id, ...roadmapData, roadmap_stages: stages }] };
            }
            return { data: null };
          } catch (e) {
            console.error(e);
            return { data: null };
          }
        })()
      ]);

      const enrollList = Array.isArray(enrollRes.data) ? (enrollRes.data as unknown as EnrollWithCourse[]) : [];
      setEnrollments(enrollList);

      if (roadmapRes.data && roadmapRes.data.length > 0) {
        const rm = roadmapRes.data[0];
        setActiveRoadmap({ ...rm, stages: (rm.roadmap_stages as any) || [] } as any);
      }

      const enrolledIds = enrollList.map(e => e.course_id);
      let recData: DBCourse[] = [];
      try {
        const cQuery = query(collection(db, 'courses'), where('is_published', '==', true), orderBy('student_count', 'desc'), limit(10));
        const cSnap = await getDocs(cQuery);
        recData = cSnap.docs
          .map(d => ({ id: d.id, ...d.data() } as DBCourse))
          .filter(c => !enrolledIds.includes(c.id))
          .slice(0, 3);
      } catch (e) {
        console.error(e);
      }
        
      setRecommended(recData);
      setLoading(false);

      // Server-backed figures arrive after the page shows; the dashboard works without them.
      getProgress().then(setProgress).catch((e) => console.warn('Progress unavailable:', e.message));
      listMyAssignments().then(setAssignments).catch((e) => console.warn('Assignments unavailable:', e.message));
    };
    
    void load();
  }, [user]);

  if (loading) {
    return (
      <AppLayout>
        <Loading variant="page" />
      </AppLayout>
    );
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const displayName = profile?.full_name?.split(' ')[0] ?? 'there';
  const step = nextStep({
    assignments,
    weakTopics: progress?.weak ?? [],
    courses: enrollments.filter((e) => e.course).map((e) => ({
      id: e.course_id, title: e.course.title, progress: Number(e.progress_percent) || 0, completed: !!e.completed_at,
    })),
    hasRoadmap: !!activeRoadmap,
  });
  const stagesDone = activeRoadmap?.stages.filter((s) => s.status === 'completed').length ?? 0;
  const roadmapPercent = activeRoadmap?.stages.length ? Math.round((stagesDone / activeRoadmap.stages.length) * 100) : 0;
  const stats: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; note: string }[] = [
    { icon: Gauge, label: 'Overall mastery', value: progress?.mastery == null ? '—' : `${progress.mastery}%`, note: progress?.mastery == null ? 'Shown after 5 answers in a topic' : 'Across rated topics' },
    { icon: ListChecks, label: 'Questions answered', value: String(progress?.attempted ?? 0), note: progress?.attempted ? `${progress.correct} correct · ${progress.accuracy}% accuracy` : 'From assessments' },
    { icon: Target, label: 'Average score', value: progress?.averageScore == null ? '—' : `${progress.averageScore}%`, note: progress?.assessments === 1 ? '1 assessment taken' : `${progress?.assessments ?? 0} assessments taken` },
    { icon: Flame, label: 'Day streak', value: String(progress ? streakDays(progress.activity) : 0), note: 'Days in a row with a submitted test' },
  ];

  return (
    <AppLayout>
      <div className="flex-1 max-w-container-max mx-auto w-full space-y-6 animate-fade-in">

        {/* Greeting and the single next step */}
        <section className={`${CARD} p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6`}>
          <div className="space-y-1 min-w-0">
            <p className="text-sm text-muted-foreground">{greeting}, {displayName}</p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-foreground tracking-tight break-words">Next: {step.title}</h2>
            <p className="text-sm text-muted-foreground max-w-2xl">{step.detail}</p>
          </div>
          <Link to={step.to} className="shrink-0 bg-primary text-primary-foreground hover:brightness-110 px-5 h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 shadow-sm">
            {step.cta} <ArrowRight className="w-4 h-4" />
          </Link>
        </section>

        {/* Key figures */}
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map(({ icon: Icon, label, value, note }) => (
            <div key={label} className={`${CARD} p-4`}>
              <dt className="flex items-center gap-1.5 text-sm text-muted-foreground"><Icon className="w-4 h-4" /> {label}</dt>
              <dd className="text-2xl font-extrabold text-foreground mt-1">{value}</dd>
              <dd className="text-xs text-muted-foreground mt-0.5">{note}</dd>
            </div>
          ))}
        </dl>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">

            <section className={`${CARD} p-5`}>
              <SectionTitle icon={ClipboardList} title="Your assignments" to="/assigned-work" link="View all" />
              {assignments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing is assigned to you right now.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {assignments.slice(0, 4).map((a) => {
                    const left = openItems(a);
                    return (
                      <li key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground break-words">{a.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {left ? `${left} left to attempt` : 'All attempted'}{a.dueAt ? ` · due ${new Date(a.dueAt).toLocaleDateString()}` : ''}
                          </p>
                        </div>
                        <span className="text-sm font-bold text-foreground whitespace-nowrap">{a.total} / {a.max}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className={`${CARD} p-5`}>
              <SectionTitle icon={BookOpen} title="Continue learning" to="/courses" link="All courses" />
              {enrollments.length === 0 ? (
                <p className="text-sm text-muted-foreground">You have not enrolled in a course yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {enrollments.map((e) => (
                    <Link key={e.id} to={`/courses/${e.course_id}`} className="border border-border rounded-xl p-3 flex gap-3 hover:border-primary/40 transition-colors">
                      <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-primary/5 flex items-center justify-center">
                        {e.course?.thumbnail_url ? <img src={e.course.thumbnail_url} alt="" className="w-full h-full object-cover" /> : <BookOpen className="w-6 h-6 text-primary/40" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-semibold text-foreground line-clamp-2 text-sm">{e.course?.title}</h4>
                        <div className="flex items-center gap-2 mt-2">
                          <div className="h-1.5 flex-1 bg-muted rounded-full overflow-hidden"><div className="h-full bg-primary" style={{ width: `${e.progress_percent}%` }} /></div>
                          <span className="text-xs font-semibold text-muted-foreground">{e.progress_percent}%</span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className={`${CARD} p-5`}>
              <SectionTitle icon={Compass} title="AI roadmap" to="/ai-roadmap" link={activeRoadmap ? 'Open roadmap' : 'Create roadmap'} />
              {!activeRoadmap ? (
                <p className="text-sm text-muted-foreground">Create a step-by-step learning plan for your goal.</p>
              ) : (
                <div>
                  <p className="text-sm font-semibold text-foreground break-words">{activeRoadmap.title}</p>
                  <div className="flex items-center gap-3 mt-2">
                    <div className="h-2 flex-1 bg-muted rounded-full overflow-hidden"><div className="h-full bg-primary rounded-full" style={{ width: `${roadmapPercent}%` }} /></div>
                    <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">{stagesDone} of {activeRoadmap.stages.length} stages</span>
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="space-y-6">
            <section className={`${CARD} p-5`}>
              <SectionTitle icon={Gauge} title="Topic mastery" to="/progress" link="Details" />
              {!progress?.assessments ? (
                <p className="text-sm text-muted-foreground">Your weak and strong topics appear after you take an assessment.</p>
              ) : (
                <div className="space-y-5">
                  <TopicList title="Needs work" topics={progress.weak} empty="No weak topics so far." />
                  <TopicList title="Strong" topics={progress.strong} empty="No strong topics yet." />
                </div>
              )}
            </section>

            <ProfileStrength />

            {recommended.length > 0 && (
              <section className={`${CARD} p-5`}>
                <SectionTitle icon={BookOpen} title="Popular courses" />
                <ul className="space-y-1">
                  {recommended.map((c) => (
                    <li key={c.id}>
                      <Link to={`/courses/${c.id}`} className="flex items-center justify-between gap-3 p-2 -mx-2 rounded-lg hover:bg-muted/50 transition-colors">
                        <span className="text-sm font-medium text-foreground break-words">{c.title}</span>
                        <span className="text-xs text-muted-foreground whitespace-nowrap">{c.level ?? 'All levels'}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
