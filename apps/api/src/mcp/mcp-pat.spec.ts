import { UnauthorizedException } from '@nestjs/common';
import { McpPatGuard, McpUploadGuard } from './mcp-pat.guard';
import { hashToken } from './mcp-token.service';
import { signUploadTicket } from './mcp-upload-ticket';

const RAW = 'pt_mcp_0123456789abcdef0123456789abcdef';

function ctx(authorization?: string, query: Record<string, unknown> = {}) {
  const req: any = { headers: { authorization }, query };
  return {
    _req: req,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

// Prisma double: one token + membership toggles, records update() calls.
function makePrisma(opts: {
  token: any | null;
  member?: any | null;
}) {
  const updates: any[] = [];
  return {
    updates,
    mcpToken: {
      findUnique: async ({ where }: any) =>
        opts.token && (where.tokenHash === opts.token.tokenHash || where.id === opts.token.id) ? opts.token : null,
      update: async (args: any) => {
        updates.push(args);
        return { ...opts.token, ...args.data };
      },
    },
    projectMember: {
      findUnique: async () =>
        opts.member === undefined ? { id: 'm1', customRole: { isSystem: true, permissions: {} } } : opts.member,
    },
  };
}

function activeToken(overrides: any = {}) {
  return {
    id: 't1',
    userId: 'u1',
    projectId: 'p1',
    scopes: ['tasks:read'],
    tokenHash: hashToken(RAW),
    revokedAt: null,
    expiresAt: null,
    ...overrides,
  };
}

describe('McpPatGuard', () => {
  it('missing bearer → 401', async () => {
    const guard = new McpPatGuard(makePrisma({ token: activeToken() }) as any);
    await expect(guard.canActivate(ctx(undefined))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('unknown token (no hash match) → 401', async () => {
    const guard = new McpPatGuard(makePrisma({ token: null }) as any);
    await expect(guard.canActivate(ctx(`Bearer ${RAW}`))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('revoked token → 401', async () => {
    const guard = new McpPatGuard(makePrisma({ token: activeToken({ revokedAt: new Date() }) }) as any);
    await expect(guard.canActivate(ctx(`Bearer ${RAW}`))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('expired token → 401', async () => {
    const past = new Date(Date.now() - 1000);
    const guard = new McpPatGuard(makePrisma({ token: activeToken({ expiresAt: past }) }) as any);
    await expect(guard.canActivate(ctx(`Bearer ${RAW}`))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('non-member token → 401', async () => {
    const guard = new McpPatGuard(makePrisma({ token: activeToken(), member: null }) as any);
    await expect(guard.canActivate(ctx(`Bearer ${RAW}`))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('valid token → passes, stamps lastUsedAt, attaches session', async () => {
    const prisma = makePrisma({ token: activeToken() });
    const guard = new McpPatGuard(prisma as any);
    const c = ctx(`Bearer ${RAW}`);

    await expect(guard.canActivate(c)).resolves.toBe(true);

    // lastUsedAt stamped via update
    expect(prisma.updates).toHaveLength(1);
    expect(prisma.updates[0].data.lastUsedAt).toBeInstanceOf(Date);
    // session attached, projectId comes from the token
    expect(c._req.mcpSession).toEqual({
      userId: 'u1',
      projectId: 'p1',
      scopes: ['tasks:read'],
      tokenId: 't1',
    });
  });
});

describe("McpPatGuard — scopes follow the owner's current role", () => {
  const memberWith = (permissions: any) => ({ id: 'm1', customRole: { isSystem: false, permissions } });

  it("drops scopes the owner's role no longer grants", async () => {
    const prisma = makePrisma({
      token: activeToken({ scopes: ['tasks:read', 'bugs:read', 'bugs:create'], allowWrite: true }),
      member: memberWith({ tasks: { view: true }, bugs: { view: true, create: false } }),
    });
    const c = ctx(`Bearer ${RAW}`);
    await expect(new McpPatGuard(prisma as any).canActivate(c)).resolves.toBe(true);
    expect(c._req.mcpSession.scopes).toEqual(['tasks:read', 'bugs:read']);
  });

  it('keeps every scope for a system role', async () => {
    const scopes = ['tasks:read', 'tasks:write', 'bugs:create'];
    const prisma = makePrisma({ token: activeToken({ scopes }) });
    const c = ctx(`Bearer ${RAW}`);
    await new McpPatGuard(prisma as any).canActivate(c);
    expect(c._req.mcpSession.scopes).toEqual(scopes);
  });
});

describe('McpUploadGuard', () => {
  const make = (opts: { token: any | null; member?: any | null }) => {
    const prisma = makePrisma(opts);
    return { prisma, guard: new McpUploadGuard(prisma as any, new McpPatGuard(prisma as any)) };
  };
  const ticketFor = (tokenId = 't1', kind: 'bug' | 'task' = 'bug', entityId = 'bug1', now = Date.now()) =>
    signUploadTicket({ tokenId, kind, entityId }, now).ticket;

  it('bearer PAT → same as McpPatGuard, no upload target', async () => {
    const { guard } = make({ token: activeToken() });
    const c = ctx(`Bearer ${RAW}`);
    await expect(guard.canActivate(c)).resolves.toBe(true);
    expect(c._req.mcpSession.tokenId).toBe('t1');
    expect(c._req.mcpUploadTarget).toBeUndefined();
  });

  it('a bad bearer is not rescued by a valid ticket', async () => {
    const { guard } = make({ token: activeToken() });
    await expect(guard.canActivate(ctx('Bearer pt_mcp_wrong', { ticket: ticketFor() }))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('valid ticket → session of the minting PAT + upload target', async () => {
    const { guard, prisma } = make({ token: activeToken({ scopes: ['bugs:attach'], allowWrite: true }) });
    const c = ctx(undefined, { ticket: ticketFor() });
    await expect(guard.canActivate(c)).resolves.toBe(true);
    expect(c._req.mcpSession).toMatchObject({ userId: 'u1', projectId: 'p1', tokenId: 't1', scopes: ['bugs:attach'], allowWrite: true });
    expect(c._req.mcpUploadTarget).toEqual({ kind: 'bug', entityId: 'bug1' });
    expect(prisma.updates).toHaveLength(1);
  });

  it.each([
    ['no ticket', {}],
    ['ticket array', { ticket: ['a', 'b'] }],
    ['garbage ticket', { ticket: 'nope' }],
    ['expired ticket', { ticket: ticketFor('t1', 'bug', 'bug1', Date.now() - 11 * 60 * 1000) }],
  ])('%s → 401', async (_name, query) => {
    const { guard } = make({ token: activeToken() });
    await expect(guard.canActivate(ctx(undefined, query))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([
    ['PAT revoked', { token: activeToken({ revokedAt: new Date() }) }],
    ['PAT expired', { token: activeToken({ expiresAt: new Date(Date.now() - 1000) }) }],
    ['PAT deleted', { token: null }],
    ['user left the project', { token: activeToken(), member: null }],
  ])('ticket of a dead PAT (%s) → 401', async (_name, opts) => {
    const { guard } = make(opts as any);
    await expect(guard.canActivate(ctx(undefined, { ticket: ticketFor() }))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
