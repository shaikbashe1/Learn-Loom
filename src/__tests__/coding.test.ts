import { describe, expect, it } from 'vitest';
import { MIN_TESTS, normalizeOutput, validateProblem, type ProblemInput } from '../../api/_shared/coding';
import starters from '../data/starterProblems.json';

const problem: ProblemInput = {
  title: 'Sum', description: 'Add', input_format: '', output_format: '', difficulty: 'Easy', topic: 'Maths',
  company_tags: [], constraints: [], hints: [], time_limit_ms: 2000, examples: [],
  tests: Array.from({ length: 7 }, (_, i) => ({ input: `${i} 2`, expected: String(i + 2), hidden: i > 0 })),
};

describe('normalizeOutput', () => {
  it('ignores line endings and trailing space but not leading space or inner lines', () => {
    expect(normalizeOutput('a  \r\nb\r\n\r\n')).toBe('a\nb');
    expect(normalizeOutput(' a')).not.toBe('a');
    expect(normalizeOutput('a\n\nb')).not.toBe('a\nb');
  });
});

describe('validateProblem', () => {
  it('accepts a complete problem', () => expect(validateProblem(problem)).toEqual([]));
  it('requires tests with expected output and a sane time limit', () => {
    expect(validateProblem({ ...problem, tests: [] })).not.toHaveLength(0);
    expect(validateProblem({ ...problem, tests: problem.tests.slice(0, 6) })).not.toHaveLength(0);
    expect(validateProblem({ ...problem, tests: problem.tests.map((t) => ({ ...t, hidden: true })) })).not.toHaveLength(0);
    expect(validateProblem({ ...problem, tests: [...problem.tests, { input: '', expected: ' ', hidden: true }] })).not.toHaveLength(0);
    expect(validateProblem({ ...problem, time_limit_ms: 60_000 })).not.toHaveLength(0);
  });
});

describe('starter problems', () => {
  it('are all valid, with hints and enough tests', () => {
    expect(starters.length).toBeGreaterThanOrEqual(10);
    for (const problem of starters as ProblemInput[]) {
      expect(validateProblem(problem), problem.title).toEqual([]);
      expect(problem.tests.length, problem.title).toBeGreaterThanOrEqual(MIN_TESTS);
      expect(problem.hints.length, problem.title).toBeGreaterThanOrEqual(3);
      expect(problem.examples.length, problem.title).toBeGreaterThan(0);
    }
  });
});
