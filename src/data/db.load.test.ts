// @vitest-environment node
//
// Exercises the real db.ts against the real public/profile.db, with sql.js
// running in Node and only the network stubbed. Runs in the "node"
// environment on purpose: there is no localStorage there, which is the same
// situation as a browser that blocks site data.
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PUBLIC_DIR = resolve(import.meta.dirname, '..', '..', 'public');
const WASM_PATH = resolve(PUBLIC_DIR, 'sql-wasm.wasm');
const DB_BYTES = readFileSync(resolve(PUBLIC_DIR, 'profile.db'));

// In the browser sql.js fetches the WASM from BASE_URL; here it reads the same
// file from disk.
vi.mock('sql.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('sql.js')>();
  return { default: () => actual.default({ locateFile: () => WASM_PATH }) };
});

type DbModule = typeof import('./db');

/** A fresh copy of the module (and its module-level state) for each test. */
async function loadModule(): Promise<DbModule> {
  vi.resetModules();
  return import('./db');
}

function dbResponse(bytes: Uint8Array = DB_BYTES, init: ResponseInit = {}): Response {
  return new Response(new Uint8Array(bytes), { status: 200, ...init });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => dbResponse());
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadProfileData', () => {
  test('loads and maps every section from the real database', async () => {
    const { loadProfileData } = await loadModule();
    const data = await loadProfileData();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/profile\.db$/);

    for (const key of ['roles', 'events', 'tools', 'skills', 'education', 'awards', 'projects'] as const) {
      expect(data[key].length, key).toBeGreaterThan(0);
    }
    expect(data.graph.nodes.length).toBeGreaterThan(0);
    expect(data.graph.links.length).toBeGreaterThan(0);
    expect(data.graph.roleDistribution.length).toBeGreaterThan(0);
    expect(data.graph.totalCommits).toBeGreaterThan(0);
    expect(data.graph.totalRepos).toBeGreaterThan(0);
  });

  test('maps snake_case columns to typed camelCase fields', async () => {
    const { loadProfileData } = await loadModule();
    const { roles, events, projects, graph } = await loadProfileData();

    const role = roles[0];
    expect(role.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof role.isCurrent).toBe('boolean');
    expect(Array.isArray(role.achievements)).toBe(true);
    expect(role.achievements.every((a) => typeof a === 'string')).toBe(true);
    expect(role).not.toHaveProperty('start_date');

    const current = roles.filter((r) => r.isCurrent);
    expect(current).toHaveLength(1);
    expect(current[0].endDate).toBeNull();

    expect(events.every((e) => e.roleId === null || typeof e.roleId === 'string')).toBe(true);

    const project = projects[0];
    expect(typeof project.myCommits).toBe('number');
    expect(typeof project.isFork).toBe('boolean');
    expect(project.lastCommitDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    expect(graph.nodes[0].nodeId).toBeTruthy();
    expect(typeof graph.nodes[0].commitCount).toBe('number');
  });

  test('returns rows in the order the UI relies on', async () => {
    const { loadProfileData } = await loadModule();
    const { roles, events, projects, graph } = await loadProfileData();

    const isSorted = (values: (string | number)[], dir: 'asc' | 'desc') =>
      values.every((v, i) => i === 0 || (dir === 'asc' ? values[i - 1] <= v : values[i - 1] >= v));

    expect(isSorted(roles.map((r) => r.startDate), 'desc')).toBe(true);     // newest role first
    expect(isSorted(events.map((e) => e.date), 'asc')).toBe(true);          // timeline pulse = last
    expect(isSorted(projects.map((p) => p.lastCommitDate), 'desc')).toBe(true);
    expect(isSorted(graph.roleDistribution.map((r) => r.count), 'desc')).toBe(true);
  });

  test('every graph link refers to a node that exists', async () => {
    const { loadProfileData } = await loadModule();
    const { graph } = await loadProfileData();
    const ids = new Set(graph.nodes.map((n) => n.nodeId));
    for (const l of graph.links) {
      expect(ids.has(l.source), `source ${l.source}`).toBe(true);
      expect(ids.has(l.target), `target ${l.target}`).toBe(true);
    }
  });

  test('works without localStorage (site data blocked)', async () => {
    vi.stubGlobal('localStorage', undefined);
    const { loadProfileData, clearStaleStorageKeys } = await loadModule();
    expect(() => clearStaleStorageKeys()).not.toThrow();
    await expect(loadProfileData()).resolves.toBeTruthy();
  });
});

describe('initDatabase lifecycle', () => {
  test('concurrent loads share one download (React StrictMode double-mount)', async () => {
    const { loadProfileData, initDatabase } = await loadModule();
    const [a, b] = await Promise.all([loadProfileData(), loadProfileData()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.roles).toEqual(b.roles);
    expect(await initDatabase()).toBe(await initDatabase());
  });

  test('later loads reuse the open database', async () => {
    const { loadProfileData } = await loadModule();
    await loadProfileData();
    await loadProfileData();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('getDb throws before initialisation and works after', async () => {
    const { getDb, initDatabase } = await loadModule();
    expect(() => getDb()).toThrow(/not initialized/i);
    await initDatabase();
    expect(getDb().exec('SELECT COUNT(*) FROM roles')[0].values[0][0]).toBeGreaterThan(0);
  });

  test('resetDatabase makes the next load fetch again', async () => {
    const { loadProfileData, resetDatabase, getDb } = await loadModule();
    await loadProfileData();
    resetDatabase();
    expect(() => getDb()).toThrow(/not initialized/i);
    await loadProfileData();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('resetDatabase during a load discards the superseded result', async () => {
    const { initDatabase, resetDatabase, getDb } = await loadModule();
    const first = initDatabase();
    resetDatabase();
    const second = initDatabase();
    const [firstDb, secondDb] = await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(secondDb).not.toBe(firstDb);
    // The newer load wins, and the superseded database has been closed.
    expect(getDb()).toBe(secondDb);
    expect(getDb().exec('SELECT 1')[0].values[0][0]).toBe(1);
    expect(() => firstDb.exec('SELECT 1')).toThrow();
  });
});

describe('failure handling', () => {
  test('a network error is reported, and a retry succeeds', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { loadProfileData } = await loadModule();

    await expect(loadProfileData()).rejects.toThrow(/Network error/);
    // The failure is not cached: the next attempt starts over.
    const data = await loadProfileData();
    expect(data.roles.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('an HTTP error is reported with its status, with or without status text', async () => {
    const { loadProfileData } = await loadModule();

    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 404, statusText: 'Not Found' }));
    await expect(loadProfileData()).rejects.toThrow('Failed to load database (HTTP 404 Not Found).');

    // HTTP/2 responses have no status text.
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 503 }));
    await expect(loadProfileData()).rejects.toThrow('Failed to load database (HTTP 503).');
  });

  test('an HTML page served instead of the database is rejected', async () => {
    // What a misconfigured host or SPA fallback returns for a missing file.
    fetchMock.mockResolvedValueOnce(new Response('<!doctype html><html><body>Not found</body></html>'));
    const { loadProfileData } = await loadModule();
    await expect(loadProfileData()).rejects.toThrow(/not a valid SQLite database/);
  });

  test('a truncated download is rejected instead of rendering a broken site', async () => {
    fetchMock.mockResolvedValueOnce(dbResponse(DB_BYTES.subarray(0, 5000)));
    const { loadProfileData } = await loadModule();
    await expect(loadProfileData()).rejects.toThrow(/verification failed|Could not parse/);
  });

  test('a valid SQLite file with the wrong schema is rejected', async () => {
    const initSqlJs = (await vi.importActual<typeof import('sql.js')>('sql.js')).default;
    const SQL = await initSqlJs({ locateFile: () => WASM_PATH });
    const other = new SQL.Database();
    other.run('CREATE TABLE roles (id TEXT); CREATE TABLE unrelated (x INTEGER);');
    fetchMock.mockResolvedValueOnce(dbResponse(other.export()));
    other.close();

    const { loadProfileData } = await loadModule();
    await expect(loadProfileData()).rejects.toThrow(/verification failed/);
  });

  test('a role with malformed achievements does not take the site down', async () => {
    const initSqlJs = (await vi.importActual<typeof import('sql.js')>('sql.js')).default;
    const SQL = await initSqlJs({ locateFile: () => WASM_PATH });
    const patched = new SQL.Database(new Uint8Array(DB_BYTES));
    const ids = patched.exec('SELECT id FROM roles ORDER BY start_date DESC')[0].values.map((v) => String(v[0]));
    patched.run('UPDATE roles SET achievements = ? WHERE id = ?', ['not json at all', ids[0]]);
    patched.run('UPDATE roles SET achievements = ? WHERE id = ?', ['{"a": 1}', ids[1]]);
    patched.run('UPDATE roles SET achievements = ? WHERE id = ?', ['["ok", 42, null, "also ok"]', ids[2]]);
    fetchMock.mockResolvedValueOnce(dbResponse(patched.export()));
    patched.close();

    const { loadProfileData } = await loadModule();
    const { roles } = await loadProfileData();
    expect(roles).toHaveLength(ids.length);
    expect(roles[0].achievements).toEqual([]);                   // invalid JSON
    expect(roles[1].achievements).toEqual([]);                   // JSON, but not an array
    expect(roles[2].achievements).toEqual(['ok', 'also ok']);    // non-strings dropped
  });

  test('missing graph stats read as zero', async () => {
    const initSqlJs = (await vi.importActual<typeof import('sql.js')>('sql.js')).default;
    const SQL = await initSqlJs({ locateFile: () => WASM_PATH });
    const patched = new SQL.Database(new Uint8Array(DB_BYTES));
    patched.run('DELETE FROM graph_stats');
    fetchMock.mockResolvedValueOnce(dbResponse(patched.export()));
    patched.close();

    const { loadProfileData } = await loadModule();
    const { graph } = await loadProfileData();
    expect(graph.totalCommits).toBe(0);
    expect(graph.totalRepos).toBe(0);
  });
});
