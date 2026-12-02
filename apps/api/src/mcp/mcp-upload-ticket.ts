import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Short-lived upload tickets let an agent POST evidence to uploadUrl without
// reading its PAT from the client config (the PAT is a secret; the ticket is
// scoped down to one bug/task and a few minutes). A ticket is
// `<base64url(json payload)>.<base64url(HMAC-SHA256)>`, signed with
// MCP_UPLOAD_SECRET. Without that env var a random per-process secret is used,
// so tickets stop working after a restart and are not shared across instances —
// set MCP_UPLOAD_SECRET when running more than one API instance.
// The ticket is bound to the PAT that minted it: revoking or expiring the PAT,
// or removing its user from the project, kills its tickets too.

export const UPLOAD_TICKET_TTL_MS = 10 * 60 * 1000;

export type UploadKind = 'bug' | 'task';

export interface UploadTicket {
  tokenId: string;
  kind: UploadKind;
  entityId: string;
  expiresAt: number; // epoch ms
}

let processSecret: Buffer | undefined;
function secret(): Buffer {
  const fromEnv = process.env.MCP_UPLOAD_SECRET?.trim();
  if (fromEnv) return Buffer.from(fromEnv, 'utf8');
  return (processSecret ??= randomBytes(32));
}

const sign = (data: string) => createHmac('sha256', secret()).update(data).digest('base64url');

export function signUploadTicket(
  t: { tokenId: string; kind: UploadKind; entityId: string },
  now = Date.now(),
  ttlMs = UPLOAD_TICKET_TTL_MS,
): { ticket: string; expiresAt: Date } {
  const expiresAt = now + ttlMs;
  const body = Buffer.from(JSON.stringify({ t: t.tokenId, k: t.kind, e: t.entityId, x: expiresAt })).toString('base64url');
  return { ticket: `${body}.${sign(body)}`, expiresAt: new Date(expiresAt) };
}

// Returns the payload of a well-signed, unexpired ticket, or null.
export function verifyUploadTicket(ticket: string, now = Date.now()): UploadTicket | null {
  if (typeof ticket !== 'string' || ticket.length > 1024) return null;
  const [body, sig, extra] = ticket.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p?.t !== 'string' || typeof p?.e !== 'string' || typeof p?.x !== 'number') return null;
    if (p.k !== 'bug' && p.k !== 'task') return null;
    if (p.x <= now) return null;
    return { tokenId: p.t, kind: p.k, entityId: p.e, expiresAt: p.x };
  } catch {
    return null;
  }
}
