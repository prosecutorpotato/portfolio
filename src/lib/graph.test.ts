import { describe, test, expect } from 'vitest';
import * as d3 from 'd3';
import { sanitizeGraph } from './graph';
import type { GraphNodeData, GraphLinkData } from '../types';

const node = (nodeId: string, overrides: Partial<GraphNodeData> = {}): GraphNodeData => ({
  id: `id-${nodeId}`,
  nodeId,
  name: nodeId,
  group: 'Languages',
  type: 'tool',
  weight: 1,
  commitCount: 10,
  color: '#8b5cf6',
  createdAt: '2026-01-01',
  ...overrides,
});

const link = (source: string, target: string, overrides: Partial<GraphLinkData> = {}): GraphLinkData => ({
  id: `${source}-${target}`,
  source,
  target,
  strength: 0.5,
  kind: 'membership',
  cooccurrence: 0,
  ...overrides,
});

describe('sanitizeGraph', () => {
  test('passes a valid graph through unchanged', () => {
    const nodes = [node('hub-languages', { type: 'hub' }), node('tool-python')];
    const links = [link('hub-languages', 'tool-python')];
    const result = sanitizeGraph(nodes, links);
    expect(result.nodes).toEqual(nodes);
    expect(result.links).toEqual(links);
    expect(result.droppedLinks).toBe(0);
  });

  test('drops links whose source or target is not a node', () => {
    const result = sanitizeGraph(
      [node('a'), node('b')],
      [link('a', 'b'), link('a', 'ghost'), link('ghost', 'b'), link('a', 'a')],
    );
    expect(result.links.map((l) => `${l.source}>${l.target}`)).toEqual(['a>b']);
    expect(result.droppedLinks).toBe(3);
  });

  test('the dangling link it removes is one that makes d3.forceLink throw', () => {
    const nodes = [node('a'), node('b')];
    const links = [link('a', 'b'), link('a', 'ghost')];
    const simulate = (ls: { source: string; target: string }[]) =>
      d3.forceSimulation(nodes.map((n) => ({ id: n.nodeId })))
        .force('link', d3.forceLink(ls.map((l) => ({ ...l }))).id((d) => (d as { id: string }).id))
        .stop();

    expect(() => simulate(links)).toThrow(/node not found: ghost/);
    expect(() => simulate(sanitizeGraph(nodes, links).links)).not.toThrow();
  });

  test('unknown node types and link kinds fall back to ones that have styles', () => {
    const result = sanitizeGraph(
      [node('a', { type: 'gadget' }), node('b', { type: 'feature' })],
      [link('a', 'b', { kind: 'mystery' })],
    );
    expect(result.nodes.map((n) => n.type)).toEqual(['tool', 'feature']);
    expect(result.links[0].kind).toBe('related');
  });

  test('duplicate node ids keep the first occurrence', () => {
    const result = sanitizeGraph([node('a', { name: 'first' }), node('a', { name: 'second' })], []);
    expect(result.nodes.map((n) => n.name)).toEqual(['first']);
  });

  test('non-numeric values are replaced so radii and positions stay finite', () => {
    const result = sanitizeGraph(
      [node('a', { commitCount: null as unknown as number, weight: NaN }), node('b', { commitCount: -3 })],
      [link('a', 'b', { strength: 7, cooccurrence: undefined as unknown as number })],
    );
    expect(result.nodes.map((n) => n.commitCount)).toEqual([0, 0]);
    expect(result.nodes[0].weight).toBe(1);
    expect(result.links[0].strength).toBe(1);
    expect(result.links[0].cooccurrence).toBe(0);
  });

  test('handles an empty graph', () => {
    expect(sanitizeGraph([], [])).toEqual({ nodes: [], links: [], droppedLinks: 0 });
  });
});
