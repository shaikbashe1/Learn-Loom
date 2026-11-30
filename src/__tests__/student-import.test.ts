import { describe, expect, it } from 'vitest';
import { parseCsv, parseMemberCsv } from '../../api/_shared/student-import';

const HEADER = 'name,email,rollNumber,branch,year,section';

describe('parseCsv', () => {
  it('handles BOM, quotes, commas, doubled quotes and CRLF', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });
  it('rejects an unclosed quote', () => expect(() => parseCsv('a\n"b')).toThrow());
});

describe('parseMemberCsv', () => {
  it('reports missing columns', () => {
    expect(parseMemberCsv('name,email\nA,a@x.test').fileError).toContain('rollNumber');
  });
  it('normalizes valid rows and accepts columns in any order', () => {
    const { rows } = parseMemberCsv('section,year,branch,rollNumber,email,name\na,3,IT,21it01,A@X.test,Asha');
    expect(rows[0].value).toEqual({ name: 'Asha', email: 'a@x.test', rollNumber: '21IT01', branch: 'IT', year: 3, section: 'A' });
  });
  it('flags invalid values and duplicates within the file', () => {
    const { rows } = parseMemberCsv([HEADER,
      'A,a@x.test,R1,IT,3,A', 'B,A@x.test,R2,IT,3,A', 'C,c@x.test,r1,IT,3,A', 'D,bad,R4,IT,9,A', ',e@x.test,R5,IT,1,A', '',
    ].join('\n'));
    expect(rows).toHaveLength(5);
    expect(rows[0].value).not.toBeNull();
    expect(rows[1].errors).toContain('duplicate email in this file');
    expect(rows[2].errors).toContain('duplicate rollNumber in this file');
    expect(rows[3].errors.join()).toMatch(/email is not valid.*year/);
    expect(rows[4].errors).toContain('name is required');
  });
});
