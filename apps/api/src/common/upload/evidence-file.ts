import * as path from 'path';

// Evidence files (screenshots, logs) uploaded by MCP agents are served back to
// browsers from the attachment download routes. Types a browser would render or
// execute in our origin are a stored-XSS risk, so they are refused outright.
export const EVIDENCE_DENY = {
  extensions: ['.html', '.htm', '.svg', '.js', '.mjs'],
  mimeTypes: ['text/html', 'image/svg+xml', 'application/javascript'],
} as const;

export class EvidenceFileError extends Error {}

// Throws EvidenceFileError when the filename extension or MIME type is denied.
export function assertAllowedEvidence(filename: string, mimeType: string): void {
  const ext = path.extname(filename ?? '').toLowerCase();
  const mime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if ((EVIDENCE_DENY.extensions as readonly string[]).includes(ext)) {
    throw new EvidenceFileError(`File type not allowed: ${ext}`);
  }
  if ((EVIDENCE_DENY.mimeTypes as readonly string[]).includes(mime)) {
    throw new EvidenceFileError(`MIME type not allowed: ${mime}`);
  }
}

// Strips any directory part (either separator) and control characters so a
// client-supplied name is safe to store and echo back; never empty.
export function safeBasename(filename: string): string {
  const base = (filename ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 255);
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'file';
}
