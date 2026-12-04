import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getCountFromServer, getDocs, limit, orderBy, query, where, type Query } from 'firebase/firestore';
import {
  AlertCircle, ArrowRight, BookOpen, Building2, CheckCircle2, Circle, ClipboardList, FileQuestion, GraduationCap, Terminal, Users,
} from 'lucide-react';
import { db } from '@/db/firebase';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Skeleton } from '@/components/ui/skeleton';

type Counts = Record<
  'students' | 'colleges' | 'pendingColleges' | 'courses' | 'unpublishedCourses' | 'enrollments' | 'questions'
  | 'codingProblems' | 'assessments' | 'assignments' | 'ungraded',
  number | null
>;
interface CourseRow { id: string; title: string; student_count?: number; is_published?: boolean }

const CARD = 'bg-card border border-border rounded-2xl shadow-sm';

/** Counts are computed by the database, so no documents are downloaded. A failed count shows as a dash. */
async function count(q: Query): Promise<number | null> {
  try {
    return (await getCountFromServer(q)).data().count;
  } catch (error) {
    console.error('Count failed', error);
    return null;
  }
}

async function loadCounts(): Promise<Counts> {
  const c = (name: string) => collection(db, name);
  const entries: [keyof Counts, Query][] = [
    ['students', query(c('profiles'), where('role', '==', 'student'))],
    ['colleges', query(c('organizations'), where('status', '==', 'approved'))],
    ['pendingColleges', query(c('organizations'), where('status', '==', 'pending'))],
    ['courses', query(c('courses'), where('is_published', '==', true))],
    ['unpublishedCourses', query(c('courses'), where('is_published', '==', false))],
    ['enrollments', c('user_course_enrollments')],
    ['questions', c('questions')],
    ['codingProblems', c('coding_problem_tests')],
    ['assessments', c('assessments')],
    ['assignments', c('work_assignments')],
    ['ungraded', query(c('assignment_submissions'), where('status', '==', 'submitted'))],
  ];
  const values = await Promise.all(entries.map(([, q]) => count(q)));
  return Object.fromEntries(entries.map(([key], i) => [key, values[i]])) as Counts;
}

export default function AdminDashboard() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [courses, setCourses] = useState<CourseRow[]>([]);

  useEffect(() => {
    void loadCounts().then(setCounts);
    getDocs(query(collection(db, 'courses'), orderBy('student_count', 'desc'), limit(5)))
      .then((snap) => setCourses(snap.docs.map((d) => ({ id: d.id, ...d.data() } as CourseRow))))
      .catch((error) => console.error('Courses failed', error));
  }, []);

  const show = (value: number | null | undefined) => (value == null ? '—' : value.toLocaleString());
  const has = (value: number | null | undefined) => (value ?? 0) > 0;

  const tiles: { label: string; value: number | null | undefined; to: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { label: 'Students', value: counts?.students, to: '/admin/students', icon: Users },
    { label: 'Colleges', value: counts?.colleges, to: '/admin/organizations', icon: Building2 },
    { label: 'Published courses', value: counts?.courses, to: '/admin/courses', icon: BookOpen },
    { label: 'Course enrolments', value: counts?.enrollments, to: '/admin/reports', icon: GraduationCap },
    { label: 'Questions in bank', value: counts?.questions, to: '/admin/questions', icon: FileQuestion },
    { label: 'Coding problems', value: counts?.codingProblems, to: '/admin/coding/problems', icon: Terminal },
    { label: 'Assessments', value: counts?.assessments, to: '/admin/assessments', icon: GraduationCap },
    { label: 'Assignments', value: counts?.assignments, to: '/admin/assignments', icon: ClipboardList },
  ];

  const attention = [
    { n: counts?.pendingColleges, one: 'college waiting for approval', text: 'colleges waiting for approval', to: '/admin/organizations', cta: 'Review colleges' },
    { n: counts?.unpublishedCourses, one: 'course not published yet', text: 'courses not published yet', to: '/admin/courses/drafts', cta: 'Review drafts' },
    { n: counts?.ungraded, one: 'course submission waiting to be graded', text: 'course submissions waiting to be graded', to: '/admin/submissions', cta: 'Grade submissions' },
  ].filter((item) => has(item.n));

  // The order a new platform is set up in. Each step is done once something exists.
  const steps = [
    { done: has(counts?.colleges), title: 'Add a college', detail: 'Create the college and appoint its admin.', to: '/admin/organizations' },
    { done: has(counts?.students), title: 'Add students', detail: 'The college admin imports students by CSV.', to: '/admin/organizations' },
    { done: has(counts?.questions), title: 'Import questions', detail: 'Add an exam, then import questions by CSV.', to: '/admin/questions' },
    { done: has(counts?.codingProblems), title: 'Add coding problems', detail: 'Use “Add starter problems” or write your own.', to: '/admin/coding/problems' },
    { done: has(counts?.assessments), title: 'Publish a quiz', detail: 'Build an assessment from the question bank.', to: '/admin/assessments' },
    { done: has(counts?.assignments), title: 'Create an assignment', detail: 'Bundle quizzes and coding problems for learners.', to: '/admin/assignments' },
  ];
  const nextStep = steps.find((s) => !s.done);

  return (
    <AppLayout title="Admin Dashboard" isAdmin>
      <div className="max-w-container-max mx-auto px-4 md:px-8 py-8 flex flex-col gap-6 w-full">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl md:text-3xl font-extrabold text-foreground tracking-tight">Platform overview</h1>
            <p className="text-sm text-muted-foreground mt-1">Live counts from your database.</p>
          </div>
          <Link to="/admin/assignments" className="self-start sm:self-auto bg-primary text-primary-foreground hover:brightness-110 px-5 h-11 rounded-xl text-sm font-semibold flex items-center gap-2 shadow-sm">
            Create assignment <ArrowRight className="w-4 h-4" />
          </Link>
        </header>

        {!counts ? <Skeleton className="h-48 w-full rounded-2xl" /> : (
          <>
            <section aria-label="Totals" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {tiles.map(({ label, value, to, icon: Icon }) => (
                <Link key={label} to={to} className={`${CARD} p-4 hover:border-primary/40 transition-colors`}>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Icon className="w-4 h-4" /> {label}</p>
                  <p className="text-2xl font-extrabold text-foreground mt-1">{show(value)}</p>
                </Link>
              ))}
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 flex flex-col gap-6">
                <section className={`${CARD} p-5`}>
                  <h2 className="text-base font-bold text-foreground flex items-center gap-2 mb-3"><AlertCircle className="w-4 h-4 text-primary" /> Needs your attention</h2>
                  {attention.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nothing is waiting on you.</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {attention.map((item) => (
                        <li key={item.text} className="py-3 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm text-foreground"><span className="font-bold">{show(item.n)}</span> {item.n === 1 ? item.one : item.text}</p>
                          <Link to={item.to} className="text-sm font-semibold text-primary hover:underline">{item.cta}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className={`${CARD} p-5`}>
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <h2 className="text-base font-bold text-foreground flex items-center gap-2"><BookOpen className="w-4 h-4 text-primary" /> Most enrolled courses</h2>
                    <Link to="/admin/courses" className="text-sm font-semibold text-primary hover:underline">All courses</Link>
                  </div>
                  {courses.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No courses yet.</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {courses.map((course) => (
                        <li key={course.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                          <span className="text-foreground break-words">{course.title}</span>
                          <span className="text-muted-foreground whitespace-nowrap">
                            {(course.student_count ?? 0).toLocaleString()} enrolled{course.is_published ? '' : ' · draft'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <section className={`${CARD} p-5 h-fit`}>
                <h2 className="text-base font-bold text-foreground mb-1">Setup steps</h2>
                <p className="text-sm text-muted-foreground mb-4">
                  {nextStep ? `Next: ${nextStep.title.toLowerCase()}.` : 'Everything is set up.'}
                </p>
                <ol className="flex flex-col gap-3">
                  {steps.map((step) => (
                    <li key={step.title} className="flex items-start gap-3">
                      {step.done
                        ? <CheckCircle2 aria-label="Done" className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                        : <Circle aria-label="Not done" className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />}
                      <div className="min-w-0">
                        <Link to={step.to} className={`text-sm font-semibold hover:underline ${step.done ? 'text-muted-foreground' : 'text-foreground'}`}>{step.title}</Link>
                        <p className="text-xs text-muted-foreground">{step.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
