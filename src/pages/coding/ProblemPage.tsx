import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { AppLayout } from '@/components/layouts/AppLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { db } from '@/db/firebase';
import { runCode, submitCode } from '@/services/codeRunner';
import { LANGUAGES, LEVELS, type Language } from '../../../api/_shared/coding';
import { collection, doc, getDoc, getDocs, query, where, limit } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import Editor from '@monaco-editor/react';
import { 
  Play, Terminal, CheckCircle2, XCircle, ArrowLeft,
  Code2, Clock, Lightbulb, Loader2
} from 'lucide-react';
import type { DBCodingProblem } from '@/types/types';
import ReactMarkdown from 'react-markdown';

type Problem = DBCodingProblem & {
  input_format?: string;
  output_format?: string;
  examples?: { input: string; output: string }[];
};

const starterFor = (problem: Problem | null, language: Language) =>
  problem?.starter_code?.[language] ?? LANGUAGES[language].starter;

export default function ProblemPage() {
  const { id } = useParams<{ id: string }>(); // A slug, or a document id from older links
  const navigate = useNavigate();
  const { user } = useAuth();
  
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loading, setLoading] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  
  const [language, setLanguage] = useState<Language>('python');
  const [stdin, setStdin] = useState('');
  const [code, setCode] = useState('');
  
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [output, setOutput] = useState<{ status: string; stdout: string; time?: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'description' | 'hints'>('description');
  useEffect(() => {
    const fetchProblem = async () => {
      try {
        if (!id) return;
        const bySlug = await getDocs(query(collection(db, 'coding_problems'), where('slug', '==', id), limit(1)));
        // Daily challenge, contests, roadmaps and submissions link by document id.
        const probDoc = bySlug.empty ? await getDoc(doc(db, 'coding_problems', id)) : bySlug.docs[0];

        if (!probDoc.exists()) {
          toast.error('Problem not found');
          navigate('/coding/practice');
          return;
        }
        
        const probData = { id: probDoc.id, ...probDoc.data() } as any;
        
        // Safely parse JSONB fields if they came back as strings
        let parsedTags = probData.company_tags;
        if (typeof parsedTags === 'string') {
          try { parsedTags = JSON.parse(parsedTags); } catch(e) { parsedTags = []; }
        }
        let parsedConstraints = probData.constraints;
        if (typeof parsedConstraints === 'string') {
          try { parsedConstraints = JSON.parse(parsedConstraints); } catch(e) { parsedConstraints = []; }
        }
        let parsedStarter = probData.starter_code;
        if (typeof parsedStarter === 'string') {
          try { parsedStarter = JSON.parse(parsedStarter); } catch(e) { parsedStarter = {}; }
        }
        
        const safeProbData = {
          ...probData,
          company_tags: Array.isArray(parsedTags) ? parsedTags : [],
          constraints: Array.isArray(parsedConstraints) ? parsedConstraints : [],
          starter_code: typeof parsedStarter === 'object' && parsedStarter !== null ? parsedStarter : {},
        } as Problem;

        setProblem(safeProbData);
        
        setStdin(probData.examples?.[0]?.input ?? '');
        setCode(localStorage.getItem(`draft_code_${user?.uid}_${id}_python`) ?? starterFor(safeProbData, 'python'));
      } catch (err: any) {
        setRenderError(err.message || 'Failed to load problem');
      } finally {
        setLoading(false);
      }
    };
    
    fetchProblem();
  }, [id, navigate, user?.uid]);

  const handleLanguageChange = (lang: Language) => {
    setLanguage(lang);
    setCode(localStorage.getItem(`draft_code_${user?.uid}_${id}_${lang}`) ?? starterFor(problem, lang));
  };

  // Code runs and is judged on the server; the browser only displays the result.
  const executeCode = async (isSubmit: boolean = false) => {
    if (!problem || !code.trim()) return;
    if (isSubmit) setIsSubmitting(true);
    else setIsRunning(true);
    setOutput(null);
    const time = (ms: number | null) => (ms === null ? undefined : `${ms}ms`);

    try {
      if (isSubmit) {
        const r = await submitCode(problem.id, language, code);
        const f = r.failure;
        const detail = !f ? ''
          : f.hidden ? `\nFailed on hidden test ${f.test}.`
            : `\nTest ${f.test}${f.input ? `\nInput:\n${f.input}` : ''}${f.expected ? `\nExpected:\n${f.expected}` : ''}\nOutput:\n${f.output ?? ''}`;
        setOutput({ status: r.status, stdout: `Passed ${r.passed} of ${r.total} test cases.${detail}`, time: time(r.timeMs) });
        if (r.status === 'Accepted') toast.success('Solution accepted');
        else toast.error(r.status);
      } else {
        const r = await runCode(problem.id, language, code, stdin);
        setOutput({ status: r.status, stdout: r.output || '(no output)', time: time(r.timeMs) });
      }
    } catch (error) {
      setOutput({ status: 'Error', stdout: (error as Error).message });
    } finally {
      setIsRunning(false);
      setIsSubmitting(false);
    }
  };

  if (renderError) {
    return (
      <AppLayout title="Error">
        <div className="flex h-[50vh] flex-col items-center justify-center space-y-4">
          <XCircle className="w-12 h-12 text-destructive" />
          <h2 className="text-xl font-bold">Failed to load problem</h2>
          <p className="text-muted-foreground">{renderError}</p>
          <Button onClick={() => navigate('/coding/practice')}>Go Back</Button>
        </div>
      </AppLayout>
    );
  }

  if (loading || !problem) {
    return (
      <AppLayout title="Loading Problem...">
        <div className="flex h-screen items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title={problem?.title || "Problem"} fullWidth noFooter>
      <div className="flex flex-col h-[calc(100vh-64px)] w-full bg-background overflow-hidden">
        
        {/* Top Navbar */}
        <div className="flex items-center justify-between px-4 py-2 bg-surface border-b border-outline-variant h-14 shrink-0 shadow-sm z-10">
          <div className="flex items-center gap-4">
            <Link to="/coding/practice" className="text-on-surface-variant hover:text-primary transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <h1 className="font-heading font-semibold text-on-surface flex items-center gap-2">
              <Code2 className="w-5 h-5 text-primary" />
              {problem?.title || "Untitled Problem"}
            </h1>
            <span className={`px-2 py-0.5 rounded text-xs font-bold ${
              problem?.difficulty === 'Easy' ? 'bg-green-500/10 text-green-500' :
              problem?.difficulty === 'Medium' ? 'bg-yellow-500/10 text-yellow-600' :
              'bg-red-500/10 text-red-500'
            }`}>
              {LEVELS[problem?.difficulty] ?? problem?.difficulty}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => executeCode(false)} 
              disabled={isRunning || isSubmitting}
            >
              {isRunning ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Play className="w-4 h-4 mr-2" />}
              Run Code
            </Button>
            <Button 
              variant="default" 
              size="sm" 
              onClick={() => executeCode(true)}
              disabled={isRunning || isSubmitting}
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Submit
            </Button>
          </div>
        </div>

        {/* Split Workspace */}
        <div className="flex flex-col lg:flex-row flex-1 overflow-y-auto lg:overflow-hidden">
          
          {/* Left Pane: Problem Description */}
          <div className="w-full lg:w-1/2 shrink-0 h-[60vh] lg:h-auto flex flex-col border-b lg:border-r border-outline-variant bg-surface overflow-hidden">
            <div className="flex border-b border-outline-variant bg-surface-container-lowest shrink-0">
              <button 
                onClick={() => setActiveTab('description')}
                className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === 'description' ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Description
              </button>
              <button 
                onClick={() => setActiveTab('hints')}
                className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
                  activeTab === 'hints' ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Lightbulb className="w-4 h-4 text-tertiary" />
                Hints
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
              {activeTab === 'description' && (
                <div className="prose prose-sm dark:prose-invert max-w-none prose-pre:bg-surface-container prose-pre:border prose-pre:border-outline-variant">
                  <ReactMarkdown>{problem?.description || "No description provided."}</ReactMarkdown>

                  {problem.input_format && (<><h4>Input</h4><p className="whitespace-pre-wrap">{problem.input_format}</p></>)}
                  {problem.output_format && (<><h4>Output</h4><p className="whitespace-pre-wrap">{problem.output_format}</p></>)}
                  {problem.examples?.map((example, i) => (
                    <div key={`${example.input}-${example.output}`}>
                      <h4>Example {i + 1}</h4>
                      <p>Input</p><pre>{example.input}</pre>
                      <p>Output</p><pre>{example.output}</pre>
                    </div>
                  ))}
                  
                  {Array.isArray(problem?.company_tags) && problem.company_tags.length > 0 && (
                    <div className="mt-8 pt-6 border-t border-outline-variant">
                      <h4 className="text-sm font-bold text-on-surface-variant uppercase tracking-wider mb-3">Companies</h4>
                      <div className="flex gap-2 flex-wrap">
                        {problem.company_tags.map(tag => (
                          <Badge key={tag} variant="secondary">{tag}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {Array.isArray(problem?.constraints) && problem.constraints.length > 0 && (
                    <div className="mt-6">
                      <h4 className="text-sm font-bold text-on-surface-variant uppercase tracking-wider mb-3">Constraints</h4>
                      <ul className="space-y-1">
                        {problem.constraints.map((c, i) => (
                          <li key={i} className="text-sm font-mono bg-surface-container px-2 py-1 rounded-md inline-block mr-2 mb-2">
                            {c}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'hints' && (
                Array.isArray(problem.hints) && problem.hints.length ? (
                  <ol className="list-decimal pl-5 space-y-2 text-sm text-on-surface">
                    {problem.hints.map((hint) => <li key={hint}>{hint}</li>)}
                  </ol>
                ) : <p className="text-sm text-on-surface-variant">This problem has no hints.</p>
              )}
            </div>
          </div>

          {/* Right Pane: Code Editor & Console */}
          <div className="w-full lg:w-1/2 shrink-0 h-[80vh] lg:h-auto flex flex-col bg-[#1e1e1e] overflow-hidden">
            {/* Editor Toolbar */}
            <div className="flex items-center justify-between px-4 py-2 bg-[#2d2d2d] border-b border-[#3d3d3d] h-12 shrink-0">
              <select
                value={language}
                onChange={(e) => handleLanguageChange(e.target.value as Language)}
                aria-label="Language"
                className="bg-[#1e1e1e] text-white border border-[#3d3d3d] rounded px-2 py-1 text-sm font-mono outline-none focus:ring-1 focus:ring-primary"
              >
                {Object.entries(LANGUAGES).map(([key, val]) => (
                  <option key={key} value={key}>{val.label}</option>
                ))}
              </select>
              
              <div className="flex items-center gap-3 text-xs text-gray-400 font-mono">
                <span><Clock className="w-3 h-3 inline mr-1" /> {problem?.time_limit_ms || 1000}ms</span>
              </div>
            </div>

            {/* Monaco Editor */}
            <div className="flex-1 relative">
              <Editor
                height="100%"
                language={language}
                theme="vs-dark"
                value={code}
                onChange={(val) => {
                  setCode(val || '');
                  if (user && id) {
                    localStorage.setItem(`draft_code_${user.uid}_${id}_${language}`, val || '');
                  }
                }}
                options={{
                  minimap: { enabled: false },
                  fontSize: 14,
                  lineHeight: 24,
                  padding: { top: 16, bottom: 16 },
                  scrollBeyondLastLine: false,
                  smoothScrolling: true,
                  cursorBlinking: "smooth",
                }}
              />
            </div>

            <label className="px-4 py-2 bg-[#1e1e1e] border-t border-[#3d3d3d] text-xs text-gray-400 flex flex-col gap-1">
              Input used by Run Code
              <textarea
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                rows={2}
                className="bg-[#121212] text-gray-200 font-mono rounded border border-[#3d3d3d] p-2 resize-y"
              />
            </label>

            {/* Output Console */}
            <div className={`border-t border-[#3d3d3d] bg-[#1e1e1e] transition-all duration-300 flex flex-col ${output ? 'h-64' : 'h-12'}`}>
              <div 
                className="px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-white/5"
                onClick={() => !output && setOutput({ status: 'Idle', stdout: 'Ready to run code.' })}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-gray-300">
                  <Terminal className="w-4 h-4" />
                  Console {output && <span className={`ml-2 px-2 py-0.5 rounded text-xs ${
                    output.status === 'Accepted' ? 'bg-green-500/20 text-green-400' : 
                    output.status === 'Idle' || output.status === 'Finished' ? 'bg-gray-500/20 text-gray-400' :
                    'bg-red-500/20 text-red-400'
                  }`}>{output.status}</span>}
                </div>
                {output && (
                  <button onClick={(e) => { e.stopPropagation(); setOutput(null); }} className="text-gray-500 hover:text-white">
                    Close
                  </button>
                )}
              </div>
              
              {output && (
                <div className="flex-1 overflow-y-auto p-4 bg-[#121212] font-mono text-sm">
                  <div className={`whitespace-pre-wrap break-words ${
                    output.status === 'Accepted' ? 'text-green-400'
                      : output.status === 'Idle' || output.status === 'Finished' ? 'text-gray-300' : 'text-red-400'
                  }`}>{output.stdout}</div>
                  {output.time && (
                    <div className="mt-4 pt-4 border-t border-white/10 text-gray-400 text-xs">
                      Runtime: <span className="text-white font-bold">{output.time}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
            
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
