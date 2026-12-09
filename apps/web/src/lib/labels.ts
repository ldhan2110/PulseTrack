import type { ProjectLabel, SetLabelItem, TicketLabelLink } from './types';

/**
 * Flatten the API join shape (`labels: { label }[]`) into a plain label list.
 * Inactive labels are never shown on tickets (the API already omits them; this is a safety net).
 */
export function ticketLabels(t: { labels?: TicketLabelLink[] | null } | null | undefined): ProjectLabel[] {
  return (t?.labels ?? [])
    .map((l) => l.label)
    .filter((l): l is ProjectLabel => !!l && l.isActive !== false);
}

export function ticketLabelIds(t: { labels?: TicketLabelLink[] | null } | null | undefined): string[] {
  return ticketLabels(t).map((l) => l.id);
}

export const DEFAULT_LABEL_COLOR = '#3b82f6';

/** Max label name length (after trimming). Keep in sync with apps/api/src/labels/label-assign.util.ts. */
export const LABEL_NAME_MAX = 20;

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const labelsQueryKey = (projectId: string) => ['labels', projectId] as const;

const splitNames = (v: string | null | undefined): string[] =>
  (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Activity-log text for a 'labels' history entry. Old/new values are comma-joined label names.
 * e.g. `added label "API", removed label "UI"`.
 */
export function describeLabelChange(oldValue: string | null | undefined, newValue: string | null | undefined): string {
  const before = splitNames(oldValue);
  const after = splitNames(newValue);
  const added = after.filter((n) => !before.includes(n));
  const removed = before.filter((n) => !after.includes(n));
  if (after.length === 0 && before.length > 0) return 'cleared labels';
  const quote = (names: string[]) => names.map((n) => `"${n}"`).join(', ');
  const parts: string[] = [];
  if (added.length) parts.push(`added label${added.length > 1 ? 's' : ''} ${quote(added)}`);
  if (removed.length) parts.push(`removed label${removed.length > 1 ? 's' : ''} ${quote(removed)}`);
  return parts.length ? parts.join(', ') : 'changed labels';
}

/** Filter value meaning "tickets without any label". */
export const NO_LABEL = '__none__';

/**
 * Matches when the ticket has ANY of the selected labels (or has no label when NO_LABEL is selected).
 * The row value may be label ids or the API join rows ({ label }).
 */
export const labelFilterFn = (row: { getValue: (id: string) => unknown }, columnId: string, filterValue: string[]) => {
  if (!filterValue || filterValue.length === 0) return true;
  const raw = (row.getValue(columnId) as (string | TicketLabelLink)[] | null | undefined) ?? [];
  const ids = raw
    .map((v) => (typeof v === 'string' ? v : v?.label?.id))
    .filter((v): v is string => !!v);
  if (filterValue.includes(NO_LABEL) && ids.length === 0) return true;
  return ids.some((id) => filterValue.includes(id));
};

/** Validate label-editor rows; returns an error message or null. */
export function validateLabelRows(rows: SetLabelItem[]): string | null {
  const seen = new Set<string>();
  for (const r of rows) {
    const name = r.name.trim();
    if (!name) return 'Label names cannot be empty';
    if (name.length > LABEL_NAME_MAX) return `"${name}" is too long (max ${LABEL_NAME_MAX} characters)`;
    if (!HEX_COLOR_RE.test(r.color)) return `Invalid color for "${name}" (use #rrggbb)`;
    // Names are unique per project across active and inactive labels (DB unique index).
    const k = name.toLowerCase();
    if (seen.has(k)) return `Duplicate label "${name}"`;
    seen.add(k);
  }
  return null;
}
