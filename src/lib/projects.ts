import type { Project } from '../types';

/**
 * Share of a project's commits that are mine, as a whole percentage (0–100).
 *
 * The two counts come from separate git queries, so they can disagree (e.g.
 * history rewritten between scans): the result is clamped rather than shown
 * as "140%", and a project with no recorded total counts as fully mine only
 * if I have commits in it.
 */
export function contributionPct(project: Pick<Project, 'myCommits' | 'totalCommits'>): number {
  const mine = Number.isFinite(project.myCommits) ? Math.max(0, project.myCommits) : 0;
  const total = Number.isFinite(project.totalCommits) ? Math.max(0, project.totalCommits) : 0;
  if (total === 0) return mine > 0 ? 100 : 0;
  return Math.min(100, Math.round((mine / total) * 100));
}
