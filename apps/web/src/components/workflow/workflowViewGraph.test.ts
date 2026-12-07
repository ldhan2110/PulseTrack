import { describe, it, expect } from 'vitest';
import type { WorkflowData, WorkflowStatus } from '@/lib/types';
import { buildViewGraph } from './workflowViewGraph';

const st = (key: string, position: number, opts: { isDefault?: boolean; isClosed?: boolean } = {}): WorkflowStatus => ({
  id: key,
  projectId: 'p1',
  name: key,
  key,
  color: '#3366ff',
  position,
  isDefault: !!opts.isDefault,
  isClosed: !!opts.isClosed,
  autoDateField: null,
  autoDateAction: null,
});

// Mirrors the API's default task workflow.
const pairs: [string, string][] = [
  ['RECEIVED', 'ASSIGNED'], ['ASSIGNED', 'IN_PROGRESS'], ['IN_PROGRESS', 'REVIEW'], ['REVIEW', 'DONE'],
  ['REVIEW', 'IN_PROGRESS'],
  ['ASSIGNED', 'ON_HOLD'], ['ON_HOLD', 'ASSIGNED'], ['IN_PROGRESS', 'ON_HOLD'], ['ON_HOLD', 'IN_PROGRESS'],
  ['REVIEW', 'ON_HOLD'], ['ON_HOLD', 'REVIEW'],
  ['ASSIGNED', 'REJECTED'], ['IN_PROGRESS', 'REJECTED'], ['REVIEW', 'REJECTED'],
  ['RECEIVED', 'CANCELED'], ['ASSIGNED', 'CANCELED'], ['IN_PROGRESS', 'CANCELED'], ['REVIEW', 'CANCELED'],
];
const wf: WorkflowData = {
  statuses: [
    st('RECEIVED', 0, { isDefault: true }), st('ASSIGNED', 1), st('IN_PROGRESS', 2), st('REVIEW', 3),
    st('DONE', 4, { isClosed: true }), st('ON_HOLD', 5), st('REJECTED', 6, { isClosed: true }), st('CANCELED', 7, { isClosed: true }),
  ],
  transitions: pairs.map(([f, t], i) => ({ id: `t${i}`, fromStatusKey: f, toStatusKey: t, fromStatusId: f, toStatusId: t })),
  assigneeRules: {},
  layout: null,
};

describe('buildViewGraph', () => {
  const { nodes, edges } = buildViewGraph(wf, 'ASSIGNED');
  const pos = (id: string) => nodes.find((n) => n.id === id)!.position;

  it('puts the main path on one row, On Hold below it, closed side statuses at the bottom', () => {
    const main = ['RECEIVED', 'ASSIGNED', 'IN_PROGRESS', 'REVIEW', 'DONE'].map(pos);
    expect(new Set(main.map((p) => p.y)).size).toBe(1);
    expect(main.map((p) => p.x)).toEqual([...main.map((p) => p.x)].sort((a, b) => a - b));
    expect(pos('ON_HOLD').y).toBeGreaterThan(main[0].y);
    expect(pos('ON_HOLD').x).toBe(pos('IN_PROGRESS').x);
    expect(pos('REJECTED').y).toBeGreaterThan(pos('ON_HOLD').y);
    expect(pos('REJECTED').x).toBe(pos('ASSIGNED').x);
    expect(pos('CANCELED').x).toBe(pos('REVIEW').x);
  });

  it('frames the active statuses and draws one arrow each to Rejected and Canceled', () => {
    expect(nodes.some((n) => n.type === 'groupFrame')).toBe(true);
    const intoRejected = edges.filter((e) => e.target === 'REJECTED');
    expect(intoRejected).toHaveLength(1);
    expect(intoRejected[0].source).toBe('__active_frame__');
    // Frame arrow + the separate Received → Canceled move.
    expect(edges.filter((e) => e.target === 'CANCELED').map((e) => e.source).sort()).toEqual(['RECEIVED', '__active_frame__']);
  });

  it('routes a line to a bottom-row status through the gap above that row, not through a neighbour', () => {
    const custom: WorkflowData = {
      ...wf,
      transitions: [
        ...wf.transitions,
        { id: 'x1', fromStatusKey: 'RECEIVED', toStatusKey: 'REJECTED', fromStatusId: 'RECEIVED', toStatusId: 'REJECTED' },
        { id: 'x2', fromStatusKey: 'REJECTED', toStatusKey: 'ASSIGNED', fromStatusId: 'REJECTED', toStatusId: 'ASSIGNED' },
      ],
    };
    const g = buildViewGraph(custom, 'RECEIVED');
    const p = (id: string) => g.nodes.find((n) => n.id === id)!.position;
    const toCanceled = g.edges.find((e) => e.source === 'RECEIVED' && e.target === 'CANCELED')!;
    expect(toCanceled.type).toBe('channel');
    expect(toCanceled.targetHandle).toBe('t-top');
    const centerY = (toCanceled.data as { centerY: number }).centerY;
    expect(centerY).toBeLessThan(p('CANCELED').y);
    expect(centerY).toBeGreaterThan(p('ON_HOLD').y + 58);
    const back = g.edges.find((e) => e.source === 'REJECTED' && e.target === 'ASSIGNED')!;
    expect(back.type).not.toBe('smoothstep');
  });

  it('merges two-way On Hold moves and dashes the move back', () => {
    expect(edges.filter((e) => [e.source, e.target].includes('ON_HOLD'))).toHaveLength(3);
    const back = edges.find((e) => e.source === 'REVIEW' && e.target === 'IN_PROGRESS')!;
    expect(back.style?.strokeDasharray).toBeDefined();
  });
});
