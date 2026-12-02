import { describe, it, expect } from 'vitest';
import type { WorkflowData, WorkflowStatus } from '@/lib/types';
import { buildEdges, buildNodes, layoutStatuses, COL_WIDTH } from './workflowGraph';

const st = (key: string, position: number, extra: Partial<WorkflowStatus> = {}): WorkflowStatus => ({
  id: `id-${key}`,
  projectId: 'p1',
  name: key,
  key,
  color: '#888888',
  position,
  isDefault: false,
  isClosed: false,
  autoDateField: null,
  autoDateAction: null,
  ...extra,
});

const tr = (from: string, to: string) => ({
  id: `${from}-${to}`,
  fromStatusKey: from,
  toStatusKey: to,
  fromStatusId: `id-${from}`,
  toStatusId: `id-${to}`,
});

// Mirrors the seeded default task workflow (subset).
const wf: WorkflowData = {
  statuses: [
    st('RECEIVED', 0, { isDefault: true }),
    st('ASSIGNED', 1),
    st('IN_PROGRESS', 2),
    st('REVIEW', 3),
    st('DONE', 4, { isClosed: true }),
    st('ON_HOLD', 5),
    st('ORPHAN', 6),
  ],
  transitions: [
    tr('RECEIVED', 'ASSIGNED'),
    tr('ASSIGNED', 'IN_PROGRESS'),
    tr('IN_PROGRESS', 'REVIEW'),
    tr('REVIEW', 'DONE'),
    tr('REVIEW', 'IN_PROGRESS'),
    tr('IN_PROGRESS', 'ON_HOLD'),
    tr('ON_HOLD', 'IN_PROGRESS'),
  ],
  assigneeRules: {},
  layout: null,
};

describe('layoutStatuses', () => {
  it('auto-places by BFS depth from the default status with no overlaps', () => {
    const pos = layoutStatuses(wf);
    expect(pos.RECEIVED.x).toBe(0);
    expect(pos.ASSIGNED.x).toBe(COL_WIDTH);
    expect(pos.IN_PROGRESS.x).toBe(2 * COL_WIDTH);
    // REVIEW and ON_HOLD share depth 3 → same column, different rows
    expect(pos.REVIEW.x).toBe(pos.ON_HOLD.x);
    expect(pos.REVIEW.y).not.toBe(pos.ON_HOLD.y);
    // unreachable status goes after the deepest column
    expect(pos.ORPHAN.x).toBeGreaterThan(pos.DONE.x);
    const keys = Object.values(pos).map((p) => `${p.x}:${p.y}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('respects saved positions and fills only the missing ones', () => {
    const pos = layoutStatuses({ ...wf, layout: { RECEIVED: { x: 500, y: 40 } } });
    expect(pos.RECEIVED).toEqual({ x: 500, y: 40 });
    expect(pos.ASSIGNED).toBeDefined();
  });
});

describe('highlighting', () => {
  it('marks current, reachable next, and dims the rest', () => {
    const nodes = buildNodes(wf, { currentStatusId: 'id-IN_PROGRESS' });
    const hl = Object.fromEntries(nodes.map((n) => [n.id, (n.data as { highlight?: string }).highlight]));
    expect(hl['id-IN_PROGRESS']).toBe('current');
    expect(hl['id-REVIEW']).toBe('next');
    expect(hl['id-ON_HOLD']).toBe('next');
    expect(hl['id-RECEIVED']).toBe('dim');
    expect(hl['id-DONE']).toBe('dim');
  });

  it('has no highlight when there is no current status (editor mode)', () => {
    const nodes = buildNodes(wf);
    expect(nodes.every((n) => (n.data as { highlight?: string }).highlight === undefined)).toBe(true);
  });

  it('animates only edges leaving the current status', () => {
    const edges = buildEdges(wf, { currentStatusId: 'id-REVIEW' });
    const animated = edges.filter((e) => e.animated).map((e) => e.target).sort();
    expect(animated).toEqual(['id-DONE', 'id-IN_PROGRESS']);
  });
});
