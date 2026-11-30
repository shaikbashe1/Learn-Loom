import { describe, expect, it } from 'vitest';
import { applyTaxonomy, parseQuestionCsv, questionId, validateQuestion } from '@/lib/question-import';

const HEADER = 'question,optionA,optionB,optionC,optionD,answer,subject,topic,difficulty,explanation';
const base = { question: 'Q?', optionA: 'x', optionB: 'y', answer: 'A', subject: 'Maths', topic: 'Calculus', difficulty: 'easy' };

describe('validateQuestion', () => {
  it('accepts an MCQ and applies defaults', () => {
    expect(validateQuestion(base).value).toMatchObject({ type: 'MCQ', answer: [0], difficulty: 'EASY', marks: 1, negativeMarks: 0 });
  });
  it('handles the other types', () => {
    expect(validateQuestion({ ...base, type: 'msq', answer: 'B|A' }).value?.answer).toEqual([0, 1]);
    const none = { ...base, optionA: '', optionB: '' };
    expect(validateQuestion({ ...none, type: 'numerical', answer: '-2.5' }).value?.answer).toEqual([-2.5]);
    expect(validateQuestion({ ...none, type: 'true/false', answer: 'false' }).value?.answer).toEqual([1]);
  });
  it('rejects bad answers, options and fields', () => {
    const bad = [
      { answer: 'C' }, { answer: 'A|B' }, { answer: 'E' }, { optionB: '' }, { optionB: 'X' },
      { optionB: '', optionC: 'z' }, { difficulty: 'tough' }, { type: 'CODING' }, { marks: '-1' }, { topic: '' },
      { type: 'NUMERICAL', optionA: '', optionB: '', answer: 'abc' },
    ];
    for (const change of bad) expect(validateQuestion({ ...base, ...change }).errors, JSON.stringify(change)).not.toHaveLength(0);
  });
});

describe('parseQuestionCsv', () => {
  it('requires the headers and rejects unknown ones', () => {
    expect(parseQuestionCsv('question,answer\nq,A').fileError).toContain('optionA');
    expect(parseQuestionCsv(`${HEADER},negativemark\n`).fileError).toContain('negativemark');
  });
  it('catches an unquoted comma', () => {
    const { rows } = parseQuestionCsv(`${HEADER}\nWhat is 1,000?,1,2,,,A,Maths,Calculus,EASY,why`);
    expect(rows[0].value).toBeNull();
    expect(rows[0].errors.join()).toContain('too many cells');
  });
});

describe('questionId', () => {
  it('ignores case, spacing and option order', async () => {
    const a = await questionId({ type: 'MCQ', question: 'What  is it?', options: ['One', 'Two'] });
    expect(await questionId({ type: 'MCQ', question: 'what is it?', options: ['two', 'one'] })).toBe(a);
    expect(await questionId({ type: 'MCQ', question: 'what is it?', options: ['two', 'three'] })).not.toBe(a);
  });
});

describe('applyTaxonomy', () => {
  const value = validateQuestion({ ...base, subject: 'maths', topic: 'CALCULUS' }).value!;
  const subjects = [{ name: 'Maths', topics: ['Calculus'] }];
  it('adopts the exam spelling', () => {
    expect(applyTaxonomy(value, subjects, false).value).toMatchObject({ subject: 'Maths', topic: 'Calculus' });
  });
  it('rejects or collects unknown names without mutating the input', () => {
    expect(applyTaxonomy({ ...value, topic: 'Vectors' }, subjects, false).error).toContain('Vectors');
    expect(applyTaxonomy({ ...value, topic: 'Vectors' }, subjects, true).subjects[0].topics).toEqual(['Calculus', 'Vectors']);
    expect(subjects[0].topics).toEqual(['Calculus']);
  });
});
