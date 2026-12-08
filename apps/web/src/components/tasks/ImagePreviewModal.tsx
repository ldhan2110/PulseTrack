// apps/web/src/components/tasks/ImagePreviewModal.tsx
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogBody,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ZoomableImage } from '@/components/common/ZoomableImage';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/types';

interface ImagePreviewModalProps {
  attachment: Attachment | null;
  projectId: string;
  taskId: string;
  open: boolean;
  onClose: () => void;
}

export function ImagePreviewModal({
  attachment,
  projectId,
  taskId,
  open,
  onClose,
}: ImagePreviewModalProps) {
  if (!attachment) return null;

  const staticUrl = `/api/uploads/tasks/${taskId}/${attachment.storedName}`;

  const handleDownload = async () => {
    try {
      const blob = await api.downloadAttachment(projectId, taskId, attachment.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Failed to download file.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] w-[80vw] flex flex-col items-center gap-4 p-6" style={{ maxWidth: "none" }}>
        <DialogTitle className="text-sm font-medium truncate max-w-[80vw]">
          {attachment.filename}
        </DialogTitle>
        <DialogBody className="p-0 flex flex-col items-center gap-4">
        <ZoomableImage
          key={attachment.id}
          src={staticUrl}
          alt={attachment.filename}
          className="w-[75vw] h-[70vh]"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <Button variant="outline" size="sm" onClick={() => { void handleDownload(); }} className="gap-2">
          <Download className="size-3.5" />
          Download
        </Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
