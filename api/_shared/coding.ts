// Languages, problem validation and output comparison. Pure code shared by the
// browser and the server.

export const LANGUAGES = {
  c: { label: 'C', piston: 'c', file: 'main.c', starter: '#include <stdio.h>\n\nint main(void) {\n    // Read from standard input, print to standard output\n    return 0;\n}\n' },
  cpp: { label: 'C++', piston: 'c++', file: 'main.cpp', starter: '#include <iostream>\nusing namespace std;\n\nint main() {\n    // Read from cin, print to cout\n    return 0;\n}\n' },
  java: { label: 'Java', piston: 'java', file: 'Main.java', starter: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // Read from System.in, print to System.out\n    }\n}\n' },
  python: { label: 'Python', piston: 'python', file: 'main.py', starter: '# Read from standard input, print to standard output\n' },
  javascript: { label: 'JavaScript', piston: 'javascript', file: 'main.js', starter: "const input = require('fs').readFileSync(0, 'utf8');\n// Print the answer with console.log\n" },
} as const;

export type Language = keyof typeof LANGUAGES;

/** Stored values stay as they were; these are the names shown to learners. */
export const LEVELS: Record<string, string> = { Easy: 'Beginner', Medium: 'Intermediate', Hard: 'Advanced' };

/** Fewer tests than this let wrong solutions pass by luck. */
export const MIN_TESTS = 7;
export const MAX_TESTS = 20;
export const MAX_CODE_BYTES = 64 * 1024;
const MAX_TEST_BYTES = 20_000;

export interface Example { input: string; output: string; explanation: string }
export interface TestCase { input: string; expected: string; hidden: boolean }

export interface ProblemInput {
  title: string;
  description: string;
  input_format: string;
  output_format: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  topic: string;
  company_tags: string[];
  constraints: string[];
  /** Suggestions shown to learners on the Hints tab. */
  hints: string[];
  time_limit_ms: number;
  examples: Example[];
  tests: TestCase[];
}

/** Judges compare output ignoring line-ending style and trailing white space. */
export function normalizeOutput(text: string): string {
  return text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n+$/, '');
}

export function validateProblem(p: ProblemInput): string[] {
  const errors: string[] = [];
  if (!p.title.trim() || p.title.length > 200) errors.push('A title of up to 200 characters is required');
  if (!p.description.trim()) errors.push('A description is required');
  if (!['Easy', 'Medium', 'Hard'].includes(p.difficulty)) errors.push('Choose a level');
  if (!p.topic.trim()) errors.push('A topic is required');
  if (!(Number.isInteger(p.time_limit_ms) && p.time_limit_ms >= 100 && p.time_limit_ms <= 10_000)) {
    errors.push('Time limit must be 100 to 10000 ms');
  }
  if (p.tests.length < MIN_TESTS || p.tests.length > MAX_TESTS) errors.push(`Add ${MIN_TESTS} to ${MAX_TESTS} test cases`);
  if (!p.tests.some((t) => !t.hidden)) errors.push('Leave at least one test case visible as an example');
  if (p.tests.some((t) => !t.expected.trim())) errors.push('Every test case needs an expected output');
  if (p.tests.some((t) => t.input.length + t.expected.length > MAX_TEST_BYTES)) errors.push('A test case is too large');
  return errors;
}

export const slugify = (title: string) =>
  title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
