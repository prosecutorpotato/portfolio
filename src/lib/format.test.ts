import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import { formatDateRange, formatMonthYear, formatMonthYearLong, formatDate, parseDate, relativeTime } from './format';

describe('formatMonthYear', () => {
  test('formats ISO date as "Mon YYYY"', () => {
    expect(formatMonthYear('2025-01-01')).toMatch(/Jan.*2025/);
  });

  test('handles mid-month dates', () => {
    expect(formatMonthYear('2024-06-15')).toMatch(/Jun.*2024/);
  });

  test('handles December', () => {
    expect(formatMonthYear('2023-12-01')).toMatch(/Dec.*2023/);
  });
});

describe('formatDateRange', () => {
  test('formats start — Present when end is null', () => {
    const result = formatDateRange('2022-10-01', null);
    expect(result).toContain('Present');
    expect(result).toContain('—');
  });

  test('formats both dates when end is provided', () => {
    const result = formatDateRange('2020-02-01', '2021-05-01');
    expect(result).toContain('Feb');
    expect(result).toContain('May');
    expect(result).toContain('—');
  });

  test('handles same month in both fields', () => {
    const result = formatDateRange('2025-03-01', '2025-03-15');
    // Both should show the same month/year
    expect(result).toMatch(/Mar.*2025.*—.*Mar.*2025/);
  });
});

describe('formatDate', () => {
  test('formats ISO date with day, month, year', () => {
    const result = formatDate('2026-07-11');
    expect(result).toContain('2026');
    expect(result).toContain('Jul');
    expect(result).toContain('11');
  });
});

describe('relativeTime', () => {
  test('returns "Xd ago" for recent dates', () => {
    const recent = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const result = relativeTime(recent);
    expect(result).toContain('d ago');
  });

  test('returns "Xmo ago" for dates 30-365 days ago', () => {
    const monthsAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const result = relativeTime(monthsAgo);
    expect(result).toContain('mo ago');
  });

  test('returns "Xyr ago" for dates over a year ago', () => {
    const yearsAgo = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const result = relativeTime(yearsAgo);
    expect(result).toContain('yr ago');
  });

  test('uses whole calendar days and exact boundaries', () => {
    const now = new Date(2026, 6, 15, 23, 30); // 15 Jul 2026, late evening
    expect(relativeTime('2026-07-15', now)).toBe('today');
    expect(relativeTime('2026-07-14', now)).toBe('1d ago');
    expect(relativeTime('2026-06-16', now)).toBe('29d ago');
    expect(relativeTime('2026-06-15', now)).toBe('1mo ago');
    expect(relativeTime('2025-07-16', now)).toBe('11mo ago'); // 364 days: not "12mo ago"
    expect(relativeTime('2025-07-15', now)).toBe('1yr ago');
    expect(relativeTime('2023-07-15', now)).toBe('3yr ago');
  });

  test('does not depend on the time of day', () => {
    expect(relativeTime('2026-07-10', new Date(2026, 6, 15, 0, 1))).toBe('5d ago');
    expect(relativeTime('2026-07-10', new Date(2026, 6, 15, 23, 59))).toBe('5d ago');
  });

  test('never reports a negative age for a future date', () => {
    expect(relativeTime('2026-08-01', new Date(2026, 6, 15))).toBe('today');
  });

  test('returns the raw value for something that is not a date', () => {
    expect(relativeTime('not-a-date')).toBe('not-a-date');
  });
});

describe('parseDate', () => {
  test('parses YYYY-MM-DD as that calendar day in local time', () => {
    const d = parseDate('2025-01-01')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2025, 0, 1, 0]);
  });

  test('accepts full ISO timestamps', () => {
    expect(parseDate('2025-03-04T05:06:07Z')?.getTime()).toBe(Date.UTC(2025, 2, 4, 5, 6, 7));
  });

  test('returns null for invalid input', () => {
    expect(parseDate('')).toBeNull();
    expect(parseDate('soon')).toBeNull();
  });
});

describe('malformed dates', () => {
  test('formatters show the raw value instead of "Invalid Date"', () => {
    expect(formatMonthYear('TBC')).toBe('TBC');
    expect(formatDate('')).toBe('');
    expect(formatDateRange('2020-02-01', 'TBC')).toMatch(/Feb.*2020 — TBC/);
  });
});

// Dates must read the same wherever the visitor is. Before the fix, any
// timezone behind UTC showed the previous day — and for dates on the 1st,
// the previous month.
describe.each([
  'America/Los_Angeles', // UTC-8
  'Pacific/Honolulu',    // UTC-10
  'UTC',
  'Australia/Adelaide',  // UTC+9:30 / +10:30
  'Pacific/Kiritimati',  // UTC+14
])('timezone independence (%s)', (tz) => {
  let originalTz: string | undefined;
  beforeAll(() => {
    originalTz = process.env.TZ;
    process.env.TZ = tz;
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  test('the test is really running in this timezone', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz);
  });

  test('first-of-month dates keep their month and year', () => {
    expect(formatMonthYear('2025-01-01')).toMatch(/^Jan.*2025$/);
    expect(formatMonthYear('2022-10-01')).toMatch(/^Oct.*2022$/);
    expect(formatMonthYearLong('2025-01-01')).toMatch(/^January.*2025$/);
    expect(formatDateRange('2018-08-01', '2020-02-01')).toMatch(/^Aug.*2018 — Feb.*2020$/);
  });

  test('full dates keep their day', () => {
    expect(formatDate('2026-07-11')).toMatch(/^11 Jul.* 2026$/);
    expect(formatDate('2026-01-01')).toMatch(/^1 Jan.* 2026$/);
  });

  test('relative time counts calendar days', () => {
    expect(relativeTime('2026-07-10', new Date(2026, 6, 15, 12))).toBe('5d ago');
  });
});
