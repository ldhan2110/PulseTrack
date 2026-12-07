import { memo } from 'react';
import { BaseEdge, getSmoothStepPath, type EdgeProps } from '@xyflow/react';

export interface ChannelEdgeData {
  /** Flow-space y of the horizontal segment (an empty band between rows). */
  centerY: number;
  [key: string]: unknown;
}

/** Right-angled edge whose horizontal run sits at a fixed y, so it travels in the gap between rows instead of through them. */
function ChannelEdgeComponent({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, markerStart, style, data }: EdgeProps) {
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 10,
    centerY: (data as ChannelEdgeData | undefined)?.centerY,
  });
  return <BaseEdge path={path} markerEnd={markerEnd} markerStart={markerStart} style={style} />;
}

export const ChannelEdge = memo(ChannelEdgeComponent);
