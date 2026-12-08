import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ProjectRolesGuard } from '../auth/project-roles.guard';
import { hasPermission } from '../auth/permissions';
import { McpTokenService, type TokenActor } from './mcp-token.service';
import { CreateMcpTokenDto } from './dto/create-mcp-token.dto';

// Any project member can mint, list and revoke their OWN tokens; managers
// (projectSettings:update) also see and revoke everyone's. ProjectRolesGuard
// enforces membership and attaches the caller's role permissions.
function actorOf(req: any): TokenActor {
  const { id, permissions, isSystemRole } = req.user;
  return {
    userId: id,
    permissions,
    canManage: isSystemRole === true || hasPermission(permissions, 'projectSettings', 'update'),
  };
}

@Controller('projects/:projectId/mcp-tokens')
@UseGuards(JwtAuthGuard, ProjectRolesGuard)
export class McpTokenController {
  constructor(private readonly service: McpTokenService) {}

  @Get()
  list(@Param('projectId') projectId: string, @Req() req: any) {
    return this.service.list(projectId, actorOf(req));
  }

  @Post()
  create(
    @Param('projectId') projectId: string,
    @Req() req: any,
    @Body() dto: CreateMcpTokenDto,
  ) {
    return this.service.createToken(projectId, actorOf(req), dto);
  }

  @Delete(':id')
  revoke(@Param('projectId') projectId: string, @Param('id') id: string, @Req() req: any) {
    return this.service.revoke(projectId, id, actorOf(req));
  }
}
