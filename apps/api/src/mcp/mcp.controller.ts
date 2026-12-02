import { All, Controller, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { McpPatGuard } from './mcp-pat.guard';
import type { McpSession } from './mcp-pat.guard';
import { McpServerService } from './mcp-server.service';

// The /mcp endpoint. NOT behind JwtAuthGuard — McpPatGuard is the trust boundary
// (external agents have no Keycloak session). Stateless streamable HTTP: one
// server + transport per request, torn down on close.
@Controller('mcp')
@UseGuards(McpPatGuard)
export class McpController {
  constructor(private readonly servers: McpServerService) {}

  @All()
  async handle(@Req() req: Request, @Res() res: Response) {
    const session = (req as any).mcpSession as McpSession;
    const server = this.servers.build(session, publicBaseUrl(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

    res.on('close', () => {
      void transport.close();
      void server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, (req as any).body);
  }
}

// Public origin of this API, used to hand agents an absolute uploadUrl.
// MCP_PUBLIC_URL (e.g. https://careone.example.com) wins; otherwise it is taken
// from the proxy headers / Host of this request.
export function publicBaseUrl(req: Pick<Request, 'headers' | 'protocol'>): string | undefined {
  const fixed = process.env.MCP_PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  const first = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v)?.split(',')[0].trim() || undefined;
  const host = first(req.headers['x-forwarded-host']) ?? first(req.headers.host);
  if (!host) return undefined;
  const proto = first(req.headers['x-forwarded-proto']) ?? req.protocol ?? 'http';
  return `${proto}://${host}`;
}
