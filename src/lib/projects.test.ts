import { describe, test, expect } from 'vitest';
import { contributionPct } from './projects';

describe('contributionPct', () => {
  test('rounds to a whole percentage', () => {
    expect(contributionPct({ myCommits: 230, totalCommits: 573 })).toBe(40);
    expect(contributionPct({ myCommits: 3, totalCommits: 3 })).toBe(100);
    expect(contributionPct({ myCommits: 0, totalCommits: 50 })).toBe(0);
  });

  test('never exceeds 100% when the counts disagree', () => {
    expect(contributionPct({ myCommits: 70, totalCommits: 50 })).toBe(100);
  });

  test('a project with no recorded total is 100% only if it has my commits', () => {
    expect(contributionPct({ myCommits: 5, totalCommits: 0 })).toBe(100);
    expect(contributionPct({ myCommits: 0, totalCommits: 0 })).toBe(0);
  });

  test('never returns NaN or a negative number', () => {
    expect(contributionPct({ myCommits: NaN, totalCommits: 10 })).toBe(0);
    expect(contributionPct({ myCommits: -4, totalCommits: 10 })).toBe(0);
    expect(contributionPct({ myCommits: 4, totalCommits: NaN })).toBe(100);
  });
});
