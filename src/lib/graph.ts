/**
 * Graph data validation for the skills force-directed graph.
 *
 * The graph comes from the database as plain strings. d3.forceLink throws
 * ("node not found: …") if a link names a node that is not in the node list,
 * and the per-type / per-kind style tables have no entry for an unknown value —
 * either would crash the section. Everything is normalised here, before any
 * of it reaches D3.
 */
import type { GraphNodeData, GraphLinkData } from '../types';

export type NodeType = 'hub' | 'tool' | 'feature';
export type LinkKind = 'membership' | 'related' | 'cooccurrence';

export type SafeGraphNode = Omit<GraphNodeData, 'type'> & { type: NodeType };
export type SafeGraphLink = Omit<GraphLinkData, 'kind'> & { kind: LinkKind };

const NODE_TYPES: readonly string[] = ['hub', 'tool', 'feature'];
const LINK_KINDS: readonly string[] = ['membership', 'related', 'cooccurrence'];

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export interface SanitizedGraph {
  nodes: SafeGraphNode[];
  links: SafeGraphLink[];
  /** Links removed because an endpoint was missing or the link was a self-loop. */
  droppedLinks: number;
}

export function sanitizeGraph(nodes: GraphNodeData[], links: GraphLinkData[]): SanitizedGraph {
  // First occurrence of each node id wins; a duplicate id would make D3 bind
  // links to an arbitrary one of the two.
  const seen = new Set<string>();
  const safeNodes: SafeGraphNode[] = [];
  for (const node of nodes) {
    if (!node.nodeId || seen.has(node.nodeId)) continue;
    seen.add(node.nodeId);
    safeNodes.push({
      ...node,
      type: NODE_TYPES.includes(node.type) ? (node.type as NodeType) : 'tool',
      weight: finiteOr(node.weight, 1),
      commitCount: Math.max(0, finiteOr(node.commitCount, 0)),
    });
  }

  const safeLinks: SafeGraphLink[] = [];
  for (const link of links) {
    if (!seen.has(link.source) || !seen.has(link.target) || link.source === link.target) continue;
    safeLinks.push({
      ...link,
      kind: LINK_KINDS.includes(link.kind) ? (link.kind as LinkKind) : 'related',
      strength: Math.min(1, Math.max(0, finiteOr(link.strength, 0.5))),
      cooccurrence: Math.max(0, finiteOr(link.cooccurrence, 0)),
    });
  }

  return { nodes: safeNodes, links: safeLinks, droppedLinks: links.length - safeLinks.length };
}
