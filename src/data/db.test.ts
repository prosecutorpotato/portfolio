import { describe, test, expect } from 'vitest';

// This file checks the shape of the generated types only — it does not touch
// the database or sql.js. Runtime behaviour of db.ts (loading, mapping, error
// handling) is covered by db.load.test.ts and db.storage.test.ts.

import type {
  Role,
  TimelineEvent,
  Project,
  GraphNodeData,
  ContributionRole,
} from '../types';

describe('type contracts: generated types match frontend expectations', () => {
  test('Role has UUID id and camelCase fields', () => {
    const role: Role = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      company: 'Test Co',
      title: 'Engineer',
      startDate: '2025-01-01',
      endDate: null,
      location: 'Sydney',
      description: 'Test',
      isCurrent: true,
      achievements: ['Achievement 1', 'Achievement 2'],
      createdAt: '2025-01-01',
      updatedAt: '2025-01-01',
    };
    expect(role.id).toBeTypeOf('string');
    expect(role.achievements).toBeInstanceOf(Array);
    expect(role.isCurrent).toBeTypeOf('boolean');
  });

  test('TimelineEvent has UUID id and string roleId', () => {
    const event: TimelineEvent = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      roleId: 'role-uuid-here',
      eventType: 'job',
      date: '2025-01-01',
      title: 'Started',
      description: 'Desc',
      company: 'Co',
      createdAt: '2025-01-01',
      updatedAt: '2025-01-01',
    };
    expect(event.id).toBeTypeOf('string');
    expect(event.roleId).toBeTypeOf('string');
    expect(event.eventType).toBe('job');
  });

  test('TimelineEvent with null roleId compiles', () => {
    const event: TimelineEvent = {
      id: 'uuid',
      roleId: null,
      eventType: 'certification',
      date: '2025-01-01',
      title: 'Cert',
      description: 'Got certified',
      company: null,
      createdAt: '2025-01-01',
      updatedAt: '2025-01-01',
    };
    expect(event.roleId).toBeNull();
  });

  test('Project has camelCase fields with correct types', () => {
    const project: Project = {
      id: 'uuid',
      name: 'Test Project',
      description: 'A project',
      organisation: 'Enterprise',
      languages: 'Python,SQL',
      category: 'soma',
      contributionRole: 'creator',
      lastCommitDate: '2026-07-01',
      firstCommitDate: '2025-01-01',
      myCommits: 50,
      totalCommits: 100,
      isFork: false,
      createdAt: '2025-01-01',
      updatedAt: '2025-01-01',
    };
    expect(project.contributionRole).toBe('creator');
    expect(project.myCommits).toBeTypeOf('number');
    expect(project.isFork).toBeTypeOf('boolean');
  });

  test('GraphNodeData has camelCase nodeId and commitCount', () => {
    const node: GraphNodeData = {
      id: 'uuid',
      nodeId: 'tool-python',
      name: 'Python',
      group: 'Languages',
      type: 'tool',
      weight: 3.5,
      commitCount: 42,
      color: '#3b82f6',
      createdAt: '2025-01-01',
    };
    expect(node.nodeId).toBe('tool-python');
    expect(node.commitCount).toBe(42);
  });

  test('ContributionRole is a union of literal types', () => {
    const roles: ContributionRole[] = ['creator', 'primary', 'contributor'];
    expect(roles).toHaveLength(3);
  });
});

// The snake_case → camelCase mapping itself is tested against the real
// database in db.load.test.ts.
