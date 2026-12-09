import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Plus, Tag, Trash2, Undo2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { api } from '@/lib/api';
import { useLabels } from '@/hooks/useLabels';
import { DEFAULT_LABEL_COLOR, HEX_COLOR_RE, LABEL_NAME_MAX, labelsQueryKey, validateLabelRows } from '@/lib/labels';
import type { ProjectLabel, SetLabelItem } from '@/lib/types';
import { LabelChip } from '@/components/labels/LabelChip';

interface Props {
  projectId: string;
  canManage: boolean;
}

interface Row extends SetLabelItem {
  key: string;
}

// Per-project ticket queries whose payload carries labels (prefix match on [key, projectId]).
const TICKET_QUERY_KEYS = ['tasks', 'task', 'task-by-key', 'bugs', 'bug', 'bug-by-key', 'dashboard'] as const;

let rowSeq = 0;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function usageText(label: ProjectLabel | null): string {
  const tasks = label?._count?.tasks ?? 0;
  const bugs = label?._count?.bugs ?? 0;
  if (tasks + bugs === 0) return 'It is not on any task or bug.';
  return `It will be removed from ${plural(tasks, 'task')} and ${plural(bugs, 'bug')}. Activity history keeps the old name.`;
}
const toRows = (labels: ProjectLabel[]): Row[] =>
  labels.map((l) => ({ key: l.id, id: l.id, name: l.name, color: l.color, isActive: l.isActive }));

export function LabelsCard({ projectId, canManage }: Props) {
  const { data: labels = [], dataUpdatedAt } = useLabels(projectId);
  // Re-mount the editor whenever fresh data arrives so its local rows reset.
  return <LabelsEditor key={dataUpdatedAt} projectId={projectId} canManage={canManage} labels={labels} />;
}

function LabelsEditor({ projectId, canManage, labels }: Props & { labels: ProjectLabel[] }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>(() => toRows(labels));
  const [dirty, setDirty] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<ProjectLabel | null>(null);

  // Deactivating hides a label on tickets, re-enabling brings it back and deleting removes
  // it, so every cached ticket view (lists, detail pages, My Tasks) must refetch its labels.
  const refreshTickets = () => {
    for (const key of TICKET_QUERY_KEYS) {
      void qc.invalidateQueries({ queryKey: [key, projectId] });
    }
    void qc.invalidateQueries({ queryKey: ['my-tasks'] });
  };

  const save = useMutation({
    mutationFn: (items: SetLabelItem[]) => api.setLabels(projectId, items),
    onSuccess: (data) => {
      qc.setQueryData(labelsQueryKey(projectId), data);
      refreshTickets();
      toast.success('Labels saved');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (labelId: string) => api.deleteLabel(projectId, labelId),
    onSuccess: () => {
      setConfirmDelete(null);
      void qc.invalidateQueries({ queryKey: labelsQueryKey(projectId) });
      refreshTickets();
      toast.success('Label deleted');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const update = (key: string, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const move = (idx: number, dir: -1 | 1) => {
    setRows((rs) => {
      const j = idx + dir;
      if (j < 0 || j >= rs.length) return rs;
      const next = [...rs];
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
    setDirty(true);
  };

  const addRow = () => {
    rowSeq += 1;
    setRows((rs) => [...rs, { key: `new-${rowSeq}`, name: '', color: DEFAULT_LABEL_COLOR, isActive: true }]);
    setDirty(true);
  };

  const removeRow = (row: Row) => {
    if (row.id) {
      update(row.key, { isActive: !row.isActive });
    } else {
      setRows((rs) => rs.filter((r) => r.key !== row.key));
      setDirty(true);
    }
  };

  const error = validateLabelRows(rows);

  const handleSave = () => {
    if (error) {
      toast.error(error);
      return;
    }
    save.mutate(
      rows.map(({ id, name, color, isActive }) => ({ ...(id ? { id } : {}), name: name.trim(), color, isActive })),
    );
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Tag className="size-5 text-muted-foreground" />
          <CardTitle>Labels</CardTitle>
        </div>
        <CardDescription>
          Colored labels you can attach to tasks and bugs to show what they are about, and to filter by.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.length === 0 && <p className="text-sm text-muted-foreground">No labels yet.</p>}
        <div className="flex flex-col gap-2">
          {rows.map((row, idx) => {
            const locked = !canManage || !row.isActive;
            // Permanent delete is offered only for labels already saved as inactive.
            const saved = row.id ? labels.find((l) => l.id === row.id) : undefined;
            return (
              <div key={row.key} className="flex items-center gap-2" data-testid="label-row">
                <input
                  type="color"
                  aria-label="Label color"
                  value={HEX_COLOR_RE.test(row.color) ? row.color : DEFAULT_LABEL_COLOR}
                  onChange={(e) => update(row.key, { color: e.target.value })}
                  disabled={locked}
                  className="h-8 w-8 shrink-0 cursor-pointer rounded border bg-transparent p-0.5 disabled:cursor-not-allowed"
                />
                <Input
                  aria-label="Label color hex"
                  value={row.color}
                  onChange={(e) => update(row.key, { color: e.target.value })}
                  disabled={locked}
                  className="h-8 w-24 font-mono text-xs"
                />
                <Input
                  aria-label="Label name"
                  maxLength={LABEL_NAME_MAX}
                  placeholder="Label name"
                  value={row.name}
                  onChange={(e) => update(row.key, { name: e.target.value })}
                  disabled={locked}
                  className="h-8 flex-1"
                />
                <div className="hidden w-28 shrink-0 sm:block">
                  {row.name.trim() && HEX_COLOR_RE.test(row.color) && (
                    <LabelChip label={{ name: row.name.trim(), color: row.color, isActive: row.isActive }} />
                  )}
                </div>
                {canManage && (
                  <div className="flex shrink-0 items-center">
                    <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)}>
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Move down" disabled={idx === rows.length - 1} onClick={() => move(idx, 1)}>
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label={row.id && !row.isActive ? 'Restore label' : 'Remove label'}
                      onClick={() => removeRow(row)}
                    >
                      {row.id && !row.isActive ? <Undo2 className="size-3.5" /> : <Trash2 className="size-3.5" />}
                    </Button>
                    {saved?.isActive === false && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 text-destructive hover:text-destructive"
                        aria-label="Delete label permanently"
                        title={dirty ? 'Save or discard your changes first' : 'Delete permanently'}
                        disabled={dirty || remove.isPending}
                        onClick={() => setConfirmDelete(saved)}
                      >
                        <XCircle className="size-3.5" />
                      </Button>
                    )}
                    {/* keep a 4th slot on every row so inputs and icons line up */}
                    {saved?.isActive !== false && <span className="size-7 shrink-0" aria-hidden="true" />}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {canManage && (
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="outline" size="sm" className="gap-1" onClick={addRow}>
              <Plus className="size-3.5" />
              Add label
            </Button>
            <div className="flex items-center gap-2">
              {dirty && error && <span className="text-xs text-destructive">{error}</span>}
              <Button type="button" size="sm" disabled={!dirty || save.isPending} onClick={handleSave}>
                {save.isPending ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Removing a saved label deactivates it: it is hidden from all tickets and can no longer be picked. Restore it to show it again,
          or delete it permanently.
        </p>
        <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && !remove.isPending && setConfirmDelete(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{confirmDelete?.name}” permanently?</AlertDialogTitle>
              <AlertDialogDescription>
                {usageText(confirmDelete)}
                <span className="mt-2 block font-medium text-destructive">This can’t be undone.</span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={remove.isPending}
                onClick={(e) => {
                  e.preventDefault();
                  if (confirmDelete) remove.mutate(confirmDelete.id);
                }}
              >
                {remove.isPending ? 'Deleting…' : 'Delete permanently'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
