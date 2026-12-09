import { formatDistanceToNow, format } from 'date-fns';
import {
  ArrowRight, UserCheck, Milestone, Star, Pencil,
  MessageSquare, MessageSquareDiff, MessageSquareX,
  FileText, ListChecks, Paperclip, CalendarDays, Tag, Clock,
  Eye, EyeOff, Tags,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import { cn } from '@/lib/utils';
import type { TaskHistoryEntry, Member, Sprint } from '@/lib/types';
import { describeLabelChange } from '@/lib/labels';

const COMMENT_HTML_FIELDS = ['comment_added', 'comment_edited', 'comment_deleted'];

const STATUS_LABELS: Record<string, string> = {
  BACKLOG: 'Backlog',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
  BLOCKED: 'Blocked',
};

interface FieldConfig {
  icon: React.ElementType;
  color: string;
  bg: string;
}

const FIELD_CONFIG: Record<string, FieldConfig> = {
  status: { icon: ArrowRight, color: 'text-blue-600', bg: 'bg-blue-100 dark:bg-blue-900/40' },
  assigneeId: { icon: UserCheck, color: 'text-violet-600', bg: 'bg-violet-100 dark:bg-violet-900/40' },
  sprintId: { icon: Milestone, color: 'text-orange-600', bg: 'bg-orange-100 dark:bg-orange-900/40' },
  storyPoints: { icon: Star, color: 'text-amber-600', bg: 'bg-amber-100 dark:bg-amber-900/40' },
  title: { icon: Pencil, color: 'text-gray-600', bg: 'bg-gray-100 dark:bg-gray-800' },
  comment_added: { icon: MessageSquare, color: 'text-green-600', bg: 'bg-green-100 dark:bg-green-900/40' },
  comment_edited: { icon: MessageSquareDiff, color: 'text-yellow-600', bg: 'bg-yellow-100 dark:bg-yellow-900/40' },
  comment_deleted: { icon: MessageSquareX, color: 'text-red-600', bg: 'bg-red-100 dark:bg-red-900/40' },
  description: { icon: FileText, color: 'text-indigo-600', bg: 'bg-indigo-100 dark:bg-indigo-900/40' },
  acceptanceCriteria: { icon: ListChecks, color: 'text-teal-600', bg: 'bg-teal-100 dark:bg-teal-900/40' },
  attachment_added: { icon: Paperclip, color: 'text-sky-600', bg: 'bg-sky-100 dark:bg-sky-900/40' },
  attachment_deleted: { icon: Paperclip, color: 'text-red-600', bg: 'bg-red-100 dark:bg-red-900/40' },
  priority:         { icon: Tag,           color: 'text-purple-600', bg: 'bg-purple-100 dark:bg-purple-900/40' },
  taskType:         { icon: Tag,           color: 'text-pink-600',   bg: 'bg-pink-100 dark:bg-pink-900/40' },
  labels:           { icon: Tags,          color: 'text-fuchsia-600',bg: 'bg-fuchsia-100 dark:bg-fuchsia-900/40' },
  plannedStartDate: { icon: CalendarDays,  color: 'text-cyan-600',   bg: 'bg-cyan-100 dark:bg-cyan-900/40' },
  plannedEndDate:   { icon: CalendarDays,  color: 'text-amber-600',  bg: 'bg-amber-100 dark:bg-amber-900/40' },
  actualStartDate:  { icon: CalendarDays,  color: 'text-green-600',  bg: 'bg-green-100 dark:bg-green-900/40' },
  actualEndDate:    { icon: CalendarDays,  color: 'text-emerald-600',bg: 'bg-emerald-100 dark:bg-emerald-900/40' },
  timeLog:          { icon: Clock,         color: 'text-emerald-600',bg: 'bg-emerald-100 dark:bg-emerald-900/40' },
  estimatedMinutes: { icon: Clock,         color: 'text-blue-600',   bg: 'bg-blue-100 dark:bg-blue-900/40' },
  watcher_added:    { icon: Eye,           color: 'text-green-600',  bg: 'bg-green-100 dark:bg-green-900/40' },
  watcher_removed:  { icon: EyeOff,        color: 'text-red-600',    bg: 'bg-red-100 dark:bg-red-900/40' },
};

const DEFAULT_CONFIG: FieldConfig = {
  icon: ArrowRight,
  color: 'text-gray-600',
  bg: 'bg-gray-100 dark:bg-gray-800',
};

function buildDescription(
  entry: TaskHistoryEntry,
  members?: Member[],
  sprints?: Sprint[],
): string {
  const { field, newValue, oldValue } = entry;
  switch (field) {
    case 'status':
      return `moved to ${newValue ? (STATUS_LABELS[newValue] ?? newValue) : 'unknown'}`;
    case 'assigneeId': {
      if (!newValue) return 'removed assignee';
      const member = members?.find((m) => m.userId === newValue);
      return `assigned to ${member?.user.name ?? member?.user.username ?? newValue}`;
    }
    case 'sprintId': {
      if (!newValue) return 'removed from sprint';
      const sprint = sprints?.find((s) => s.id === newValue);
      return `moved to sprint ${sprint?.name ?? newValue}`;
    }
    case 'storyPoints':
      return !newValue ? 'cleared story points' : `set story points to ${newValue}`;
    case 'taskType':
      return !newValue ? 'cleared ticket type' : `set ticket type to ${newValue}`;
    case 'labels':
      return describeLabelChange(oldValue, newValue);
    case 'title':
      return 'renamed task';
    case 'comment_added':
      return 'added a comment';
    case 'comment_edited':
      return 'edited a comment';
    case 'comment_deleted':
      return 'deleted a comment';
    case 'description':
      return oldValue ? 'updated the description' : 'added a description';
    case 'acceptanceCriteria':
      return 'updated acceptance criteria';
    case 'attachment_added':
      return `uploaded ${newValue}`;
    case 'attachment_deleted':
      return `removed ${oldValue}`;
    case 'priority': {
      if (!newValue) return 'cleared priority';
      const priorityLabels: Record<string, string> = {
        LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical', BLOCKER: 'Blocker',
      };
      return `set priority to ${priorityLabels[newValue] ?? newValue}`;
    }
    case 'plannedStartDate':
      if (!newValue) return 'cleared planned start date';
      try { return `set planned start to ${format(new Date(newValue), 'MMM d, yyyy')}`; } catch { return 'set planned start date'; }
    case 'plannedEndDate':
      if (!newValue) return 'cleared planned end date';
      try { return `set planned end to ${format(new Date(newValue), 'MMM d, yyyy')}`; } catch { return 'set planned end date'; }
    case 'actualStartDate':
      if (!newValue) return 'cleared actual start date';
      try { return `set actual start to ${format(new Date(newValue), 'MMM d, yyyy')}`; } catch { return 'set actual start date'; }
    case 'actualEndDate':
      if (!newValue) return 'cleared actual end date';
      try { return `set actual end to ${format(new Date(newValue), 'MMM d, yyyy')}`; } catch { return 'set actual end date'; }
    case 'timeLog':
      return `logged ${newValue}`;
    case 'estimatedMinutes':
      if (oldValue && newValue) return `changed estimate from ${oldValue} to ${newValue}`;
      if (newValue) return `set estimate to ${newValue}`;
      return 'removed estimate';
    case 'watcher_added':
      return `added ${newValue} as watcher${newValue && newValue.includes(',') ? 's' : ''}`;
    case 'watcher_removed':
      return `removed ${oldValue} from watchers`;
    default:
      return `changed ${field}`;
  }
}

function DiffCard({ oldValue, newValue, isHtml = false }: { oldValue?: string | null; newValue?: string | null; isHtml?: boolean }) {
  if (!oldValue && !newValue) return null;
  const htmlProse = 'break-words [&_img]:max-w-full [&_img]:rounded-md [&_img]:my-1 [&_p]:my-0.5 [&_p:empty]:min-h-[1em] [&_.mention]:bg-blue-100 [&_.mention]:text-blue-800 [&_.mention]:dark:bg-blue-900/30 [&_.mention]:dark:text-blue-300 [&_.mention]:rounded [&_.mention]:px-1 [&_.mention]:font-medium';
  return (
    <div className="mt-1.5 text-xs rounded-md border overflow-hidden">
      {oldValue && (
        <div className={cn('px-2.5 py-1.5 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 break-words', !isHtml && 'line-through')}>
          {isHtml ? (
            <div className={htmlProse} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(oldValue, { ADD_ATTR: ['data-mention-id'] }) }} />
          ) : (
            oldValue.length > 200 ? oldValue.slice(0, 200) + '...' : oldValue
          )}
        </div>
      )}
      {newValue && (
        <div className="px-2.5 py-1.5 bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 break-words">
          {isHtml ? (
            <div className={htmlProse} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(newValue, { ADD_ATTR: ['data-mention-id'] }) }} />
          ) : (
            newValue.length > 200 ? newValue.slice(0, 200) + '...' : newValue
          )}
        </div>
      )}
    </div>
  );
}

const DIFF_FIELDS = ['title', 'description', 'comment_edited', 'comment_added', 'comment_deleted'];

interface ActivityEntryProps {
  entry: TaskHistoryEntry;
  members?: Member[];
  sprints?: Sprint[];
  isLast?: boolean;
}

export function ActivityEntry({ entry, members, sprints, isLast = false }: ActivityEntryProps) {
  const config = FIELD_CONFIG[entry.field] ?? DEFAULT_CONFIG;
  const Icon = config.icon;
  const description = buildDescription(entry, members, sprints);
  const showDiff = DIFF_FIELDS.includes(entry.field);

  const relativeTime = (() => {
    try {
      return formatDistanceToNow(new Date(entry.createdAt), { addSuffix: true });
    } catch {
      return entry.createdAt;
    }
  })();

  return (
    <div className="flex gap-3 relative">
      {!isLast && (
        <div className="absolute left-[13px] top-7 bottom-0 w-px bg-border" />
      )}

      <div className={cn('relative z-10 flex items-center justify-center size-7 rounded-full shrink-0', config.bg)}>
        <Icon className={cn('size-3.5', config.color)} />
      </div>

      <div className="flex-1 min-w-0 pb-5">
        <div className="flex items-baseline gap-1 flex-wrap">
          <span className="text-sm font-medium">{entry.actor.name ?? entry.actor.username}</span>
          <span className="text-sm text-muted-foreground">{description}</span>
          <span className="text-xs text-muted-foreground ml-auto shrink-0">{relativeTime}</span>
        </div>
        {showDiff && <DiffCard oldValue={entry.oldValue} newValue={entry.newValue} isHtml={COMMENT_HTML_FIELDS.includes(entry.field)} />}
      </div>
    </div>
  );
}
