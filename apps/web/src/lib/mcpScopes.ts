// Mirrors apps/api/src/mcp/mcp-scope-permissions.ts — role permissions each MCP
// scope needs. The API is authoritative; this only greys out scopes in the UI.
export const MCP_SCOPE_PERMISSIONS: Record<string, Array<[area: string, action: string]>> = {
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

export function mcpScopeAllowed(scope: string, can: (area: string, action: string) => boolean): boolean {
  const needs = MCP_SCOPE_PERMISSIONS[scope];
  return !!needs && needs.every(([area, action]) => can(area, action));
}
