import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { WorkflowData, WorkflowStatus } from '@/lib/types';
import type { StatusNodeData, StatusHighlight } from './StatusNode';

export type XY = { x: number; y: number };

export const COL_WIDTH = 220;
export const ROW_HEIGHT = 110;

/**
 * Position every status. Saved positions (`layout[key]`) win; the rest are
 * auto-placed in columns by BFS depth from the default status, so a workflow
 * with no (or a partially overwritten) saved layout still reads left-to-right.
 * Unreachable statuses go in a final column.
 */
export function layoutStatuses(workflow: Pick<WorkflowData, 'statuses' | 'transitions' | 'layout'>): Record<string, XY> {
  const saved = (workflow.layout ?? {}) as Record<string, XY | undefined>;
  const statuses = [...workflow.statuses].sort((a, b) => a.position - b.position);

  const out: Record<string, XY> = {};
  const unplaced = statuses.filter((s) => {
    const p = saved[s.key];
    if (p && typeof p.x === 'number' && typeof p.y === 'number') {
      out[s.key] = { x: p.x, y: p.y };
      return false;
    }
    return true;
  });
  if (unplaced.length === 0) return out;

  // BFS depth from the default status over transition edges.
  const next = new Map<string, string[]>();
  for (const t of workflow.transitions) {
    next.set(t.fromStatusKey, [...(next.get(t.fromStatusKey) ?? []), t.toStatusKey]);
  }
  const root = statuses.find((s) => s.isDefault) ?? statuses[0];
  const depth = new Map<string, number>();
  if (root) {
    depth.set(root.key, 0);
    const queue = [root.key];
    while (queue.length) {
      const k = queue.shift()!;
      for (const n of next.get(k) ?? []) {
        if (!depth.has(n)) {
          depth.set(n, depth.get(k)! + 1);
          queue.push(n);
        }
      }
    }
  }
  const maxDepth = Math.max(0, ...depth.values());

  // Place saved nodes' slots as occupied so auto-placed ones don't overlap them.
  const taken = new Set(Object.values(out).map((p) => `${p.x}:${p.y}`));
  const rowsUsed = new Map<number, number>();
  for (const s of unplaced) {
    const col = depth.has(s.key) ? depth.get(s.key)! : maxDepth + 1;
    let row = rowsUsed.get(col) ?? 0;
    while (taken.has(`${col * COL_WIDTH}:${row * ROW_HEIGHT}`)) row++;
    const pos = { x: col * COL_WIDTH, y: row * ROW_HEIGHT };
    taken.add(`${pos.x}:${pos.y}`);
    rowsUsed.set(col, row + 1);
    out[s.key] = pos;
  }
  return out;
}

export interface BuildNodeOptions {
  canManage?: boolean;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  /** Status id to mark as current; enables current/next/dim highlighting. */
  currentStatusId?: string | null;
}

const noop = () => {};

export function statusToNode(status: WorkflowStatus, position: XY, opts: BuildNodeOptions & { highlight?: StatusHighlight }): Node {
  return {
    id: status.id ?? status.key,
    type: 'statusNode',
    position,
    data: {
      name: status.name,
      color: status.color,
      key: status.key,
      isDefault: status.isDefault,
      isClosed: status.isClosed,
      statusId: status.id ?? null,
      onEdit: opts.onEdit ?? noop,
      onDelete: opts.onDelete ?? noop,
      canManage: opts.canManage ?? false,
      highlight: opts.highlight,
    } satisfies StatusNodeData,
  };
}

/** Ids of statuses reachable in one transition from the current status. */
export function nextStatusIds(workflow: Pick<WorkflowData, 'transitions'>, currentStatusId: string | null | undefined): Set<string> {
  if (!currentStatusId) return new Set();
  return new Set(workflow.transitions.filter((t) => t.fromStatusId === currentStatusId).map((t) => t.toStatusId));
}

export function highlightFor(statusId: string, currentStatusId: string | null | undefined, next: Set<string>): StatusHighlight | undefined {
  if (!currentStatusId) return undefined;
  if (statusId === currentStatusId) return 'current';
  if (next.has(statusId)) return 'next';
  return 'dim';
}

export function buildNodes(workflow: WorkflowData, opts: BuildNodeOptions = {}): Node[] {
  const positions = layoutStatuses(workflow);
  const next = nextStatusIds(workflow, opts.currentStatusId);
  return workflow.statuses.map((s) =>
    statusToNode(s, positions[s.key], { ...opts, highlight: highlightFor(s.id, opts.currentStatusId, next) }),
  );
}

export function buildEdges(workflow: WorkflowData, opts: { currentStatusId?: string | null } = {}): Edge[] {
  const current = opts.currentStatusId;
  return workflow.transitions.map((t) => {
    const fromCurrent = !!current && t.fromStatusId === current;
    const muted = !!current && !fromCurrent;
    return {
      id: `${t.fromStatusId}-${t.toStatusId}`,
      source: t.fromStatusId,
      target: t.toStatusId,
      animated: fromCurrent,
      markerEnd: { type: MarkerType.ArrowClosed, ...(fromCurrent ? { color: 'var(--primary)' } : {}) },
      style: fromCurrent
        ? { strokeWidth: 2.5, stroke: 'var(--primary)' }
        : muted
          ? { strokeWidth: 1.5, opacity: 0.45 }
          : { strokeWidth: 2 },
    } satisfies Edge;
  });
}
