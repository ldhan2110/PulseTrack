import { useMemo } from 'react';
import { ReactFlow, ReactFlowProvider, Controls, Background } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { WorkflowData } from '@/lib/types';
import { StatusNode } from './StatusNode';
import { GroupFrameNode } from './GroupFrameNode';
import { ChannelEdge } from './ChannelEdge';
import { buildViewGraph } from './workflowViewGraph';

const nodeTypes = { statusNode: StatusNode, groupFrame: GroupFrameNode };
const edgeTypes = { channel: ChannelEdge };

interface WorkflowViewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workflow: WorkflowData | undefined;
  currentStatusId: string | null | undefined;
  title?: string;
}

/**
 * Read-only, Jira-style "View workflow": the project's statuses and transitions
 * with the item's current status marked "You are here" and the transitions it
 * can take next emphasised.
 */
export function WorkflowViewDialog({ open, onOpenChange, workflow, currentStatusId, title = 'Workflow' }: WorkflowViewDialogProps) {
  const { nodes, edges } = useMemo(
    () => (workflow ? buildViewGraph(workflow, currentStatusId) : { nodes: [], edges: [] }),
    [workflow, currentStatusId],
  );
  const current = workflow?.statuses.find((s) => s.id === currentStatusId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[90vw] max-h-[90vh] flex flex-col" style={{ maxWidth: '1100px' }}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {current ? (
              <>
                Current status: <span className="font-medium text-foreground">{current.name}</span>. Highlighted arrows show
                where it can move next.
              </>
            ) : (
              'No status set yet.'
            )}
          </DialogDescription>
        </DialogHeader>

        {/* DialogContent has no padding of its own; keep the canvas and legend off its rounded edges. */}
        <div className="flex min-h-0 flex-col gap-3 px-4 pb-4">
          {!workflow || workflow.statuses.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No workflow configured for this project.</p>
          ) : (
            // Shrinks on short screens so the legend below stays inside the 90vh dialog.
            <div className="border rounded-lg overflow-hidden" style={{ height: 'min(520px, calc(90vh - 190px))' }}>
              <ReactFlowProvider>
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  fitView
                  fitViewOptions={{ padding: 0.2 }}
                  nodesDraggable={false}
                  nodesConnectable={false}
                  elementsSelectable={false}
                  deleteKeyCode={null}
                  proOptions={{ hideAttribution: true }}
                >
                  <Controls showInteractive={false} />
                  <Background />
                </ReactFlow>
              </ReactFlowProvider>
            </div>
          )}
  
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <LegendItem>
              <span className="inline-block size-3 rounded-sm border-2 border-primary" /> Current status
            </LegendItem>
            <LegendItem>
              <span className="inline-block h-0.5 w-5 bg-primary" /> Available next move
            </LegendItem>
            <LegendItem>
              <span className="inline-block w-5 border-t-2 border-dashed border-muted-foreground" /> Move back
            </LegendItem>
            <LegendItem>
              <span className="inline-block h-3 w-5 rounded-sm border-2 border-dashed border-muted-foreground/50" /> Applies to
              every status inside
            </LegendItem>
            <LegendItem>
              <span className="inline-block size-3 rounded-sm border opacity-50" /> Other statuses
            </LegendItem>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LegendItem({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5">{children}</span>;
}
