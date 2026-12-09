import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { cn } from '@/lib/utils';
import type { ProjectLabel } from '@/lib/types';
import { LabelChip } from './LabelChip';

interface LabelSelectProps {
  /** All project labels (active and inactive). */
  labels: ProjectLabel[];
  /** Currently selected label ids. */
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  /** Labels already attached that may no longer be in `labels` as active (kept visible). */
  attached?: ProjectLabel[];
  className?: string;
}

/**
 * Chips + "+" popover multi-select. Only active labels are offered or shown.
 */
export function LabelSelect({ labels, value, onChange, disabled, attached = [], className }: LabelSelectProps) {
  const [open, setOpen] = useState(false);
  const byId = new Map<string, ProjectLabel>();
  for (const l of attached) byId.set(l.id, l);
  for (const l of labels) byId.set(l.id, l);

  // Inactive labels are hidden on tickets, so they are never shown as chips.
  const selected = value
    .map((id) => byId.get(id))
    .filter((l): l is ProjectLabel => !!l && l.isActive);
  const options = labels.filter((l) => l.isActive);

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  };

  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {selected.map((l) => (
        <LabelChip key={l.id} label={l} onRemove={disabled ? undefined : () => toggle(l.id)} />
      ))}
      {!disabled && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size={selected.length === 0 ? 'sm' : 'icon'}
              className={cn(selected.length === 0 ? 'h-6 px-2 text-xs gap-1 text-muted-foreground' : 'size-6 rounded-full')}
              aria-label="Add label"
            >
              <Plus className="size-3" />
              {selected.length === 0 && 'Add label'}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[240px] p-0" align="start">
            <Command>
              <CommandInput placeholder="Search labels..." />
              <CommandList className="max-h-56 overflow-y-auto">
                <CommandEmpty>
                  {options.length === 0 ? 'No labels yet. Add them in Project Settings.' : 'No labels found.'}
                </CommandEmpty>
                <CommandGroup>
                  {options.map((l) => {
                    const isSelected = value.includes(l.id);
                    return (
                      <CommandItem key={l.id} value={l.name} onSelect={() => toggle(l.id)}>
                        <Check className={cn('mr-2 size-4', isSelected ? 'opacity-100' : 'opacity-0')} />
                        <span className="mr-2 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: l.color }} />
                        <span className="truncate text-sm">{l.name}</span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
      {disabled && selected.length === 0 && <span className="text-sm text-muted-foreground">None</span>}
    </div>
  );
}
