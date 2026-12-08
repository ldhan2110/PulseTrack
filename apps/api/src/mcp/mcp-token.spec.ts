import { createHash } from 'crypto';
import { ForbiddenException } from '@nestjs/common';
import { McpTokenService, hashToken } from './mcp-token.service';
import { ProjectRolesGuard } from '../auth/project-roles.guard';

// Minimal in-memory Prisma double — only the mcpToken methods the service touches.
function makePrisma() {
  const rows: any[] = [];
  return {
    rows,
    mcpToken: {
      create: async ({ data }: any) => {
        const row = { id: 'id' + rows.length, lastUsedAt: null, revokedAt: null, expiresAt: null, createdAt: new Date(), ...data };
        rows.push(row);
        return row;
      },
      findMany: async ({ where }: any) =>
        rows.filter((r) => r.projectId === where.projectId && (!where.userId || r.userId === where.userId)),
      findFirst: async ({ where }: any) => rows.find((r) => r.id === where.id && r.projectId === where.projectId) ?? null,
      update: async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
  };
}

import { DEFAULT_MEMBER_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS } from '../auth/permissions';
import { NotFoundException } from '@nestjs/common';

const PM = { userId: 'pm', permissions: SYSTEM_ROLE_PERMISSIONS, canManage: true };
const MEMBER = { userId: 'u1', permissions: DEFAULT_MEMBER_PERMISSIONS, canManage: false };
const OTHER = { userId: 'u2', permissions: DEFAULT_MEMBER_PERMISSIONS, canManage: false };

describe('McpTokenService', () => {
  it('createToken returns a pt_mcp_ raw token and stores only its sha256 hash', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);

    const result = await svc.createToken('p1', MEMBER, { label: 'Cursor', scopes: ['tasks:read'] });

    expect(result.token).toMatch(/^pt_mcp_[0-9a-f]{32}$/);
    const stored = prisma.rows[0];
    // raw token is never what's stored
    expect(stored.tokenHash).not.toBe(result.token);
    // stored value is exactly sha256(raw) hex
    expect(stored.tokenHash).toBe(createHash('sha256').update(result.token).digest('hex'));
    expect(stored.tokenHash).toBe(hashToken(result.token));
  });

  it('a member mints a token owned by themselves', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);

    const result = await svc.createToken('p1', MEMBER, { label: 'mine', scopes: ['bugs:create'], allowWrite: true });

    expect(prisma.rows[0].userId).toBe('u1');
    expect(result.isMine).toBe(true);
    expect(result.owner.id).toBe('u1');
  });

  it("refuses scopes the caller's role does not grant", async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);
    const viewer = {
      userId: 'v1',
      canManage: false,
      permissions: { ...DEFAULT_MEMBER_PERMISSIONS, bugs: { view: true, create: false, update: false, delete: false } },
    };

    await expect(
      svc.createToken('p1', viewer, { label: 'x', scopes: ['bugs:read', 'bugs:create'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.rows).toHaveLength(0);
  });

  it('createToken with allowWrite:true persists true and DTO reports it', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);

    const result = await svc.createToken('p1', MEMBER, { label: 'agent', scopes: ['tasks:write'], allowWrite: true });

    expect(prisma.rows[0].allowWrite).toBe(true);
    expect(result.allowWrite).toBe(true);
  });

  it('createToken with allowWrite omitted defaults to false', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);

    const result = await svc.createToken('p1', MEMBER, { label: 'agent', scopes: ['tasks:read'] });

    expect(prisma.rows[0].allowWrite).toBe(false);
    expect(result.allowWrite).toBe(false);
  });

  it('list never exposes the tokenHash', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);
    await svc.createToken('p1', MEMBER, { label: 'a', scopes: ['bugs:read'] });

    const list = await svc.list('p1', MEMBER);
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('tokenHash');
    expect(list[0]).not.toHaveProperty('token');
  });

  it('members list only their own tokens; managers list all', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);
    await svc.createToken('p1', MEMBER, { label: 'mine', scopes: ['tasks:read'] });
    await svc.createToken('p1', OTHER, { label: 'theirs', scopes: ['tasks:read'] });

    expect((await svc.list('p1', MEMBER)).map((t) => t.label)).toEqual(['mine']);
    const all = await svc.list('p1', PM);
    expect(all.map((t) => t.label).sort()).toEqual(['mine', 'theirs']);
    expect(all.every((t) => t.isMine === false)).toBe(true);
  });

  it('revoke sets revokedAt (soft delete)', async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);
    const created = await svc.createToken('p1', MEMBER, { label: 'a', scopes: ['tasks:read'] });

    const revoked = await svc.revoke('p1', created.id, MEMBER);
    expect(revoked.revokedAt).toBeInstanceOf(Date);
  });

  it("a member cannot revoke someone else's token; a manager can", async () => {
    const prisma = makePrisma();
    const svc = new McpTokenService(prisma as any);
    const created = await svc.createToken('p1', OTHER, { label: 'theirs', scopes: ['tasks:read'] });

    await expect(svc.revoke('p1', created.id, MEMBER)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.rows[0].revokedAt).toBeNull();
    expect((await svc.revoke('p1', created.id, PM)).revokedAt).toBeInstanceOf(Date);
  });
});

describe('ProjectRolesGuard — manage gate on token routes', () => {
  function ctx(handlerPerm: any) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: 'u1' }, params: { projectId: 'p1' } }),
      }),
      getHandler: () => 'h',
      getClass: () => 'c',
    } as any;
  }

  it('non-manager (member without projectSettings:update) is blocked with 403', async () => {
    const prisma = {
      projectMember: {
        findUnique: async () => ({
          customRole: { isSystem: false, permissions: { projectSettings: {} } },
        }),
      },
    };
    const reflector = {
      getAllAndOverride: () => ({ area: 'projectSettings', action: 'update' }),
    };
    const guard = new ProjectRolesGuard(reflector as any, prisma as any);

    await expect(guard.canActivate(ctx(null))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('manager (permission present) passes', async () => {
    const prisma = {
      projectMember: {
        findUnique: async () => ({
          customRole: { isSystem: false, permissions: { projectSettings: { update: true } } },
        }),
      },
    };
    const reflector = {
      getAllAndOverride: () => ({ area: 'projectSettings', action: 'update' }),
    };
    const guard = new ProjectRolesGuard(reflector as any, prisma as any);

    await expect(guard.canActivate(ctx(null))).resolves.toBe(true);
  });
});
