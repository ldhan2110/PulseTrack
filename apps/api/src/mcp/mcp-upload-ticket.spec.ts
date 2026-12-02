import { signUploadTicket, verifyUploadTicket, UPLOAD_TICKET_TTL_MS } from './mcp-upload-ticket';

describe('upload tickets', () => {
  afterEach(() => {
    delete process.env.MCP_UPLOAD_SECRET;
  });

  it('round-trips the payload and expires after the TTL', () => {
    const now = 1_000_000;
    const { ticket, expiresAt } = signUploadTicket({ tokenId: 't1', kind: 'bug', entityId: 'bug1' }, now);
    expect(expiresAt.getTime()).toBe(now + UPLOAD_TICKET_TTL_MS);
    expect(verifyUploadTicket(ticket, now + 1)).toEqual({
      tokenId: 't1', kind: 'bug', entityId: 'bug1', expiresAt: now + UPLOAD_TICKET_TTL_MS,
    });
    expect(verifyUploadTicket(ticket, now + UPLOAD_TICKET_TTL_MS)).toBeNull();
  });

  it('is URL-safe', () => {
    const { ticket } = signUploadTicket({ tokenId: 't1', kind: 'task', entityId: 'x/y?z' });
    expect(ticket).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it('rejects a tampered payload or signature', () => {
    const { ticket } = signUploadTicket({ tokenId: 't1', kind: 'bug', entityId: 'bug1' });
    const [body, sig] = ticket.split('.');
    const forged = Buffer.from(JSON.stringify({ t: 't1', k: 'bug', e: 'bug2', x: Date.now() + 60_000 })).toString('base64url');
    expect(verifyUploadTicket(`${forged}.${sig}`)).toBeNull();
    expect(verifyUploadTicket(`${body}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(verifyUploadTicket(`${body}.${sig}.x`)).toBeNull();
    expect(verifyUploadTicket('garbage')).toBeNull();
    expect(verifyUploadTicket('')).toBeNull();
  });

  it('a ticket signed with another secret does not verify', () => {
    process.env.MCP_UPLOAD_SECRET = 'secret-a';
    const { ticket } = signUploadTicket({ tokenId: 't1', kind: 'bug', entityId: 'bug1' });
    expect(verifyUploadTicket(ticket)).not.toBeNull();
    process.env.MCP_UPLOAD_SECRET = 'secret-b';
    expect(verifyUploadTicket(ticket)).toBeNull();
  });
});
