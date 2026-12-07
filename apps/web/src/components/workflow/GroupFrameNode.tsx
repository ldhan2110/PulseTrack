import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { cn } from '@/lib/utils';

export interface GroupFrameData {
  label: string;
  /** One invisible source handle per outgoing arrow, at `left` px from the frame's left edge. */
  handles: { id: string; left: number }[];
  highlighted: boolean;
  [key: string]: unknown;
}

/** Dashed frame around the active statuses in the read-only workflow view. */
function GroupFrameNodeComponent({ data }: NodeProps) {
  const { label, handles, highlighted } = data as unknown as GroupFrameData;
  return (
    <div
      className={cn(
        'relative size-full rounded-xl border-2 border-dashed',
        highlighted ? 'border-primary/50' : 'border-muted-foreground/30',
      )}
    >
      <span className="absolute bottom-1.5 left-3 text-[10px] text-muted-foreground">{label}</span>
      {handles.map((h) => (
        <Handle
          key={h.id}
          id={h.id}
          type="source"
          position={Position.Bottom}
          isConnectable={false}
          style={{ left: h.left, opacity: 0 }}
        />
      ))}
    </div>
  );
}

export const GroupFrameNode = memo(GroupFrameNodeComponent);
