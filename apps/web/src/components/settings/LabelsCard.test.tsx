// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const setLabels = vi.fn((_pid: string, labels: unknown[]) => Promise.resolve(labels));
const deleteLabel = vi.fn((_pid: string, _id: string) => Promise.resolve({ deleted: true }));
const BASE_LABELS = [
  { id: 'l1', projectId: 'p1', name: 'API', color: '#ff0000', position: 0, isActive: true, createdAt: '', updatedAt: '' },
  { id: 'l2', projectId: 'p1', name: 'UI', color: '#00ff00', position: 1, isActive: true, createdAt: '', updatedAt: '' },
];
const getLabels = vi.fn((_pid: string): Promise<unknown[]> => Promise.resolve(BASE_LABELS));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/api', () => ({
  api: {
    getLabels: (pid: string) => getLabels(pid),
    setLabels: (pid: string, labels: unknown[]) => setLabels(pid, labels),
    deleteLabel: (pid: string, id: string) => deleteLabel(pid, id),
  },
}));

import { LabelsCard } from './LabelsCard';
import { validateLabelRows } from '@/lib/labels';

function renderCard(canManage = true, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <LabelsCard projectId="p1" canManage={canManage} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLabels.mockClear();
  deleteLabel.mockClear();
  getLabels.mockImplementation(() => Promise.resolve(BASE_LABELS));
});

describe('validateLabelRows', () => {
  it('rejects empty names, bad colors and duplicate active names', () => {
    expect(validateLabelRows([{ name: ' ', color: '#000000', isActive: true }])).toMatch(/empty/);
    expect(validateLabelRows([{ name: 'A', color: 'red', isActive: true }])).toMatch(/Invalid color/);
    expect(validateLabelRows([{ name: 'x'.repeat(21), color: '#000000', isActive: true }])).toMatch(/max 20/);
    expect(validateLabelRows([{ name: 'x'.repeat(20), color: '#000000', isActive: true }])).toBeNull();
    expect(
      validateLabelRows([
        { name: 'A', color: '#000000', isActive: true },
        { name: 'a ', color: '#111111', isActive: true },
      ]),
    ).toMatch(/Duplicate/);
  });

  it('rejects a duplicate name even when one of them is inactive', () => {
    expect(
      validateLabelRows([
        { name: 'A', color: '#000000', isActive: false },
        { name: 'A', color: '#111111', isActive: true },
      ]),
    ).toMatch(/Duplicate/);
  });
});

describe('LabelsCard', () => {
  it('lists the project labels', async () => {
    renderCard();
    expect(await screen.findByDisplayValue('API')).toBeTruthy();
    expect(screen.getByDisplayValue('UI')).toBeTruthy();
  });

  it('adds a label and saves the full list (new row without id)', async () => {
    renderCard();
    await screen.findByDisplayValue('API');
    fireEvent.click(screen.getByRole('button', { name: /Add label/ }));
    const inputs = screen.getAllByLabelText('Label name') as HTMLInputElement[];
    fireEvent.change(inputs[inputs.length - 1], { target: { value: 'Urgent' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(setLabels).toHaveBeenCalled());
    const [pid, payload] = setLabels.mock.calls[0];
    expect(pid).toBe('p1');
    expect(payload).toEqual([
      { id: 'l1', name: 'API', color: '#ff0000', isActive: true },
      { id: 'l2', name: 'UI', color: '#00ff00', isActive: true },
      { name: 'Urgent', color: '#3b82f6', isActive: true },
    ]);
  });

  it('removing a saved label deactivates it instead of dropping it', async () => {
    renderCard();
    await screen.findByDisplayValue('API');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove label' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setLabels).toHaveBeenCalled());
    expect(setLabels.mock.calls[0][1][0]).toEqual({ id: 'l1', name: 'API', color: '#ff0000', isActive: false });
  });

  it('refreshes ticket lists and detail pages after saving (so re-enabled labels reappear)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    renderCard(true, qc);
    await screen.findByDisplayValue('API');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove label' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setLabels).toHaveBeenCalled());
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    const keys = invalidate.mock.calls.map(([arg]) => JSON.stringify(arg?.queryKey));
    for (const k of [['tasks', 'p1'], ['task-by-key', 'p1'], ['task', 'p1'], ['bugs', 'p1'], ['bug-by-key', 'p1'], ['bug', 'p1'], ['my-tasks']]) {
      expect(keys).toContain(JSON.stringify(k));
    }
  });

  it('offers permanent delete only for saved inactive labels, with a usage warning', async () => {
    getLabels.mockImplementation(() =>
      Promise.resolve([
        ...BASE_LABELS,
        { id: 'l3', projectId: 'p1', name: 'Old', color: '#999999', position: 2, isActive: false, createdAt: '', updatedAt: '', _count: { tasks: 2, bugs: 1 } },
      ]),
    );
    renderCard();
    await screen.findByDisplayValue('Old');
    const buttons = screen.getAllByRole('button', { name: 'Delete label permanently' });
    expect(buttons).toHaveLength(1);

    fireEvent.click(buttons[0]);
    expect(await screen.findByText(/Delete “Old” permanently?/)).toBeTruthy();
    expect(screen.getByText(/removed from 2 tasks and 1 bug/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(deleteLabel).toHaveBeenCalledWith('p1', 'l3'));
  });

  it('is read-only without manage permission', async () => {
    renderCard(false);
    const input = (await screen.findByDisplayValue('API')) as HTMLInputElement;
    expect(input).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});
