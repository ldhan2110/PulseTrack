import { describe, it, expect } from 'vitest';
import type { ColumnFiltersState } from '@tanstack/react-table';
import { describeLabelChange, labelFilterFn, NO_LABEL, ticketLabelIds, ticketLabels } from './labels';
import { columnFiltersToSavedFilterData, savedFilterDataToColumnFilters } from './filter-utils';
import { matchesFilters } from '@/components/tasks/TaskFilters';
import { FIELD_DEFS, isFieldVisible } from './fieldConfig';
import type { ProjectLabel, Task } from './types';

const label = (id: string, name: string): ProjectLabel => ({
  id, projectId: 'p1', name, color: '#000000', position: 0, isActive: true, createdAt: '', updatedAt: '',
});

const task = (labelIds: string[]): Task =>
  ({
    id: 't', title: 'T', taskKey: 'P-1', workflowStatusId: null, assigneeId: null, sprintId: null,
    labels: labelIds.map((id) => ({ label: label(id, id) })),
  }) as unknown as Task;

describe('ticketLabels', () => {
  it('flattens the join shape and tolerates missing labels', () => {
    expect(ticketLabels({ labels: [{ label: label('a', 'A') }] }).map((l) => l.name)).toEqual(['A']);
    expect(ticketLabelIds(undefined)).toEqual([]);
    expect(ticketLabelIds({})).toEqual([]);
  });

  it('never returns inactive labels', () => {
    const inactive = { ...label('b', 'Old'), isActive: false };
    expect(
      ticketLabels({ labels: [{ label: label('a', 'A') }, { label: inactive }] }).map((l) => l.name),
    ).toEqual(['A']);
  });
});

describe('describeLabelChange', () => {
  it('describes added and removed labels', () => {
    expect(describeLabelChange('', 'API')).toBe('added label "API"');
    expect(describeLabelChange('API,UI', 'API')).toBe('removed label "UI"');
    expect(describeLabelChange('UI', 'API, DB')).toBe('added labels "API", "DB", removed label "UI"');
    expect(describeLabelChange('API', '')).toBe('cleared labels');
  });
});

describe('labelFilterFn', () => {
  const row = (v: unknown) => ({ getValue: () => v });
  it('matches any selected label (ids or join rows)', () => {
    expect(labelFilterFn(row(['a', 'b']), 'labels', ['b'])).toBe(true);
    expect(labelFilterFn(row([{ label: label('a', 'A') }]), 'labels', ['a'])).toBe(true);
    expect(labelFilterFn(row(['a']), 'labels', ['c'])).toBe(false);
  });
  it('NO_LABEL matches unlabeled tickets only', () => {
    expect(labelFilterFn(row([]), 'labels', [NO_LABEL])).toBe(true);
    expect(labelFilterFn(row(['a']), 'labels', [NO_LABEL])).toBe(false);
  });
  it('empty filter matches everything', () => {
    expect(labelFilterFn(row(['a']), 'labels', [])).toBe(true);
  });
  it('matchesFilters handles the labels column filter', () => {
    const filters: ColumnFiltersState = [{ id: 'labels', value: ['a'] }];
    expect(matchesFilters(task(['a']), filters, '')).toBe(true);
    expect(matchesFilters(task(['b']), filters, '')).toBe(false);
  });
});

describe('saved filter round trip', () => {
  it('keeps labels', () => {
    const data = columnFiltersToSavedFilterData([{ id: 'labels', value: ['a', 'b'] }], '');
    expect(data).toEqual({ labels: ['a', 'b'] });
    expect(savedFilterDataToColumnFilters(data).columnFilters).toEqual([{ id: 'labels', value: ['a', 'b'] }]);
  });
});

describe('labels field config', () => {
  it('is listed and visible by default', () => {
    expect(FIELD_DEFS.some((d) => d.key === 'labels')).toBe(true);
    expect(isFieldVisible(undefined, 'labels')).toBe(true);
    expect(isFieldVisible({ labels: false }, 'labels')).toBe(false);
  });
});
