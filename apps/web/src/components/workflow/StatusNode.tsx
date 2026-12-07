import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Read-only viewer state: the task's current status, a reachable next status, or any other. */
export type StatusHighlight = 'current' | 'next' | 'dim';

export interface StatusNodeData {
  name: string;
  color: string;
  key: string;
  isDefault: boolean;
  isClosed: boolean;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  canManage: boolean;
  highlight?: StatusHighlight;
  /** Read-only view: hidden source/target handles on every side (ids `s-<side>` / `t-<side>`). */
  allSides?: boolean;
  [key: string]: unknown;
}

const SIDES = [
  ['top', Position.Top],
  ['right', Position.Right],
  ['bottom', Position.Bottom],
  ['left', Position.Left],
] as const;

/**
 * Tiny invisible handles sitting `gap` px outside the card, so lines and
 * arrowheads stop short of the border (and of the current status's ring)
 * instead of running over it.
 */
function HiddenHandles({ gap }: { gap: number }) {
  const style = (side: (typeof SIDES)[number][0]) => ({
    opacity: 0,
    width: 1,
    height: 1,
    minWidth: 0,
    minHeight: 0,
    border: 0,
    [side]: -gap,
  });
  return (
    <>
      {SIDES.flatMap(([side, pos]) => [
        <Handle key={`s-${side}`} id={`s-${side}`} type="source" position={pos} isConnectable={false} style={style(side)} />,
        <Handle key={`t-${side}`} id={`t-${side}`} type="target" position={pos} isConnectable={false} style={style(side)} />,
      ])}
    </>
  );
}

function StatusNodeComponent({ id, data }: NodeProps) {
  const { name, color, isDefault, isClosed, onEdit, onDelete, canManage, highlight, allSides } =
    data as unknown as StatusNodeData;

  return (
    <div
      className={cn('relative group transition-opacity', highlight === 'dim' && 'opacity-50')}
      data-highlight={highlight}
    >
      {allSides ? (
        // Current status has a 3px ring (box-shadow) outside the border.
        <HiddenHandles gap={highlight === 'current' ? 7 : 4} />
      ) : (
        <Handle type="target" position={Position.Left} className="!bg-muted-foreground !w-2 !h-2" />
      )}
      {highlight === 'current' && (
        <span
          className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow"
          style={{ backgroundColor: color }}
        >
          You are here
        </span>
      )}
      <div
        className={cn(
          'rounded-lg border bg-card shadow-sm min-w-[140px] overflow-hidden',
          highlight === 'next' && 'border-primary/60',
        )}
        style={{
          borderTopColor: color,
          borderTopWidth: 3,
          ...(highlight === 'current' ? { boxShadow: `0 0 0 3px ${color}` } : {}),
        }}
      >
        <div className="px-3 py-2 flex flex-col gap-1">
          <span className="text-sm font-semibold">{name}</span>
          <div className="flex items-center gap-1">
            {isDefault && (
              <Badge variant="secondary" className="text-[10px] px-1 py-0 h-4">
                Default
              </Badge>
            )}
            {isClosed && (
              <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
                Closed
              </Badge>
            )}
          </div>
        </div>
        {canManage && (
          <div className="absolute -top-2 -right-2 hidden group-hover:flex gap-1">
            <Button
              variant="secondary"
              size="icon"
              className="size-6 rounded-full shadow-md"
              onClick={(e) => { e.stopPropagation(); onEdit(id); }}
            >
              <Pencil className="size-3" />
            </Button>
            {!isDefault && !isClosed && (
              <Button
                variant="destructive"
                size="icon"
                className="size-6 rounded-full shadow-md"
                onClick={(e) => { e.stopPropagation(); onDelete(id); }}
              >
                <Trash2 className="size-3" />
              </Button>
            )}
          </div>
        )}
      </div>
      {!allSides && <Handle type="source" position={Position.Right} className="!bg-muted-foreground !w-2 !h-2" />}
    </div>
  );
}

export const StatusNode = memo(StatusNodeComponent);
