import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { WorkflowData, WorkflowStatus } from '@/lib/types';
import { highlightFor, nextStatusIds, statusToNode } from './workflowGraph';
import type { GroupFrameData } from './GroupFrameNode';

/**
 * Structured, read-only layout for "View workflow" (the editor keeps its own
 * free layout because it needs one edge per transition to save):
 *
 *   row 0  main path from the default status, straight arrows; moves back are
 *          dashed loops above the row
 *   row 1  other open statuses (e.g. On Hold), straight lines to the main path;
 *          two-way moves are one double-headed line
 *   row 2  other closed statuses (e.g. Rejected, Canceled). When every active
 *          main-path status can reach one, the active statuses get a dashed
 *          frame and a single arrow leaves the frame instead of one per status.
 */

export const VIEW_NODE_W = 150;
const VIEW_NODE_H = 58;
const COL = 210;
const ROW = 150;
const FRAME_ID = '__active_frame__';
/** Distance above the bottom row's top edge where sideways runs travel. */
const CHANNEL_GAP = 26;

type Side = 'top' | 'right' | 'bottom' | 'left';
type Row = 0 | 1 | 2;

interface Placed {
  status: WorkflowStatus;
  row: Row;
  col: number;
  x: number;
  y: number;
}

interface Route {
  type: 'straight' | 'smoothstep' | 'channel';
  sourceSide: Side;
  targetSide: Side;
  dashed?: boolean;
  offset?: number;
  /** For 'channel': y of the horizontal run. */
  centerY?: number;
}

/** Happy path: from the default status, keep taking the lowest-position unvisited target until a closed status. */
function findSpine(statuses: WorkflowStatus[], out: Map<string, string[]>): WorkflowStatus[] {
  const sorted = [...statuses].sort((a, b) => a.position - b.position);
  const byId = new Map(sorted.map((s) => [s.id, s]));
  const root = sorted.find((s) => s.isDefault) ?? sorted[0];
  if (!root) return [];
  const spine = [root];
  const seen = new Set([root.id]);
  let cur = root;
  while (!cur.isClosed) {
    const next = (out.get(cur.id) ?? [])
      .map((id) => byId.get(id))
      .filter((s): s is WorkflowStatus => !!s && !seen.has(s.id))
      .sort((a, b) => a.position - b.position)[0];
    if (!next) break;
    spine.push(next);
    seen.add(next.id);
    cur = next;
  }
  return spine;
}

function avg(nums: number[], fallback: number) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : fallback;
}

function route(a: Placed, b: Placed, bottomY: number): Route {
  if (a.row === 0 && b.row === 0) {
    const d = b.col - a.col;
    if (d === 1) return { type: 'straight', sourceSide: 'right', targetSide: 'left' };
    // Skips forward and moves back loop over the row; moves back are dashed.
    return { type: 'smoothstep', sourceSide: 'top', targetSide: 'top', dashed: d < 0, offset: 18 + 12 * (Math.abs(d) - 1) };
  }
  if (a.row <= 1 && b.row <= 1) {
    if (a.row === b.row) {
      return a.x < b.x
        ? { type: 'straight', sourceSide: 'right', targetSide: 'left' }
        : { type: 'straight', sourceSide: 'left', targetSide: 'right' };
    }
    return a.row < b.row
      ? { type: 'straight', sourceSide: 'bottom', targetSide: 'top' }
      : { type: 'straight', sourceSide: 'top', targetSide: 'bottom' };
  }
  // To/from the bottom row: run sideways in the empty band just above that row,
  // so the line never crosses another bottom-row status (or a middle-row one).
  // Down and up moves use slightly different heights so they don't overlap.
  if (b.row === 2 && a.row < 2) {
    if (Math.abs(a.x - b.x) < 4) return { type: 'straight', sourceSide: 'bottom', targetSide: 'top' };
    return { type: 'channel', sourceSide: 'bottom', targetSide: 'top', centerY: bottomY - CHANNEL_GAP };
  }
  if (a.row === 2 && b.row < 2) {
    if (Math.abs(a.x - b.x) < 4) return { type: 'straight', sourceSide: 'top', targetSide: 'bottom' };
    return { type: 'channel', sourceSide: 'top', targetSide: 'bottom', centerY: bottomY - CHANNEL_GAP - 14 };
  }
  return { type: 'smoothstep', sourceSide: 'bottom', targetSide: 'bottom', offset: 28 };
}

const BASE_STROKE = 'var(--muted-foreground)';
const HIGHLIGHT_STROKE = 'var(--primary)';

function edgeStyle(highlighted: boolean, muted: boolean, dashed?: boolean) {
  return {
    stroke: highlighted ? HIGHLIGHT_STROKE : BASE_STROKE,
    strokeWidth: highlighted ? 2.5 : 1.5,
    opacity: highlighted ? 1 : muted ? 0.3 : 0.75,
    ...(dashed ? { strokeDasharray: '6 4' } : {}),
  };
}

function marker(highlighted: boolean) {
  return { type: MarkerType.ArrowClosed, width: 16, height: 16, color: highlighted ? HIGHLIGHT_STROKE : BASE_STROKE };
}

export function buildViewGraph(
  workflow: WorkflowData,
  currentStatusId: string | null | undefined,
): { nodes: Node[]; edges: Edge[] } {
  const statuses = workflow.statuses;
  const out = new Map<string, string[]>();
  const inc = new Map<string, Set<string>>();
  for (const t of workflow.transitions) {
    out.set(t.fromStatusId, [...(out.get(t.fromStatusId) ?? []), t.toStatusId]);
    if (!inc.has(t.toStatusId)) inc.set(t.toStatusId, new Set());
    inc.get(t.toStatusId)!.add(t.fromStatusId);
  }
  const neighbours = (id: string) => new Set([...(out.get(id) ?? []), ...(inc.get(id) ?? [])]);

  // ── Rows ────────────────────────────────────────────────────────────────
  const spine = findSpine(statuses, out);
  const spineCol = new Map(spine.map((s, i) => [s.id, i]));
  const rest = statuses.filter((s) => !spineCol.has(s.id)).sort((a, b) => a.position - b.position);
  const middle = rest.filter((s) => !s.isClosed);
  const bottom = rest.filter((s) => s.isClosed);

  const last = spine[spine.length - 1];
  const active = spine.slice(1, last?.isClosed ? -1 : undefined);
  const grouped = new Set(
    active.length >= 2
      ? bottom.filter((t) => active.every((a) => inc.get(t.id)?.has(a.id))).map((t) => t.id)
      : [],
  );

  const placed = new Map<string, Placed>();
  spine.forEach((s, i) => placed.set(s.id, { status: s, row: 0, col: i, x: i * COL, y: 0 }));

  // Middle row: under the main-path statuses it connects to, pushed apart to avoid overlap.
  const middleDesired = middle
    .map((s) => ({
      s,
      col: avg([...neighbours(s.id)].filter((id) => spineCol.has(id)).map((id) => spineCol.get(id)!), spine.length),
    }))
    .sort((a, b) => a.col - b.col);
  let prev = -Infinity;
  for (const { s, col } of middleDesired) {
    const c = Math.max(col, prev + (VIEW_NODE_W + 40) / COL);
    prev = c;
    placed.set(s.id, { status: s, row: 1, col: c, x: c * COL, y: ROW });
  }

  // Bottom row: snap to main-path columns. Framed targets stay under the frame and
  // avoid columns with a middle-row status, so the frame's arrow drops straight down.
  const bottomY = middle.length ? 2 * ROW : ROW;
  const middleCols = [...placed.values()].filter((p) => p.row === 1).map((p) => p.col);
  const usedCols = new Set<number>();
  const maxCol = Math.max(spine.length, Math.ceil(Math.max(0, ...middleCols))) + bottom.length;
  const pickCol = (desired: number, candidates: number[]) =>
    candidates
      .filter((c) => !usedCols.has(c))
      .sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired) || a - b)[0];
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  const activeCols = active.map((a) => spineCol.get(a.id)!);
  const bottomOrdered = [...bottom].sort((a, b) => Number(grouped.has(b.id)) - Number(grouped.has(a.id)));
  for (const s of bottomOrdered) {
    const desired = avg(
      [...neighbours(s.id)].filter((id) => placed.has(id) && placed.get(id)!.row < 2).map((id) => placed.get(id)!.col),
      spine.length,
    );
    let col: number | undefined;
    if (grouped.has(s.id)) {
      const span = range(Math.min(...activeCols), Math.max(...activeCols)).filter(
        (c) => !middleCols.some((m) => Math.abs(m - c) < 0.6),
      );
      col = pickCol(desired, span);
    }
    col ??= pickCol(desired, range(0, maxCol));
    col ??= maxCol + usedCols.size;
    usedCols.add(col);
    placed.set(s.id, { status: s, row: 2, col, x: col * COL, y: bottomY });
  }

  // ── Nodes ───────────────────────────────────────────────────────────────
  const next = nextStatusIds(workflow, currentStatusId);
  const nodes: Node[] = [];

  const currentInGroup = !!currentStatusId && active.some((a) => a.id === currentStatusId);
  if (grouped.size) {
    const minC = Math.min(...activeCols);
    const maxC = Math.max(...activeCols);
    const fx = minC * COL - 20;
    const fy = -56;
    const handles = [...grouped].map((id) => ({ id: `f-${id}`, left: placed.get(id)!.x + VIEW_NODE_W / 2 - fx }));
    nodes.push({
      id: FRAME_ID,
      type: 'groupFrame',
      position: { x: fx, y: fy },
      style: { width: (maxC - minC) * COL + VIEW_NODE_W + 40, height: VIEW_NODE_H - fy + 34, pointerEvents: 'none' },
      zIndex: -1,
      selectable: false,
      draggable: false,
      data: {
        label: 'Arrows from this frame apply to every status inside it',
        handles,
        highlighted: currentInGroup,
      } satisfies GroupFrameData,
    });
  }

  for (const p of placed.values()) {
    const n = statusToNode(p.status, { x: p.x, y: p.y }, {
      highlight: highlightFor(p.status.id, currentStatusId, next),
    });
    nodes.push({ ...n, style: { width: VIEW_NODE_W }, data: { ...n.data, allSides: true } });
  }

  // ── Edges ───────────────────────────────────────────────────────────────
  const edges: Edge[] = [];
  const has = new Set(workflow.transitions.map((t) => `${t.fromStatusId}>${t.toStatusId}`));
  const done = new Set<string>();

  for (const t of workflow.transitions) {
    const key = `${t.fromStatusId}>${t.toStatusId}`;
    if (done.has(key)) continue;
    // Covered by the frame's single arrow.
    if (grouped.has(t.toStatusId) && active.some((a) => a.id === t.fromStatusId)) continue;
    const a = placed.get(t.fromStatusId);
    const b = placed.get(t.toStatusId);
    if (!a || !b) continue;

    const r = route(a, b, bottomY);
    const reverseKey = `${t.toStatusId}>${t.fromStatusId}`;
    // Two-way moves off the main row become one double-headed straight line.
    const mergeable = r.type === 'straight' && (a.row === 1 || b.row === 1) && has.has(reverseKey);

    if (mergeable) {
      done.add(key);
      done.add(reverseKey);
      const forward = currentStatusId === t.fromStatusId;
      const backward = currentStatusId === t.toStatusId;
      const highlighted = forward || backward;
      const muted = !!currentStatusId && !highlighted;
      edges.push({
        id: `${t.fromStatusId}<>${t.toStatusId}`,
        source: t.fromStatusId,
        target: t.toStatusId,
        sourceHandle: `s-${r.sourceSide}`,
        targetHandle: `t-${r.targetSide}`,
        type: 'straight',
        // When highlighted, only show the arrow the current status can take.
        markerEnd: !highlighted || forward ? marker(forward) : undefined,
        markerStart: !highlighted || backward ? marker(backward) : undefined,
        style: edgeStyle(highlighted, muted),
      });
      continue;
    }

    done.add(key);
    const highlighted = currentStatusId === t.fromStatusId;
    const muted = !!currentStatusId && !highlighted;
    edges.push({
      id: key,
      source: t.fromStatusId,
      target: t.toStatusId,
      sourceHandle: `s-${r.sourceSide}`,
      targetHandle: `t-${r.targetSide}`,
      type: r.type,
      ...(r.type === 'smoothstep' ? { pathOptions: { offset: r.offset ?? 20, borderRadius: 10 } } : {}),
      ...(r.type === 'channel' ? { data: { centerY: r.centerY! } } : {}),
      markerEnd: marker(highlighted),
      style: edgeStyle(highlighted, muted, r.dashed),
      zIndex: highlighted ? 1 : 0,
    });
  }

  for (const id of grouped) {
    const muted = !!currentStatusId && !currentInGroup;
    edges.push({
      id: `${FRAME_ID}>${id}`,
      source: FRAME_ID,
      target: id,
      sourceHandle: `f-${id}`,
      targetHandle: 't-top',
      type: 'straight',
      markerEnd: marker(currentInGroup),
      style: edgeStyle(currentInGroup, muted),
      zIndex: currentInGroup ? 1 : 0,
    });
  }

  return { nodes, edges };
}
