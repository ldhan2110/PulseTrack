import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { BugAttachment } from '@/lib/types';

const deleteMutate = vi.fn();
vi.mock('@/hooks/useBugAttachments', () => ({
  useUploadBugAttachment: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteBugAttachment: () => ({ mutate: deleteMutate, isPending: false }),
}));

import { BugAttachments } from './BugAttachments';

const image = {
  id: 'att-1',
  filename: 'screenshot.png',
  storedName: 'stored.png',
  mimeType: 'image/png',
  size: 1234,
} as BugAttachment;

describe('BugAttachments delete', () => {
  beforeEach(() => deleteMutate.mockClear());

  it('asks for confirmation before deleting evidence', () => {
    render(<BugAttachments projectId="p1" bugId="b1" attachments={[image]} canEdit />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete screenshot.png' }));
    expect(deleteMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('screenshot.png');

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(deleteMutate).toHaveBeenCalledWith('att-1');
  });

  it('does not delete when cancelled', () => {
    render(<BugAttachments projectId="p1" bugId="b1" attachments={[image]} canEdit />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete screenshot.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(deleteMutate).not.toHaveBeenCalled();
  });
});
