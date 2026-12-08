import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMcpTokenDto } from './dto/create-mcp-token.dto';
import { disallowedScopes } from './mcp-scope-permissions';
import type { RolePermissions } from '../auth/permissions';

const TOKEN_PREFIX = 'pt_mcp_';

// Who is calling the token routes, as resolved by ProjectRolesGuard.
export interface TokenActor {
  userId: string;
  permissions: RolePermissions;
  // Project managers (projectSettings:update) see and revoke every token;
  // everyone else only their own.
  canManage: boolean;
}

const OWNER_SELECT = { select: { id: true, name: true, username: true } } as const;

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

@Injectable()
export class McpTokenService {
  constructor(private prisma: PrismaService) {}

  // Mints a PAT bound to (caller, project, scopes) — always owned by the caller,
  // so every MCP action is attributed to the person who holds the key. Scopes the
  // caller's role doesn't grant are refused. Returns the raw token ONCE — only its
  // sha256 hash is persisted (a PAT is verified, not replayed).
  async createToken(projectId: string, actor: TokenActor, dto: CreateMcpTokenDto) {
    const denied = disallowedScopes(dto.scopes, actor.permissions);
    if (denied.length) {
      throw new ForbiddenException(`Your role does not allow these scopes: ${denied.join(', ')}`);
    }
    const raw = TOKEN_PREFIX + randomBytes(16).toString('hex');
    const token = await this.prisma.mcpToken.create({
      data: {
        projectId,
        userId: actor.userId,
        label: dto.label,
        scopes: dto.scopes,
        allowWrite: dto.allowWrite ?? false,
        tokenHash: hashToken(raw),
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
      include: { user: OWNER_SELECT },
    });
    return { ...this.toDto(token, actor), token: raw };
  }

  // Managers list every token in the project; members only their own.
  // Never exposes tokenHash.
  async list(projectId: string, actor: TokenActor) {
    const tokens = await this.prisma.mcpToken.findMany({
      where: actor.canManage ? { projectId } : { projectId, userId: actor.userId },
      orderBy: { createdAt: 'desc' },
      include: { user: OWNER_SELECT },
    });
    return tokens.map((t) => this.toDto(t, actor));
  }

  // Soft revoke — stamps revokedAt, keeps the audit row. Owner or manager only;
  // someone else's token reads as not found so ids can't be probed.
  async revoke(projectId: string, id: string, actor: TokenActor) {
    const existing = await this.prisma.mcpToken.findFirst({ where: { id, projectId } });
    if (!existing || (!actor.canManage && existing.userId !== actor.userId)) {
      throw new NotFoundException('Token not found');
    }
    const token = await this.prisma.mcpToken.update({
      where: { id },
      data: { revokedAt: existing.revokedAt ?? new Date() },
      include: { user: OWNER_SELECT },
    });
    return this.toDto(token, actor);
  }

  private toDto(t: {
    id: string;
    userId: string;
    user?: { id: string; name: string | null; username: string } | null;
    label: string;
    scopes: string[];
    allowWrite: boolean;
    lastUsedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
  }, actor: TokenActor) {
    return {
      id: t.id,
      owner: t.user ? { id: t.user.id, name: t.user.name, username: t.user.username } : { id: t.userId, name: null, username: '' },
      isMine: t.userId === actor.userId,
      label: t.label,
      scopes: t.scopes,
      allowWrite: t.allowWrite,
      lastUsedAt: t.lastUsedAt,
      expiresAt: t.expiresAt,
      revokedAt: t.revokedAt,
      createdAt: t.createdAt,
    };
  }
}
