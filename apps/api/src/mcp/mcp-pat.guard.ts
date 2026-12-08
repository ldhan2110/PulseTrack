import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { hashToken } from './mcp-token.service';
import { permissionsOf, scopeAllowed } from './mcp-scope-permissions';
import { verifyUploadTicket, type UploadKind } from './mcp-upload-ticket';

export interface McpSession {
  userId: string;
  projectId: string;
  scopes: string[];
  allowWrite: boolean;
  tokenId: string;
}

// Set on upload requests authorized by an upload ticket instead of the PAT:
// the one bug/task the ticket was minted for.
export interface McpUploadTarget {
  kind: UploadKind;
  entityId: string;
}

type TokenRow = {
  id: string;
  userId: string;
  projectId: string;
  scopes: string[];
  allowWrite: boolean;
  revokedAt: Date | null;
  expiresAt: Date | null;
};

// Trust boundary for /mcp. External agents have no Keycloak JWT, so this guard —
// not JwtAuthGuard — authenticates the request via the PAT. Resolves the token,
// its user, and the project membership once, and attaches an McpSession to the
// request for the transport/tool layer. projectId always comes from the token,
// never a request/tool argument.
@Injectable()
export class McpPatGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const raw = this.extractBearer(req.headers?.authorization);
    if (!raw) throw new UnauthorizedException('Missing MCP token');

    const token = await this.prisma.mcpToken.findUnique({
      where: { tokenHash: hashToken(raw) },
    });
    req.mcpSession = await this.sessionFor(token);
    return true;
  }

  // Validates a token row (revoked/expired/membership), stamps lastUsedAt and
  // returns the session. Shared with McpUploadGuard so a ticket is only as good
  // as the PAT that minted it.
  async sessionFor(token: TokenRow | null): Promise<McpSession> {
    if (!token) throw new UnauthorizedException('Invalid MCP token');
    if (token.revokedAt) throw new UnauthorizedException('MCP token revoked');
    if (token.expiresAt && token.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('MCP token expired');
    }

    // The token's user must still be a member of the bound project.
    const member = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: token.projectId, userId: token.userId } },
      include: { customRole: true },
    });
    if (!member) throw new UnauthorizedException('Token user is not a project member');

    // Scopes are re-checked against the owner's CURRENT role on every call, so a
    // role downgrade takes effect immediately without revoking the token.
    const permissions = permissionsOf(member.customRole);
    const scopes = token.scopes.filter((s) => scopeAllowed(s, permissions));

    await this.prisma.mcpToken.update({
      where: { id: token.id },
      data: { lastUsedAt: new Date() },
    });

    return {
      userId: token.userId,
      projectId: token.projectId,
      scopes,
      allowWrite: token.allowWrite,
      tokenId: token.id,
    };
  }

  private extractBearer(header?: string): string | null {
    if (!header) return null;
    const [scheme, value] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !value) return null;
    return value.trim();
  }
}

// Guard for the evidence upload routes only (never the JSON-RPC /mcp endpoint):
// accepts the PAT as usual, or a `?ticket=` upload ticket from a tool result.
// A ticket session also carries req.mcpUploadTarget, which the controller
// checks against the bug/task being uploaded to.
@Injectable()
export class McpUploadGuard implements CanActivate {
  constructor(
    private prisma: PrismaService,
    private pat: McpPatGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    if (req.headers?.authorization) return this.pat.canActivate(context);

    const ticket = typeof req.query?.ticket === 'string' ? req.query.ticket : undefined;
    if (!ticket) throw new UnauthorizedException('Missing MCP token or upload ticket');
    const t = verifyUploadTicket(ticket);
    if (!t) throw new UnauthorizedException('Invalid or expired upload ticket');

    const token = await this.prisma.mcpToken.findUnique({ where: { id: t.tokenId } });
    req.mcpSession = await this.pat.sessionFor(token);
    req.mcpUploadTarget = { kind: t.kind, entityId: t.entityId } satisfies McpUploadTarget;
    return true;
  }
}
