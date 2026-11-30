import { describe, expect, it } from 'vitest';
import { normalizeOutput, validateProblem, type ProblemInput } from '../../api/_shared/coding';

const problem: ProblemInput = {
  title: 'Sum', description: 'Add', input_format: '', output_format: '', difficulty: 'Easy', topic: 'Maths',
  company_tags: [], constraints: [], time_limit_ms: 2000, examples: [], tests: [{ input: '1 2', expected: '3', hidden: false }],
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
    expect(validateProblem({ ...problem, tests: [{ input: '', expected: ' ', hidden: true }] })).not.toHaveLength(0);
    expect(validateProblem({ ...problem, time_limit_ms: 60_000 })).not.toHaveLength(0);
  });
});
