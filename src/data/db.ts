import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type {
  Role,
  TimelineEvent,
  Tool,
  Skill,
  Education,
  Award,
  Project,
  ContributionRole,
  GraphNodeData,
  GraphLinkData,
  CommitTagData,
  GraphData,
  ProfileData,
} from '../types';
import { log } from '../lib/logger';

let db: Database | null = null;
let SQL: SqlJsStatic | null = null;
/** The in-flight (or completed) initialisation, shared by concurrent callers. */
let initPromise: Promise<Database> | null = null;

// Earlier versions of the site cached the whole database in localStorage under
// these keys. The cache was never read (it was cleared before every load) and
// every visit paid to export, base64-encode and store the database — and with
// a database over ~3.5 MB the write simply failed on quota. The browser's HTTP
// cache already handles repeat visits, so the cache is gone; these keys are
// only removed, to give returning visitors their storage back.
const LEGACY_STORAGE_KEYS = [
  'kenji-profile-db-v6',
  'kenji-profile-db-v5',
  'kenji-profile-db-v4',
  'kenji-profile-db-v3',
  'kenji-profile-db-v2',
  'kenji-profile-db',
];

/**
 * Remove database copies left in localStorage by earlier versions of the site.
 *
 * Never throws: localStorage access itself raises a SecurityError when the
 * browser blocks site data (e.g. Safari with cookies disabled), and that must
 * not stop the site from loading.
 */
export function clearStaleStorageKeys(): void {
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch (e) {
    log.debug('DB', 'localStorage unavailable — nothing to clean up', e);
  }
}

type Row = Record<string, unknown>;
type SqlParam = string | number | null;

function queryAll(sql: string, params: SqlParam[] = []): Row[] {
  const stmt = getDb().prepare(sql);
  try {
    stmt.bind(params);
    const results: Row[] = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject() as Row);
    }
    return results;
  } finally {
    // Always release the statement, including when step() throws.
    stmt.free();
  }
}

/**
 * Verify that a database has all required tables AND that they're queryable.
 * Checking sqlite_master alone isn't enough — a corrupted or partial database
 * can have table entries but fail on actual SELECT.
 */
function verifyDatabase(database: Database): boolean {
  const required = ['roles', 'timeline_events', 'tools', 'skills', 'education', 'awards', 'projects', 'tag_summary', 'graph_nodes', 'graph_links', 'graph_stats'];
  for (const table of required) {
    try {
      const result = database.exec(`SELECT COUNT(*) FROM ${table} LIMIT 1`);
      if (result.length === 0) {
        log.error('DB', `Verification failed: "${table}" returned no result set`);
        return false;
      }
      const count = result[0].values[0][0];
      log.debug('DB', `  ✓ ${table}: ${count} rows`);
    } catch (e) {
      log.error('DB', `Verification failed on "${table}": ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  return true;
}

/**
 * Initialise the in-browser SQLite database.
 *
 * Architecture: Prisma is used at build time (in the portfolio-backend repo) to
 * define the schema and seed all profile data. The resulting `.db` file is
 * committed to `public/` and loaded at runtime via sql.js (SQLite compiled to
 * WASM). The database is read-only at runtime; nothing is written back.
 *
 * Concurrent calls share one initialisation (React StrictMode mounts effects
 * twice in development, which used to download and open the database twice).
 * A failed initialisation is not remembered, so the next call starts fresh.
 */
export function initDatabase(): Promise<Database> {
  if (db) {
    log.debug('DB', 'Database already initialized, reusing');
    return Promise.resolve(db);
  }
  if (!initPromise) {
    const attempt = openDatabase();
    initPromise = attempt;
    attempt.then(
      (opened) => {
        // Ignore a result that resetDatabase() has already superseded.
        if (initPromise === attempt) {
          db = opened;
        } else {
          try {
            opened.close();
          } catch (e) {
            log.warn('DB', 'Error closing a superseded database (ignored)', e);
          }
        }
      },
      () => {
        if (initPromise === attempt) initPromise = null;
      },
    );
  }
  return initPromise;
}

/**
 * Discard the loaded database so the next load fetches and opens it again.
 * Used by the error screen's "Try again": without this, a database that
 * opened but then failed in a query would be reused forever.
 */
export function resetDatabase(): void {
  if (db) {
    try {
      db.close();
    } catch (e) {
      log.warn('DB', 'Error closing database during reset (ignored)', e);
    }
  }
  db = null;
  initPromise = null;
}

async function openDatabase(): Promise<Database> {
  // ── Step 1: Load sql.js WASM ────────────────────────────
  const baseUrl = import.meta.env.BASE_URL;
  if (!SQL) {
    log.info('DB', `Initializing sql.js (loading WASM from ${baseUrl}sql-wasm.wasm)…`);
    try {
      SQL = await initSqlJs({
        locateFile: () => `${baseUrl}sql-wasm.wasm`,
      });
      log.info('DB', 'sql.js WASM loaded successfully');
    } catch (e) {
      log.error('DB', 'Failed to load sql.js WASM', e);
      throw new Error(`Failed to load SQLite WASM engine. The ${baseUrl}sql-wasm.wasm file may be missing or corrupted.`);
    }
  }

  // ── Step 2: Fetch profile.db ────────────────────────────
  log.info('FETCH', `Fetching ${baseUrl}profile.db…`);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}profile.db`);
  } catch (e) {
    log.error('FETCH', `Network error fetching ${baseUrl}profile.db`, e);
    throw new Error('Network error while fetching the database file.');
  }

  if (!response.ok) {
    // statusText is empty over HTTP/2, so don't leave a dangling space.
    const status = [response.status, response.statusText].filter(Boolean).join(' ');
    log.error('FETCH', `HTTP ${status} for ${baseUrl}profile.db`);
    throw new Error(`Failed to load database (HTTP ${status}).`);
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (e) {
    log.error('FETCH', `Download of ${baseUrl}profile.db was interrupted`, e);
    throw new Error('Network error while downloading the database file.');
  }
  log.info('FETCH', `Fetched ${baseUrl}profile.db: ${bytes.length} bytes`);

  // Verify it looks like a SQLite file
  const header = new TextDecoder().decode(bytes.slice(0, 15));
  if (!header.startsWith('SQLite format 3')) {
    log.error('FETCH', `Invalid SQLite header: "${header}" — file may be HTML or corrupted`);
    throw new Error('Downloaded file is not a valid SQLite database (bad header).');
  }
  log.debug('FETCH', 'SQLite header verified ✓');

  // ── Step 3: Load into sql.js ────────────────────────────
  log.info('DB', 'Loading database into sql.js…');
  let freshDb: Database;
  try {
    freshDb = new SQL.Database(bytes);
  } catch (e) {
    log.error('DB', 'Failed to create Database from fetched data', e);
    throw new Error('Could not parse the downloaded database file.');
  }

  log.info('DB', 'Verifying database tables…');
  if (!verifyDatabase(freshDb)) {
    freshDb.close();
    log.error('DB', 'Database verification failed — required tables are missing');
    throw new Error('Database loaded but verification failed — tables missing.');
  }

  log.info('DB', 'Database initialized and verified ✓');
  return freshDb;
}

export function getDb(): Database {
  if (!db) {
    log.error('DB', 'getDb() called before initialization');
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

// ── Helpers for row field access ────────────────────────

function str(r: Row, key: string): string {
  return r[key] as string;
}

function num(r: Row, key: string): number {
  return r[key] as number;
}

/**
 * Parse a JSON-encoded string[] column. One malformed row must not take the
 * whole site down, so anything unexpected becomes an empty list (and a warning).
 */
function stringList(r: Row, key: string): string[] {
  const raw = r[key];
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
    log.warn('QUERY', `Expected a JSON array in "${key}", got ${typeof parsed}`);
  } catch (e) {
    log.warn('QUERY', `Invalid JSON in "${key}" — treating as empty`, e);
  }
  return [];
}

function nullableStr(r: Row, key: string): string | null {
  return (r[key] ?? null) as string | null;
}

function bool(r: Row, key: string): boolean {
  return Boolean(r[key]);
}

// ── Typed query functions ───────────────────────────────

function getAllRoles(): Role[] {
  log.debug('QUERY', 'getAllRoles()');
  const rows = queryAll('SELECT * FROM roles ORDER BY start_date DESC');
  const result = rows.map((r): Role => ({
    id: str(r, 'id'),
    company: str(r, 'company'),
    title: str(r, 'title'),
    startDate: str(r, 'start_date'),
    endDate: nullableStr(r, 'end_date'),
    location: str(r, 'location'),
    description: str(r, 'description'),
    isCurrent: bool(r, 'is_current'),
    achievements: stringList(r, 'achievements'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllRoles: ${result.length} roles`);
  return result;
}

function getAllEvents(): TimelineEvent[] {
  log.debug('QUERY', 'getAllEvents()');
  const rows = queryAll('SELECT * FROM timeline_events ORDER BY date ASC');
  const result = rows.map((r): TimelineEvent => ({
    id: str(r, 'id'),
    roleId: (r.role_id ?? null) as string | null,
    eventType: str(r, 'event_type') as TimelineEvent['eventType'],
    date: str(r, 'date'),
    title: str(r, 'title'),
    description: str(r, 'description'),
    company: (r.company ?? null) as string | null,
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllEvents: ${result.length} events`);
  return result;
}

function getAllTools(): Tool[] {
  log.debug('QUERY', 'getAllTools()');
  const rows = queryAll('SELECT * FROM tools ORDER BY proficiency DESC, name ASC');
  const result = rows.map((r): Tool => ({
    id: str(r, 'id'),
    name: str(r, 'name'),
    category: str(r, 'category'),
    proficiency: num(r, 'proficiency'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllTools: ${result.length} tools`);
  return result;
}

function getAllSkills(): Skill[] {
  log.debug('QUERY', 'getAllSkills()');
  const rows = queryAll('SELECT * FROM skills ORDER BY proficiency DESC, name ASC');
  const result = rows.map((r): Skill => ({
    id: str(r, 'id'),
    name: str(r, 'name'),
    category: str(r, 'category'),
    proficiency: num(r, 'proficiency'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllSkills: ${result.length} skills`);
  return result;
}

function getAllEducation(): Education[] {
  log.debug('QUERY', 'getAllEducation()');
  const rows = queryAll('SELECT * FROM education ORDER BY start_date DESC');
  const result = rows.map((r): Education => ({
    id: str(r, 'id'),
    institution: str(r, 'institution'),
    qualification: str(r, 'qualification'),
    startDate: str(r, 'start_date'),
    endDate: str(r, 'end_date'),
    description: str(r, 'description'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllEducation: ${result.length} entries`);
  return result;
}

function getAllAwards(): Award[] {
  log.debug('QUERY', 'getAllAwards()');
  const rows = queryAll('SELECT * FROM awards ORDER BY date DESC');
  const result = rows.map((r): Award => ({
    id: str(r, 'id'),
    title: str(r, 'title'),
    issuer: str(r, 'issuer'),
    date: str(r, 'date'),
    description: str(r, 'description'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllAwards: ${result.length} awards`);
  return result;
}

function getAllProjects(): Project[] {
  log.debug('QUERY', 'getAllProjects()');
  const rows = queryAll('SELECT * FROM projects ORDER BY last_commit_date DESC');
  const result = rows.map((r): Project => ({
    id: str(r, 'id'),
    name: str(r, 'name'),
    description: str(r, 'description'),
    organisation: str(r, 'organisation'),
    languages: str(r, 'languages'),
    category: str(r, 'category'),
    contributionRole: str(r, 'contribution_role') as ContributionRole,
    lastCommitDate: str(r, 'last_commit_date'),
    firstCommitDate: str(r, 'first_commit_date'),
    myCommits: num(r, 'my_commits'),
    totalCommits: num(r, 'total_commits'),
    isFork: bool(r, 'is_fork'),
    createdAt: str(r, 'created_at'),
    updatedAt: str(r, 'updated_at'),
  }));
  log.info('QUERY', `getAllProjects: ${result.length} projects`);
  return result;
}

// ── Graph data queries (force-directed graph from commit analysis) ─────

function getGraphNodes(): GraphNodeData[] {
  log.debug('QUERY', 'getGraphNodes()');
  const rows = queryAll('SELECT * FROM graph_nodes ORDER BY type, commit_count DESC');
  const result = rows.map((r): GraphNodeData => ({
    id: str(r, 'id'),
    nodeId: str(r, 'node_id'),
    name: str(r, 'name'),
    group: str(r, 'group'),
    type: str(r, 'type') as GraphNodeData['type'],
    weight: num(r, 'weight'),
    commitCount: num(r, 'commit_count'),
    color: (r.color ?? null) as string | null,
    createdAt: str(r, 'created_at'),
  }));
  log.info('QUERY', `getGraphNodes: ${result.length} nodes`);
  return result;
}

function getGraphLinks(): GraphLinkData[] {
  log.debug('QUERY', 'getGraphLinks()');
  const rows = queryAll('SELECT * FROM graph_links');
  const result = rows.map((r): GraphLinkData => ({
    id: str(r, 'id'),
    source: str(r, 'source'),
    target: str(r, 'target'),
    strength: num(r, 'strength'),
    kind: str(r, 'kind') as GraphLinkData['kind'],
    cooccurrence: num(r, 'cooccurrence'),
  }));
  log.info('QUERY', `getGraphLinks: ${result.length} links`);
  return result;
}

function getRoleDistribution(): CommitTagData[] {
  log.debug('QUERY', 'getRoleDistribution()');
  const rows = queryAll(
    `SELECT value, count FROM tag_summary WHERE category = 'role' ORDER BY count DESC`
  );
  const result = rows.map((r): CommitTagData => ({
    category: 'role',
    value: str(r, 'value'),
    count: num(r, 'count'),
  }));
  log.info('QUERY', `getRoleDistribution: ${result.length} roles`);
  return result;
}

function getGraphStat(key: string): number {
  const rows = queryAll('SELECT value FROM graph_stats WHERE key = ?', [key]);
  const value = rows.length > 0 ? Number(rows[0].value) : 0;
  const count = Number.isFinite(value) ? value : 0;
  log.debug('QUERY', `getGraphStat('${key}'): ${count}`);
  return count;
}

function getGraphData(): GraphData {
  return {
    nodes: getGraphNodes(),
    links: getGraphLinks(),
    roleDistribution: getRoleDistribution(),
    totalCommits: getGraphStat('total_commits'),
    totalRepos: getGraphStat('total_repos'),
  };
}

// ── Public interface ───────────────────────────────────────
//   loadProfileData       — single entry point that inits + queries all data
//   resetDatabase         — drop the loaded database so the next load re-fetches
//   clearStaleStorageKeys — remove localStorage copies left by older versions
//   initDatabase / getDb  — WASM lifecycle and an escape hatch for direct SQL
//
// All individual query functions are internal. The interface is the test
// surface: stub loadProfileData to test App.tsx.

export async function loadProfileData(): Promise<ProfileData> {
  await initDatabase();
  const roles = getAllRoles();
  const events = getAllEvents();
  const tools = getAllTools();
  const skills = getAllSkills();
  const education = getAllEducation();
  const awards = getAllAwards();
  const projects = getAllProjects();
  const graph = getGraphData();

  log.info('DB', `loadProfileData: ${roles.length} roles, ${events.length} events, ${tools.length} tools, ${skills.length} skills, ${education.length} education, ${awards.length} awards, ${projects.length} projects, ${graph.nodes.length} graph nodes, ${graph.links.length} graph links`);

  return { roles, events, tools, skills, education, awards, projects, graph };
}