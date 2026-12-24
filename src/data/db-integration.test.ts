import { describe, test, expect } from 'vitest';
import initSqlJs from 'sql.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Load the actual profile.db committed to the repo
const DB_PATH = resolve(import.meta.dirname, '..', '..', 'public', 'profile.db');

describe('profile.db integration', () => {
  let db: Awaited<ReturnType<typeof initSqlJs>> extends { Database: infer D } ? D : never;

  test('profile.db file exists', () => {
    const buffer = readFileSync(DB_PATH);
    expect(buffer.length).toBeGreaterThan(1000);
    // SQLite header check
    const header = buffer.subarray(0, 15).toString('ascii');
    expect(header).toContain('SQLite format 3');
  });

  test('loads into sql.js and all expected tables are queryable', async () => {
    const SQL = await initSqlJs({
      locateFile: () => resolve(import.meta.dirname, '..', '..', 'public', 'sql-wasm.wasm'),
    });
    const buffer = readFileSync(DB_PATH);
    db = new SQL.Database(new Uint8Array(buffer)) as any;

    const requiredTables = [
      'roles', 'timeline_events', 'tools', 'skills', 'education',
      'awards', 'projects', 'graph_nodes', 'graph_links', 'graph_stats', 'tag_summary',
    ];

    for (const table of requiredTables) {
      const result = db.exec(`SELECT COUNT(*) FROM ${table}`);
      expect(result.length).toBeGreaterThan(0);
      const count = result[0].values[0][0];
      expect(count).toBeGreaterThanOrEqual(0);
    }
  });

  // Row counts change whenever the backend adds a role or project, and this
  // suite gates the deploy — so assert that data is present, not how much.
  test('every profile table has rows', () => {
    for (const table of ['roles', 'timeline_events', 'education', 'awards', 'projects', 'graph_nodes', 'graph_links', 'tag_summary']) {
      const count = db.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0] as number;
      expect(count, table).toBeGreaterThan(0);
    }
  });

  test('exactly one role is marked current', () => {
    const count = db.exec('SELECT COUNT(*) FROM roles WHERE is_current = 1')[0].values[0][0] as number;
    expect(count).toBe(1);
  });

  test('all role IDs are UUIDs', () => {
    const result = db.exec('SELECT id FROM roles');
    for (const row of result[0].values) {
      const id = row[0] as string;
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    }
  });

  test('timeline_events role_id foreign keys reference valid roles', () => {
    const result = db.exec(`
      SELECT COUNT(*) FROM timeline_events te
      LEFT JOIN roles r ON te.role_id = r.id
      WHERE te.role_id IS NOT NULL AND r.id IS NULL
    `);
    const orphanCount = result[0].values[0][0] as number;
    expect(orphanCount).toBe(0);
  });

  test('graph_stats contains total_commits and total_repos', () => {
    const result = db.exec('SELECT key FROM graph_stats');
    const keys = result[0].values.map(v => v[0] as string);
    expect(keys).toContain('total_commits');
    expect(keys).toContain('total_repos');
  });

  test('every graph link references an existing node', () => {
    const result = db.exec(`
      SELECT COUNT(*) FROM graph_links
      WHERE source NOT IN (SELECT node_id FROM graph_nodes)
         OR target NOT IN (SELECT node_id FROM graph_nodes)
    `);
    expect(result[0].values[0][0]).toBe(0);
  });

  test('dates are stored as YYYY-MM-DD', () => {
    const result = db.exec(`
      SELECT start_date FROM roles UNION ALL SELECT end_date FROM roles WHERE end_date IS NOT NULL
      UNION ALL SELECT date FROM timeline_events UNION ALL SELECT date FROM awards
      UNION ALL SELECT start_date FROM education UNION ALL SELECT end_date FROM education
      UNION ALL SELECT first_commit_date FROM projects UNION ALL SELECT last_commit_date FROM projects
    `);
    for (const [value] of result[0].values) {
      expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

// The committed database must be the compact published build: only the
// tables the site reads, with no unused pages. These checks gate the deploy.
describe('profile.db is the compact published build', () => {
  const bytes = readFileSync(DB_PATH);

  test('has no unused pages', async () => {
    const SQL = await initSqlJs({
      locateFile: () => resolve(import.meta.dirname, '..', '..', 'public', 'sql-wasm.wasm'),
    });
    const database = new SQL.Database(new Uint8Array(bytes));
    try {
      expect(database.exec('PRAGMA freelist_count')[0].values[0][0]).toBe(0);
      expect(database.exec('PRAGMA integrity_check')[0].values[0][0]).toBe('ok');
    } finally {
      database.close();
    }
  });

  test('contains no build-only tables', async () => {
    const SQL = await initSqlJs({
      locateFile: () => resolve(import.meta.dirname, '..', '..', 'public', 'sql-wasm.wasm'),
    });
    const database = new SQL.Database(new Uint8Array(bytes));
    try {
      const tables = database.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0].values.map((v) => v[0]);
      expect(tables).not.toContain('commits');
      expect(tables).not.toContain('commit_tags');
    } finally {
      database.close();
    }
  });

  test('file bytes contain no build-time intermediate data', () => {
    expect(bytes.includes('local-snapshot')).toBe(false);
    expect(bytes.includes('api-sync')).toBe(false);
    expect(/[0-9a-f]{40}/.test(bytes.toString('latin1'))).toBe(false);
  });

  test('is the expected size', () => {
    // The published data is a few hundred KB.
    expect(bytes.length).toBeLessThan(2 * 1024 * 1024);
  });
});

describe('sql-wasm.wasm', () => {
  test('public copy matches the installed sql.js version', () => {
    // The JS glue is bundled from node_modules but the WASM is served from
    // public/. After a sql.js upgrade the two must be updated together.
    const served = readFileSync(resolve(import.meta.dirname, '..', '..', 'public', 'sql-wasm.wasm'));
    const installed = readFileSync(resolve(import.meta.dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'));
    expect(served.equals(installed)).toBe(true);
  });
});
