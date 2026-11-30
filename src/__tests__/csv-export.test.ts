import { describe, expect, it } from 'vitest';
import { toCsv } from '@/services/analytics';
import { parseCsv } from '../../api/_shared/student-import';

describe('toCsv', () => {
  it('round-trips commas and quotes and leaves numbers alone', () => {
    expect(parseCsv(toCsv([['a,b', 'say "x"', -3, null]]))).toEqual([['a,b', 'say "x"', '-3', '']]);
  });
  it('defuses spreadsheet formulas in text', () => {
    for (const bad of ['=1+1', '+x', '-x', '@x']) expect(parseCsv(toCsv([[bad]]))[0][0]).toBe(`'${bad}`);
  });
});
