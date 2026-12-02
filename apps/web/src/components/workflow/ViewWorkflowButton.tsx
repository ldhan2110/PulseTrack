import { Workflow } from 'lucide-react';

/** Small text link that opens the read-only workflow diagram (Jira's "View workflow"). */
export function ViewWorkflowButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
    >
      <Workflow className="size-3" />
      View workflow
    </button>
  );
}
