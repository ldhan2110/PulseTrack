import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProjectLabel } from '@/lib/types';

interface LabelChipProps {
  label: Pick<ProjectLabel, 'name' | 'color'> & { isActive?: boolean };
  onRemove?: () => void;
  className?: string;
}

/** Colored label chip, styled like StatusBadge (tinted background + colored text). */
export function LabelChip({ label, onRemove, className }: LabelChipProps) {
  return (
    <span
      className={cn(
        'group inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        label.isActive === false && 'opacity-60',
        className,
      )}
      style={{
        backgroundColor: `color-mix(in oklch, ${label.color} 15%, transparent)`,
        color: label.color,
      }}
      title={label.isActive === false ? `${label.name} (inactive)` : label.name}
    >
      <span className="truncate">{label.name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove label ${label.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="shrink-0 opacity-60 hover:opacity-100"
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  );
}

interface LabelChipListProps {
  labels: ProjectLabel[];
  max?: number;
  className?: string;
}

/** Compact chip list for tables/cards: shows up to `max` chips then "+N". */
export function LabelChipList({ labels, max = 3, className }: LabelChipListProps) {
  if (labels.length === 0) return null;
  const shown = labels.slice(0, max);
  const rest = labels.length - shown.length;
  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {shown.map((l) => (
        <LabelChip key={l.id} label={l} />
      ))}
      {rest > 0 && (
        <span
          className="rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
          title={labels.slice(max).map((l) => l.name).join(', ')}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}
