/**
 * Shared date formatting utilities.
 *
 * Extracted from Experience.tsx and ResumePrint.tsx to concentrate
 * date-presentation logic in one module. The interface covers range
 * formatting (for roles/education), absolute dates (for project details),
 * and relative time (for project cards).
 *
 * All profile dates are calendar dates stored as `YYYY-MM-DD`. They are
 * parsed as local dates on purpose: `new Date('2025-01-01')` means midnight
 * UTC, which is still 31 December for anyone west of Greenwich — so a role
 * starting "Jan 2025" was shown as "Dec 2024" to visitors in the Americas.
 */

const LOCALE = 'en-AU';
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse a profile date. `YYYY-MM-DD` becomes that calendar day in local time;
 * anything else is handed to `Date`. Returns null if it is not a date at all.
 */
export function parseDate(dateStr: string): Date | null {
  const match = ISO_DATE.exec(dateStr.trim());
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(dateStr);
  return Number.isNaN(date.getTime()) ? null : date;
}

function format(dateStr: string, options: Intl.DateTimeFormatOptions): string {
  const date = parseDate(dateStr);
  // Show the raw value rather than "Invalid Date" if the data is malformed.
  return date ? date.toLocaleDateString(LOCALE, options) : dateStr;
}

export function formatDateRange(start: string, end: string | null): string {
  return `${formatMonthYear(start)} — ${end ? formatMonthYear(end) : 'Present'}`;
}

/** e.g. "Jan 2025" */
export function formatMonthYear(dateStr: string): string {
  return format(dateStr, { year: 'numeric', month: 'short' });
}

/** e.g. "January 2025" */
export function formatMonthYearLong(dateStr: string): string {
  return format(dateStr, { year: 'numeric', month: 'long' });
}

/** e.g. "11 Jul 2026" */
export function formatDate(dateStr: string): string {
  return format(dateStr, { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * Compact "how long ago" label: "today", "5d ago", "3mo ago", "2yr ago".
 * Counts whole calendar days, so the result does not change with the time of
 * day, and never reports a negative age or "12mo ago".
 */
export function relativeTime(dateStr: string, now: Date = new Date()): string {
  const date = parseDate(dateStr);
  if (!date) return dateStr;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Round: a daylight-saving change makes one "day" 23 or 25 hours long.
  const diffDays = Math.round((today.getTime() - day.getTime()) / MS_PER_DAY);

  if (diffDays <= 0) return 'today';
  if (diffDays < 30) return `${diffDays}d ago`;
  if (diffDays < 365) return `${Math.min(Math.floor(diffDays / 30), 11)}mo ago`;
  return `${Math.floor(diffDays / 365)}yr ago`;
}
