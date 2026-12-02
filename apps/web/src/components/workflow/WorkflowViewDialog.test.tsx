// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { WorkflowData, WorkflowStatus } from '@/lib/types';
import { WorkflowViewDialog } from './WorkflowViewDialog';

beforeAll(() => {
  // React Flow measures its container; jsdom lacks these.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  if (!('DOMMatrixReadOnly' in globalThis)) {
    (globalThis as Record<string, unknown>).DOMMatrixReadOnly = class {
      m22 = 1;
      constructor() {}
    };
  }
});

const st = (key: string, name: string, position: number, isDefault = false): WorkflowStatus => ({
  id: `id-${key}`,
  projectId: 'p1',
  name,
  key,
  color: '#3366ff',
  position,
  isDefault,
  isClosed: false,
  autoDateField: null,
  autoDateAction: null,
});

const wf: WorkflowData = {
  statuses: [st('RECEIVED', 'Received', 0, true), st('ASSIGNED', 'Assigned', 1), st('DONE', 'Done', 2)],
  transitions: [
    { id: 't1', fromStatusKey: 'RECEIVED', toStatusKey: 'ASSIGNED', fromStatusId: 'id-RECEIVED', toStatusId: 'id-ASSIGNED' },
    { id: 't2', fromStatusKey: 'ASSIGNED', toStatusKey: 'DONE', fromStatusId: 'id-ASSIGNED', toStatusId: 'id-DONE' },
  ],
  assigneeRules: {},
  layout: null,
};

describe('WorkflowViewDialog', () => {
  it('shows the current status and marks it "You are here"', () => {
    render(<WorkflowViewDialog open onOpenChange={() => {}} workflow={wf} currentStatusId="id-ASSIGNED" title="Workflow · T-1" />);
    expect(screen.getByText('Workflow · T-1')).toBeInTheDocument();
    expect(screen.getByText(/Current status:/)).toHaveTextContent('Current status: Assigned');
    expect(screen.getByText('Received')).toBeInTheDocument();
    const badge = screen.getByText('You are here');
    expect(badge.closest('[data-highlight]')).toHaveAttribute('data-highlight', 'current');
  });

  it('handles an item with no status', () => {
    render(<WorkflowViewDialog open onOpenChange={() => {}} workflow={wf} currentStatusId={null} />);
    expect(screen.getByText('No status set yet.')).toBeInTheDocument();
    expect(screen.queryByText('You are here')).not.toBeInTheDocument();
  });

  it('handles a project with no workflow', () => {
    render(<WorkflowViewDialog open onOpenChange={() => {}} workflow={{ ...wf, statuses: [], transitions: [] }} currentStatusId={null} />);
    expect(screen.getByText('No workflow configured for this project.')).toBeInTheDocument();
  });
});
