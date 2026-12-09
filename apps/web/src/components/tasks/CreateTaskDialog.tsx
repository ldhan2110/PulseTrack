import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogBody,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/tasks/RichTextEditor';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCreateTask } from '@/hooks/useTasks';
import { useProject } from '@/hooks/useProjects';
import { isFieldVisible } from '@/lib/fieldConfig';
import { LabelSelect } from '@/components/labels/LabelSelect';
import { useLabels } from '@/hooks/useLabels';
import type { Member, Sprint, Priority } from '@/lib/types';

// FieldGroup + Field composition per shadcn skill rules
function FieldGroup({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-4">{children}</div>;
}

function Field({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-1.5">{children}</div>;
}

function FieldLabel({
  htmlFor,
  children,
  required,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label htmlFor={htmlFor} className="text-[13px] font-semibold leading-none">
      {children}
      {required && <span className="text-destructive ml-0.5">*</span>}
    </label>
  );
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

const PRIORITY_OPTIONS: { value: Priority; label: string; color: string }[] = [
  { value: 'LOW',      label: 'Low',      color: '#6b7280' },
  { value: 'MEDIUM',   label: 'Medium',   color: '#3b82f6' },
  { value: 'HIGH',     label: 'High',     color: '#f59e0b' },
  { value: 'CRITICAL', label: 'Critical', color: '#ef4444' },
  { value: 'BLOCKER',  label: 'Blocker',  color: '#7c3aed' },
];

interface CreateTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  members: Member[];
  sprints: Sprint[];
}

interface FormErrors {
  title?: string;
  storyPoints?: string;
  taskTypeId?: string;
  taskCategoryId?: string;
}

export function CreateTaskDialog({
  open,
  onOpenChange,
  projectId,
  members,
  sprints,
}: CreateTaskDialogProps) {
  const createTask = useCreateTask(projectId);
  const { data: project } = useProject(projectId);
  const cfg = project?.fieldConfig;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [editorKey, setEditorKey] = useState(0);
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [storyPoints, setStoryPoints] = useState('');
  const [sprintId, setSprintId] = useState<string>('');
  const [priority, setPriority] = useState<Priority | ''>('');
  const [taskTypeId, setTaskTypeId] = useState<string>('');
  const [taskCategoryId, setTaskCategoryId] = useState<string>('');
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const { data: projectLabels = [] } = useLabels(open ? projectId : undefined);
  const [errors, setErrors] = useState<FormErrors>({});
  const [assigneeOpen, setAssigneeOpen] = useState(false);

  const { data: taskTypes = [] } = useQuery({
    queryKey: ['task-types', projectId],
    queryFn: () => api.getTaskTypes(projectId),
    enabled: !!projectId && open,
  });
  const activeTaskTypes = useMemo(() => taskTypes.filter((t) => t.isActive), [taskTypes]);

  const { data: taskCategories = [] } = useQuery({
    queryKey: ['task-categories', projectId],
    queryFn: () => api.getTaskCategories(projectId),
    enabled: !!projectId && open,
  });
  const activeTaskCategories = useMemo(
    () => taskCategories.filter((c) => c.isActive),
    [taskCategories],
  );

  const selectedMember = useMemo(() => {
    if (!assigneeId || assigneeId === 'unassigned') return null;
    return members.find((m) => m.userId === assigneeId) ?? null;
  }, [assigneeId, members]);

  const assigneeLabel = selectedMember?.user.name ?? selectedMember?.user.username ?? 'Unassigned';

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setEditorKey((k) => k + 1);
    setAssigneeId('');
    setStoryPoints('');
    setSprintId('');
    setPriority('');
    setTaskTypeId('');
    setTaskCategoryId('');
    setLabelIds([]);
    setErrors({});
  };

  const handleOpenChange = (val: boolean) => {
    if (!val) resetForm();
    onOpenChange(val);
  };

  const validate = (): boolean => {
    const newErrors: FormErrors = {};
    if (!title.trim()) {
      newErrors.title = 'Title is required';
    } else if (title.trim().length < 3) {
      newErrors.title = 'Title must be at least 3 characters';
    }
    if (storyPoints !== '') {
      const pts = Number(storyPoints);
      if (isNaN(pts) || pts < 1 || pts > 100) {
        newErrors.storyPoints = 'Story points must be between 1 and 100';
      }
    }
    if (isFieldVisible(cfg, 'taskType') && !taskTypeId) {
      newErrors.taskTypeId = 'Ticket type is required';
    }
    if (isFieldVisible(cfg, 'taskCategory') && !taskCategoryId) {
      newErrors.taskCategoryId = 'Task type is required';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    createTask.mutate(
      {
        title: title.trim(),
        description: description && description !== '<p></p>' ? description : undefined,
        assigneeId: assigneeId && assigneeId !== 'unassigned' ? assigneeId : undefined,
        storyPoints: storyPoints !== '' ? Number(storyPoints) : undefined,
        sprintId: sprintId && sprintId !== 'none' ? sprintId : undefined,
        priority: priority || undefined,
        taskTypeId: taskTypeId || undefined,
        taskCategoryId: taskCategoryId || undefined,
        labelIds: labelIds.length > 0 ? labelIds : undefined,
      },
      {
        onSuccess: () => {
          resetForm();
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="w-full max-w-[50vw] max-h-[80vh] flex flex-col" style={{maxWidth: "50vw"}}>
        <DialogHeader>
          <DialogTitle>Create Task</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <DialogBody className="overflow-y-auto flex-1 pr-2 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="task-title" required>Title</FieldLabel>
              <Input
                id="task-title"
                placeholder="Task title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
                aria-invalid={!!errors.title}
              />
              {errors.title && (
                <p className="text-xs text-destructive">{errors.title}</p>
              )}
            </Field>

            <Field>
              <FieldLabel>Description</FieldLabel>
              <RichTextEditor
                key={editorKey}
                initialContent=""
                onSave={() => {}}
                editable={true}
                alwaysEditing={true}
                placeholder="Add a description (optional)"
                onChange={setDescription}
              />
            </Field>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
              {isFieldVisible(cfg, 'storyPoints') && (
              <Field>
                <FieldLabel htmlFor="task-points">Story Points</FieldLabel>
                <Input
                  id="task-points"
                  type="number"
                  min={1}
                  max={100}
                  placeholder="—"
                  className="h-8"
                  value={storyPoints}
                  onChange={(e) => setStoryPoints(e.target.value)}
                  aria-invalid={!!errors.storyPoints}
                />
                {errors.storyPoints && (
                  <p className="text-xs text-destructive">{errors.storyPoints}</p>
                )}
              </Field>
              )}

              {isFieldVisible(cfg, 'taskType') && (
              <Field>
                <FieldLabel>Ticket Type <span className="text-destructive">*</span></FieldLabel>
                <Select value={taskTypeId} onValueChange={setTaskTypeId}>
                  <SelectTrigger className="h-8 w-full" aria-invalid={!!errors.taskTypeId}>
                    <SelectValue placeholder="Select a type" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeTaskTypes.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.taskTypeId && (
                  <p className="text-xs text-destructive">{errors.taskTypeId}</p>
                )}
              </Field>
              )}

              {isFieldVisible(cfg, 'taskCategory') && (
              <Field>
                <FieldLabel>Task Type <span className="text-destructive">*</span></FieldLabel>
                <Select value={taskCategoryId} onValueChange={setTaskCategoryId}>
                  <SelectTrigger className="h-8 w-full" aria-invalid={!!errors.taskCategoryId}>
                    <SelectValue placeholder="Select a task type" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeTaskCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.taskCategoryId && (
                  <p className="text-xs text-destructive">{errors.taskCategoryId}</p>
                )}
              </Field>
              )}

              {isFieldVisible(cfg, 'priority') && (
              <Field>
                <FieldLabel>Priority</FieldLabel>
                <Select value={priority || 'none'} onValueChange={(val) => setPriority(val === 'none' ? '' : val as Priority)}>
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue placeholder="None (optional)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      <span className="text-muted-foreground">None</span>
                    </SelectItem>
                    {PRIORITY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="inline-block size-2 rounded-full"
                            style={{ backgroundColor: opt.color }}
                          />
                          <span style={{ color: opt.color }}>{opt.label}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              )}

              {isFieldVisible(cfg, 'assignee') && (
              <Field>
                <FieldLabel>Assignee</FieldLabel>
                <Popover open={assigneeOpen} onOpenChange={setAssigneeOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={assigneeOpen}
                      className="h-8 justify-between font-normal"
                    >
                      {selectedMember ? (
                        <span className="flex items-center gap-2 truncate text-sm">
                          <Avatar className="size-5 shrink-0">
                            {selectedMember.user.imageUrl && <AvatarImage src={selectedMember.user.imageUrl} alt={assigneeLabel} />}
                            <AvatarFallback className="text-[9px]">{getInitials(assigneeLabel)}</AvatarFallback>
                          </Avatar>
                          {assigneeLabel}
                        </span>
                      ) : (
                        <span className="truncate text-sm text-muted-foreground">Unassigned</span>
                      )}
                      <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-50 p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Search members..." />
                      <CommandList className="max-h-48 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border">
                        <CommandEmpty>No members found.</CommandEmpty>
                        <CommandGroup>
                          <CommandItem
                            value="unassigned"
                            onSelect={() => {
                              setAssigneeId('');
                              setAssigneeOpen(false);
                            }}
                          >
                            <Check
                              className={cn(
                                'mr-2 size-4',
                                !assigneeId ? 'opacity-100' : 'opacity-0',
                              )}
                            />
                            <span className="text-muted-foreground">Unassigned</span>
                          </CommandItem>
                          {members.map((member) => (
                            <CommandItem
                              key={member.userId}
                              value={member.user.name ?? member.user.username}
                              onSelect={() => {
                                setAssigneeId(member.userId);
                                setAssigneeOpen(false);
                              }}
                            >
                              <Check
                                className={cn(
                                  'size-4',
                                  assigneeId === member.userId ? 'opacity-100' : 'opacity-0',
                                )}
                              />
                              <Avatar className="size-5">
                                {member.user.imageUrl && <AvatarImage src={member.user.imageUrl} alt={member.user.name ?? member.user.username} />}
                                <AvatarFallback className="text-[9px]">
                                  {getInitials(member.user.name ?? member.user.username)}
                                </AvatarFallback>
                              </Avatar>
                              {member.user.name ?? member.user.username}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </Field>
              )}

              {isFieldVisible(cfg, 'sprint') && (
              <Field>
                <FieldLabel>Sprint</FieldLabel>
                <Select value={sprintId || 'none'} onValueChange={setSprintId}>
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue placeholder="None (backlog)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None (backlog)</SelectItem>
                    {sprints.map((sprint) => (
                      <SelectItem key={sprint.id} value={sprint.id}>
                        {sprint.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              )}
            </div>

            {isFieldVisible(cfg, 'labels') && (
            <Field>
              <FieldLabel>Labels</FieldLabel>
              <LabelSelect labels={projectLabels} value={labelIds} onChange={setLabelIds} />
            </Field>
            )}
          </FieldGroup>
          </DialogBody>

          <DialogFooter className="shrink-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
              disabled={createTask.isPending}
            >
              Discard
            </Button>
            <Button type="submit" disabled={createTask.isPending}>
              {createTask.isPending ? 'Creating...' : 'Create Task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
