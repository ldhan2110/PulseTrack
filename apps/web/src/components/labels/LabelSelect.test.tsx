// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ProjectLabel } from '@/lib/types';
import { LabelSelect } from './LabelSelect';

// cmdk (inside the popover) needs these browser APIs, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= function () {};

const mk = (id: string, name: string, isActive = true): ProjectLabel => ({
  id, projectId: 'p1', name, color: '#123456', position: 0, isActive, createdAt: '', updatedAt: '',
});

const labels = [mk('l1', 'API'), mk('l2', 'UI'), mk('l3', 'Old', false)];

describe('LabelSelect', () => {
  it('shows selected active labels as chips and hides inactive ones', () => {
    render(<LabelSelect labels={labels} value={['l1', 'l3']} onChange={() => {}} />);
    expect(screen.getByText('API')).toBeTruthy();
    expect(screen.queryByText('Old')).toBeNull();
    expect(screen.queryByText('UI')).toBeNull();
  });

  it('removing a chip calls onChange without that id', () => {
    const onChange = vi.fn();
    render(<LabelSelect labels={labels} value={['l1', 'l2']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove label API' }));
    expect(onChange).toHaveBeenCalledWith(['l2']);
  });

  it('picker lists only active labels and toggles on select', () => {
    const onChange = vi.fn();
    render(<LabelSelect labels={labels} value={['l1']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add label' }));
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['API', 'UI']);
    fireEvent.click(options[1]);
    expect(onChange).toHaveBeenCalledWith(['l1', 'l2']);
  });

  it('disabled: no add button and no remove buttons', () => {
    render(<LabelSelect labels={labels} value={['l1']} onChange={() => {}} disabled />);
    expect(screen.queryByRole('button', { name: 'Add label' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove label API' })).toBeNull();
  });
});
