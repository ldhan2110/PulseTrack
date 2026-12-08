import { hasPermission, SYSTEM_ROLE_PERMISSIONS } from '../auth/permissions';
import type { RolePermissions } from '../auth/permissions';

// Role permissions each MCP scope needs — mirrors the @RequirePermission gates on
// the REST routes the matching tools wrap, so a token can never do more over MCP
// than its owner can do in the web app. Time logs have no REST gate beyond
// membership, so tasks:logtime only needs task view.
export const SCOPE_PERMISSIONS: Record<string, Array<[area: string, action: string]>> = {
  'tasks:read': [['tasks', 'view']],
  'tasks:write': [['tasks', 'create'], ['tasks', 'update'], ['comments', 'create']],
  'tasks:logtime': [['tasks', 'view']],
  'tasks:attach': [['attachments', 'create']],
  'bugs:read': [['bugs', 'view']],
  'bugs:create': [['bugs', 'create']],
  'bugs:write': [['bugs', 'update'], ['comments', 'create']],
  'bugs:attach': [['attachments', 'create']],
  'testcases:read': [['testCases', 'view']],
  'testcases:write': [['testCases', 'create'], ['testCases', 'update']],
  'testexec:read': [['testExecutions', 'view']],
  'testexec:write': [['testExecutions', 'create'], ['testExecutions', 'update']],
};

type RoleLike = { isSystem: boolean; permissions: unknown } | null | undefined;

// Effective permissions of a project role (system roles get everything).
export function permissionsOf(role: RoleLike): RolePermissions | null {
  if (!role) return null;
  return role.isSystem ? SYSTEM_ROLE_PERMISSIONS : (role.permissions as RolePermissions);
}

export function scopeAllowed(scope: string, permissions: RolePermissions | null): boolean {
  const needs = SCOPE_PERMISSIONS[scope];
  if (!needs || !permissions) return false;
  return needs.every(([area, action]) => hasPermission(permissions, area, action));
}

// Scopes in `scopes` the role does not grant.
export function disallowedScopes(scopes: string[], permissions: RolePermissions | null): string[] {
  return scopes.filter((s) => !scopeAllowed(s, permissions));
}
