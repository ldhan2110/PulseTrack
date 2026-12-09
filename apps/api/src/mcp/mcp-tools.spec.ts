import { vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { McpServerService, toCommentHtml } from './mcp-server.service';
import type { McpSession } from './mcp-pat.guard';
import { publicBaseUrl } from './mcp.controller';
import { verifyUploadTicket } from './mcp-upload-ticket';

function session(scopes: string[], allowWrite = true): McpSession {
  return { userId: 'u1', projectId: 'p1', scopes, allowWrite, tokenId: 't1' };
}

// projectId 'p1' = same project, 'p2' = other project. Keys resolve to whatever
// the id/key string implies via the 'other' sentinel.
function makeServices() {
  const proj = (key: string) => (key === 'other' ? 'p2' : 'p1');
  const tasks = {
    findAll: async (projectId: string) => [{ id: 'task1', projectId }],
    findOne: async (id: string) => ({ id, projectId: proj(id), title: 'T' }),
    findByTaskKey: async (taskKey: string) => ({ id: 'task1', projectId: proj(taskKey), taskKey }),
    create: async (projectId: string, userId: string, dto: any) => ({ id: 'new', projectId, userId, ...dto }),
    update: async (id: string, dto: any, actorId: string) => ({ id, actorId, ...dto }),
  };
  const bugs = {
    findAll: async (projectId: string) => [{ id: 'bug1', projectId }],
    findOne: async (id: string) => ({ id, projectId: proj(id), title: 'B' }),
    findByBugKey: async (bugKey: string) => ({ id: 'bug1', projectId: proj(bugKey), bugKey }),
    create: vi.fn(async (projectId: string, reporterId: string, dto: any) => ({ id: 'bugnew', projectId, reporterId, ...dto })),
    update: vi.fn(async (id: string, dto: any, actorId: string) => ({ id, actorId, ...dto })),
  };
  // One root comment with one reply; both carry like data that MCP must strip.
  const commentTree = (owner: string) => [
    {
      id: 'c1', content: `on ${owner}`, parentId: null, likes: [{ userId: 'u1' }],
      replies: [{ id: 'c2', content: 'reply', parentId: 'c1', likes: [], replies: [] }],
    },
  ];
  const comments = {
    findAll: async (taskId: string) => commentTree(taskId),
    findAllForBug: async (bugId: string) => commentTree(bugId),
    create: vi.fn(async (taskId: string, authorId: string, content: string) => ({ id: 'cnew', taskId, authorId, content })),
    createReply: vi.fn(async (taskId: string, parentId: string, authorId: string, content: string) => ({ id: 'rnew', taskId, parentId, authorId, content })),
    createForBug: vi.fn(async (bugId: string, authorId: string, content: string) => ({ id: 'cnew', bugId, authorId, content })),
    createReplyForBug: vi.fn(async (bugId: string, parentId: string, authorId: string, content: string) => ({ id: 'rnew', bugId, parentId, authorId, content })),
  };
  const testCases = {
    findAll: async (projectId: string) => [{ id: 'tc1', projectId }],
    findOne: async (id: string) => ({ id, projectId: proj(id), title: 'TC' }),
    findByKey: async (testCaseKey: string) => ({ id: 'tc1', projectId: proj(testCaseKey), testCaseKey }),
    create: async (projectId: string, creatorId: string, dto: any) => ({ id: 'tcnew', projectId, ...dto }),
    update: async (id: string, dto: any) => ({ id, ...dto }),
  };
  const timeLogs = {
    create: async (projectId: string, taskId: string, userId: string, dto: any) => ({ id: 'tl1', projectId, taskId, userId, ...dto }),
  };
  const testModules = {
    findAll: async (projectId: string) => [{ id: 'm1', projectId }],
  };
  // Execution 'ex1' lives in p1 with case 'ec1' (testCaseKey TC-1); 'other' → p2.
  const testExecutions = {
    findAll: async (projectId: string) => [{ id: 'ex1', projectId }],
    findOne: async (id: string) => ({
      id,
      projectId: proj(id),
      executionKey: null,
      name: 'E',
      status: 'PENDING',
      cases: [{ id: 'ec1', result: 'NOT_RUN', testCase: { testCaseKey: 'TC-1' } }],
    }),
    findByKey: async (executionKey: string) => ({
      id: 'ex1',
      projectId: proj(executionKey),
      executionKey,
      name: 'E',
      status: 'PENDING',
      cases: [{ id: 'ec1', result: 'NOT_RUN', testCase: { testCaseKey: 'TC-1' } }],
    }),
    create: async (projectId: string, dto: any, userId: string) => ({ id: 'exnew', projectId, userId, ...dto }),
    updateResult: async (executionCaseId: string, userId: string, dto: any) => ({ id: executionCaseId, executedById: userId, ...dto }),
    createAttachment: async (executionCaseId: string, uploaderId: string, file: any) => ({ id: 'att1', executionCaseId, uploaderId, filename: file.originalname, size: file.size }),
  };
  const prisma = {
    testCase: {
      findMany: async ({ where }: any) => {
        const keys: string[] = where.testCaseKey.in;
        // 'TC-1' resolves; anything else is unknown.
        return keys.filter((k) => k === 'TC-1').map((k) => ({ id: 'tc1', testCaseKey: k }));
      },
    },
    testExecutionCase: {
      findUnique: async ({ where }: any) => (where.id === 'ec1'
        ? { id: 'ec1', execution: { projectId: 'p1' } }
        : where.id === 'ecother'
          ? { id: 'ecother', execution: { projectId: 'p2' } }
          : null),
    },
    projectMember: {
      findMany: async ({ where }: any) =>
        where.projectId === 'p1'
          ? [{ user: { id: 'u1', name: 'Ann', username: 'ann', email: 'ann@x.io' } }]
          : [],
      // Only u1 is a member of p1.
      findUnique: async ({ where }: any) =>
        where.projectId_userId.projectId === 'p1' && where.projectId_userId.userId === 'u1'
          ? { projectId: 'p1', userId: 'u1' }
          : null,
    },
    // p1 has bug statuses bs-open / bs-closed; 'ts-todo' is a TASK status and
    // 'bs-p2' belongs to another project.
    workflowStatus: {
      findMany: async ({ where }: any) =>
        where.projectId === 'p1' && where.kind === 'BUG'
          ? [
              { id: 'bs-open', name: 'Open', key: 'OPEN', isDefault: true, isClosed: false },
              { id: 'bs-closed', name: 'Closed', key: 'CLOSED', isDefault: false, isClosed: true },
            ]
          : [],
      findFirst: async ({ where }: any) =>
        where.projectId === 'p1' && where.kind === 'BUG' && ['bs-open', 'bs-closed'].includes(where.id)
          ? { id: where.id }
          : null,
    },
  };
  const attachments = {
    create: vi.fn(async (taskId: string, uploaderId: string, file: any) => ({ id: `tatt-${file.filename}`, taskId, uploaderId })),
  };
  const bugAttachments = {
    create: vi.fn(async (bugId: string, uploaderId: string, file: any) => ({ id: `batt-${file.filename}`, bugId, uploaderId })),
  };
  // p1 labels: Frontend (active), Legacy (inactive).
  const projects = {
    getLabels: vi.fn(async (projectId: string) =>
      projectId === 'p1'
        ? [
            { id: 'lbl-fe', projectId, name: 'Frontend', color: '#3b82f6', isActive: true },
            { id: 'lbl-old', projectId, name: 'Legacy', color: '#999999', isActive: false },
          ]
        : [],
    ),
  };
  const svc = new McpServerService(
    tasks as any, bugs as any, testCases as any, timeLogs as any, testModules as any,
    projects as any, testExecutions as any, attachments as any, prisma as any, comments as any,
    bugAttachments as any,
  );
  return { svc, tasks, bugs, timeLogs, testExecutions, comments, attachments, bugAttachments, projects };
}

const ALL_SCOPES = ['tasks:read', 'bugs:read', 'bugs:create', 'bugs:write', 'tasks:write', 'tasks:logtime', 'testcases:read', 'testcases:write', 'testexec:read', 'testexec:write'];

function tool(svc: McpServerService, s: McpSession, name: string) {
  return svc.tools(s).find((t) => t.name === name)!;
}

describe('MCP read-only tools', () => {
  it('present scope → list_tasks returns data', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:read']), 'list_tasks').handler({});
    expect(JSON.parse(res.content[0].text)).toEqual([{ id: 'task1', projectId: 'p1' }]);
  });

  it('missing scope → list_tasks errors and returns no data', async () => {
    const { svc } = makeServices();
    await expect(tool(svc, session(['bugs:read']), 'list_tasks').handler({})).rejects.toThrow(/scope/);
  });

  it('get_task ignores cross-project id — isolation enforced by token projectId', async () => {
    const { svc } = makeServices();
    await expect(tool(svc, session(['tasks:read']), 'get_task').handler({ id: 'other' })).rejects.toThrow(/not found/i);
    const ok = await tool(svc, session(['tasks:read']), 'get_task').handler({ id: 'task1' });
    expect(JSON.parse(ok.content[0].text).id).toBe('task1');
  });

  it('get_bug enforces the same project isolation', async () => {
    const { svc } = makeServices();
    await expect(tool(svc, session(['bugs:read']), 'get_bug').handler({ id: 'other' })).rejects.toThrow(/not found/i);
  });

  it('list_project_members returns the token project members (unwrapped users); denied without scope', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:read']), 'list_project_members').handler({});
    expect(JSON.parse(res.content[0].text)).toEqual([{ id: 'u1', name: 'Ann', username: 'ann', email: 'ann@x.io' }]);
    await expect(
      tool(svc, session(['bugs:read']), 'list_project_members').handler({}),
    ).rejects.toThrow(/scope: tasks:read/);
  });
});

describe('MCP comment + bug tools', () => {
  it('get_bug resolves by bugKey and still enforces isolation', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['bugs:read']), 'get_bug').handler({ bugKey: 'AXC-BUG-1' });
    expect(JSON.parse(res.content[0].text).bugKey).toBe('AXC-BUG-1');
    await expect(tool(svc, session(['bugs:read']), 'get_bug').handler({ bugKey: 'other' })).rejects.toThrow(/not found/i);
  });

  it('list_task_comments returns the nested thread without likes', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:read']), 'list_task_comments').handler({ taskKey: 'AXC-1' });
    expect(JSON.parse(res.content[0].text)).toEqual([
      {
        id: 'c1', content: 'on task1', parentId: null,
        replies: [{ id: 'c2', content: 'reply', parentId: 'c1', replies: [] }],
      },
    ]);
  });

  it('list_task_comments needs tasks:read and rejects cross-project tasks', async () => {
    const { svc } = makeServices();
    await expect(tool(svc, session(['bugs:read']), 'list_task_comments').handler({ id: 'task1' })).rejects.toThrow(/scope: tasks:read/);
    await expect(tool(svc, session(['tasks:read']), 'list_task_comments').handler({ id: 'other' })).rejects.toThrow(/not found/i);
    await expect(tool(svc, session(['tasks:read']), 'list_task_comments').handler({})).rejects.toThrow(/Provide id or taskKey/);
  });

  it('list_bug_comments needs bugs:read and rejects cross-project bugs', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['bugs:read']), 'list_bug_comments').handler({ id: 'bug1' });
    expect(JSON.parse(res.content[0].text)[0].likes).toBeUndefined();
    await expect(tool(svc, session(['tasks:read']), 'list_bug_comments').handler({ id: 'bug1' })).rejects.toThrow(/scope: bugs:read/);
    await expect(tool(svc, session(['bugs:read']), 'list_bug_comments').handler({ id: 'other' })).rejects.toThrow(/not found/i);
  });

  it('toCommentHtml wraps plain text per line, escapes it, and passes HTML through', () => {
    expect(toCommentHtml('hello world')).toBe('<p>hello world</p>');
    expect(toCommentHtml('line 1\r\n\nline 3')).toBe('<p>line 1</p><p></p><p>line 3</p>');
    expect(toCommentHtml('a < b & c > d')).toBe('<p>a &lt; b &amp; c &gt; d</p>');
    expect(toCommentHtml('<p>already <b>html</b></p>')).toBe('<p>already <b>html</b></p>');
    expect(toCommentHtml('<ul><li>x</li></ul>')).toBe('<ul><li>x</li></ul>');
  });

  it('add_task_comment posts as the token owner, or replies with parentId', async () => {
    const { svc, comments } = makeServices();
    const res = await tool(svc, session(['tasks:write']), 'add_task_comment').handler({ taskKey: 'AXC-1', content: 'hello world' });
    expect(JSON.parse(res.content[0].text)).toEqual({ id: 'cnew', taskId: 'task1', authorId: 'u1', content: '<p>hello world</p>' });
    await tool(svc, session(['tasks:write']), 'add_task_comment').handler({ id: 'task1', content: 'hi', parentId: 'c1' });
    expect(comments.createReply).toHaveBeenCalledWith('task1', 'c1', 'u1', '<p>hi</p>');
  });

  it('add_task_comment needs tasks:write + write consent and rejects cross-project tasks', async () => {
    const { svc, comments } = makeServices();
    await expect(tool(svc, session(['tasks:read']), 'add_task_comment').handler({ id: 'task1', content: 'x' })).rejects.toThrow(/scope: tasks:write/);
    await expect(tool(svc, session(['tasks:write'], false), 'add_task_comment').handler({ id: 'task1', content: 'x' })).rejects.toThrow(/write consent/);
    await expect(tool(svc, session(['tasks:write']), 'add_task_comment').handler({ id: 'other', content: 'x' })).rejects.toThrow(/not found/i);
    await expect(tool(svc, session(['tasks:write']), 'add_task_comment').handler({ content: 'x' })).rejects.toThrow(/Provide id or taskKey/);
    expect(comments.create).not.toHaveBeenCalled();
  });

  it('add_bug_comment posts as the token owner, or replies with parentId', async () => {
    const { svc, comments } = makeServices();
    const res = await tool(svc, session(['bugs:write']), 'add_bug_comment').handler({ bugKey: 'AXC-BUG-1', content: 'hello world' });
    expect(JSON.parse(res.content[0].text)).toEqual({ id: 'cnew', bugId: 'bug1', authorId: 'u1', content: '<p>hello world</p>' });
    await tool(svc, session(['bugs:write']), 'add_bug_comment').handler({ id: 'bug1', content: 'hi', parentId: 'c1' });
    expect(comments.createReplyForBug).toHaveBeenCalledWith('bug1', 'c1', 'u1', '<p>hi</p>');
  });

  it('add_bug_comment needs bugs:write + write consent and rejects cross-project bugs', async () => {
    const { svc, comments } = makeServices();
    await expect(tool(svc, session(['bugs:read']), 'add_bug_comment').handler({ id: 'bug1', content: 'x' })).rejects.toThrow(/scope: bugs:write/);
    await expect(tool(svc, session(['bugs:write'], false), 'add_bug_comment').handler({ id: 'bug1', content: 'x' })).rejects.toThrow(/write consent/);
    await expect(tool(svc, session(['bugs:write']), 'add_bug_comment').handler({ id: 'other', content: 'x' })).rejects.toThrow(/not found/i);
    expect(comments.createForBug).not.toHaveBeenCalled();
  });

  it('create_bug requires bugs:create, and bugs:read alone is not enough', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:read']), 'create_bug').handler({ title: 'Broken', severity: 'HIGH' }),
    ).rejects.toThrow(/scope: bugs:create/);
    expect(bugs.create).not.toHaveBeenCalled();
  });

  it('create_bug is blocked without write consent', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:create'], false), 'create_bug').handler({ title: 'Broken', severity: 'HIGH' }),
    ).rejects.toThrow(/write consent/);
    expect(bugs.create).not.toHaveBeenCalled();
  });

  it('create_bug uses projectId + reporter from the session', async () => {
    const { svc, bugs } = makeServices();
    const res = await tool(svc, session(['bugs:create']), 'create_bug').handler({
      title: 'Broken', severity: 'HIGH', assigneeId: 'u1',
    });
    expect(bugs.create).toHaveBeenCalledWith('p1', 'u1', { title: 'Broken', severity: 'HIGH', assigneeId: 'u1' });
    expect(JSON.parse(res.content[0].text)).toMatchObject({ id: 'bugnew', projectId: 'p1', reporterId: 'u1' });
  });

  it('create_bug rejects an assignee or owner outside the project', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:create']), 'create_bug').handler({ title: 'Broken', severity: 'LOW', assigneeId: 'stranger' }),
    ).rejects.toThrow(/assigneeId is not a member/);
    await expect(
      tool(svc, session(['bugs:create']), 'create_bug').handler({ title: 'Broken', severity: 'LOW', ownerId: 'stranger' }),
    ).rejects.toThrow(/ownerId is not a member/);
    expect(bugs.create).not.toHaveBeenCalled();
  });
});

describe('MCP update_bug / list_bug_statuses', () => {
  it('list_bug_statuses returns this project bug statuses; needs bugs:read', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['bugs:read']), 'list_bug_statuses').handler({});
    expect(JSON.parse(res.content[0].text).map((s: any) => s.id)).toEqual(['bs-open', 'bs-closed']);
    await expect(tool(svc, session(['tasks:read']), 'list_bug_statuses').handler({})).rejects.toThrow(/scope: bugs:read/);
  });

  it('update_bug needs bugs:write — bugs:create alone is not enough', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:create', 'bugs:read']), 'update_bug').handler({ id: 'bug1', severity: 'LOW' }),
    ).rejects.toThrow(/scope: bugs:write/);
    expect(bugs.update).not.toHaveBeenCalled();
  });

  it('update_bug is blocked without write consent', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:write'], false), 'update_bug').handler({ id: 'bug1', severity: 'LOW' }),
    ).rejects.toThrow(/write consent/);
    expect(bugs.update).not.toHaveBeenCalled();
  });

  it('update_bug by bugKey passes only the given fields with the session user as actor', async () => {
    const { svc, bugs } = makeServices();
    await tool(svc, session(['bugs:write']), 'update_bug').handler({
      bugKey: 'TM-BUG-1', severity: 'CRITICAL', workflowStatusId: 'bs-closed', assigneeId: null,
    });
    expect(bugs.update).toHaveBeenCalledWith(
      'bug1', { severity: 'CRITICAL', workflowStatusId: 'bs-closed', assigneeId: null }, 'u1',
    );
  });

  it('update_bug rejects bugs from another project', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:write']), 'update_bug').handler({ bugKey: 'other', severity: 'LOW' }),
    ).rejects.toThrow(/not found/i);
    expect(bugs.update).not.toHaveBeenCalled();
  });

  it('update_bug rejects a task status, another project status, or an unknown status', async () => {
    const { svc, bugs } = makeServices();
    for (const workflowStatusId of ['ts-todo', 'bs-p2', 'nope']) {
      await expect(
        tool(svc, session(['bugs:write']), 'update_bug').handler({ id: 'bug1', workflowStatusId }),
      ).rejects.toThrow(/not a bug status/);
    }
    expect(bugs.update).not.toHaveBeenCalled();
  });

  it('update_bug rejects assignee/owner outside the project', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:write']), 'update_bug').handler({ id: 'bug1', assigneeId: 'stranger' }),
    ).rejects.toThrow(/assigneeId is not a member/);
    await expect(
      tool(svc, session(['bugs:write']), 'update_bug').handler({ id: 'bug1', ownerId: 'stranger' }),
    ).rejects.toThrow(/ownerId is not a member/);
    expect(bugs.update).not.toHaveBeenCalled();
  });
});

describe('MCP write tools', () => {
  it('registers the full read+write surface', () => {
    const { svc } = makeServices();
    const names = svc.tools(session(ALL_SCOPES)).map((t) => t.name).sort();
    expect(names).toEqual([
      'add_bug_comment', 'add_task_comment', 'attach_result_file', 'attach_task_file', 'create_bug', 'create_task', 'create_test_case', 'create_test_execution',
      'get_bug', 'get_task', 'get_test_case', 'get_test_execution',
      'list_bug_comments', 'list_bug_statuses', 'list_bugs', 'list_labels', 'list_project_members', 'list_task_comments', 'list_task_types', 'list_tasks',
      'list_test_cases', 'list_test_executions', 'list_test_modules',
      'log_time', 'update_bug', 'update_execution_result', 'update_task', 'update_test_case',
    ]);
  });

  it('create_task requires tasks:write scope', async () => {
    const { svc } = makeServices();
    await expect(
      tool(svc, session(['tasks:read']), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1' }),
    ).rejects.toThrow(/scope: tasks:write/);
  });

  it('create_task passes projectId + userId from session', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:write']), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1' });
    const out = JSON.parse(res.content[0].text);
    expect(out.projectId).toBe('p1');
    expect(out.userId).toBe('u1');
  });

  it('update_task by taskKey enforces project isolation', async () => {
    const { svc } = makeServices();
    // key resolving to p2 → rejected
    await expect(
      tool(svc, session(['tasks:write']), 'update_task').handler({ taskKey: 'other', title: 'x' }),
    ).rejects.toThrow(/not found/i);
    // same-project key → updates resolved id
    const ok = await tool(svc, session(['tasks:write']), 'update_task').handler({ taskKey: 'AXC-1', title: 'x' });
    expect(JSON.parse(ok.content[0].text).id).toBe('task1');
  });

  it('log_time uses tasks:logtime scope, distinct from tasks:write', async () => {
    const { svc } = makeServices();
    // logtime scope can log
    const ok = await tool(svc, session(['tasks:logtime']), 'log_time').handler({ taskKey: 'AXC-1', minutes: 30 });
    expect(JSON.parse(ok.content[0].text).taskId).toBe('task1');
    // but cannot create_task
    await expect(
      tool(svc, session(['tasks:logtime']), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1' }),
    ).rejects.toThrow(/scope: tasks:write/);
  });

  it('create_test_case requires testcases:write; read-only blocked', async () => {
    const { svc } = makeServices();
    await expect(
      tool(svc, session(['testcases:read']), 'create_test_case').handler({ title: 'Case', moduleId: 'm1' }),
    ).rejects.toThrow(/scope: testcases:write/);
  });

  it('get_test_case rejects cross-project id', async () => {
    const { svc } = makeServices();
    await expect(
      tool(svc, session(['testcases:read']), 'get_test_case').handler({ id: 'other' }),
    ).rejects.toThrow(/not found/i);
  });

  it('list_test_modules returns project modules', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['testcases:read']), 'list_test_modules').handler({});
    expect(JSON.parse(res.content[0].text)).toEqual([{ id: 'm1', projectId: 'p1' }]);
  });
});

describe('MCP test-execution tools', () => {
  it('list_test_executions returns project executions; denied without scope', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['testexec:read']), 'list_test_executions').handler({});
    expect(JSON.parse(res.content[0].text)).toEqual([{ id: 'ex1', projectId: 'p1' }]);
    await expect(
      tool(svc, session(['tasks:read']), 'list_test_executions').handler({}),
    ).rejects.toThrow(/scope: testexec:read/);
  });

  it('get_test_execution returns cases with executionCaseId + testCaseKey; cross-project rejected', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['testexec:read']), 'get_test_execution').handler({ executionKey: 'AXC-TX-1' });
    const out = JSON.parse(res.content[0].text);
    expect(out.cases).toEqual([{ executionCaseId: 'ec1', testCaseKey: 'TC-1', result: 'NOT_RUN' }]);
    await expect(
      tool(svc, session(['testexec:read']), 'get_test_execution').handler({ executionKey: 'other' }),
    ).rejects.toThrow(/not found/i);
  });

  it('create_test_execution resolves keys, assignee = token user; unknown key fails; denied without scope', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['testexec:write']), 'create_test_execution').handler({ name: 'Run', testCaseKeys: ['TC-1'] });
    const out = JSON.parse(res.content[0].text);
    expect(out.projectId).toBe('p1');
    expect(out.assigneeId).toBe('u1');
    expect(out.testCaseIds).toEqual(['tc1']);
    await expect(
      tool(svc, session(['testexec:write']), 'create_test_execution').handler({ name: 'Run', testCaseKeys: ['TC-1', 'NOPE'] }),
    ).rejects.toThrow(/NOPE/);
    await expect(
      tool(svc, session(['testexec:read']), 'create_test_execution').handler({ name: 'Run', testCaseKeys: ['TC-1'] }),
    ).rejects.toThrow(/scope: testexec:write/);
  });

  it('update_execution_result sets result by keys; invalid status rejected; denied without scope', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['testexec:write']), 'update_execution_result').handler({ executionKey: 'AXC-TX-1', testCaseKey: 'TC-1', result: 'FAIL', notes: 'boom' });
    const out = JSON.parse(res.content[0].text);
    expect(out.id).toBe('ec1');
    expect(out.result).toBe('FAIL');
    expect(out.executedById).toBe('u1');
    // invalid enum value rejected by zod parse at registration/validation layer
    const t = tool(svc, session(['testexec:write']), 'update_execution_result');
    expect(t.inputSchema.result.safeParse('PASSED').success).toBe(false);
    await expect(
      tool(svc, session(['testexec:read']), 'update_execution_result').handler({ executionCaseId: 'ec1', result: 'PASS' }),
    ).rejects.toThrow(/scope: testexec:write/);
  });

  it('attach_result_file writes ≤2MB with uploader = token user; >2MB rejected; denied without scope', async () => {
    const { svc } = makeServices();
    const small = Buffer.from('hello').toString('base64');
    const res = await tool(svc, session(['testexec:write']), 'attach_result_file').handler({ executionCaseId: 'ec1', filename: 'shot.png', mimeType: 'image/png', dataBase64: small });
    const out = JSON.parse(res.content[0].text);
    expect(out.uploaderId).toBe('u1');
    expect(out.executionCaseId).toBe('ec1');
    const big = Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64');
    await expect(
      tool(svc, session(['testexec:write']), 'attach_result_file').handler({ executionCaseId: 'ec1', filename: 'big.png', mimeType: 'image/png', dataBase64: big }),
    ).rejects.toThrow(/2MB/);
    await expect(
      tool(svc, session(['testexec:read']), 'attach_result_file').handler({ executionCaseId: 'ec1', filename: 'x.png', mimeType: 'image/png', dataBase64: small }),
    ).rejects.toThrow(/scope: testexec:write/);
  });
});

describe('MCP write consent gate', () => {
  it('write tool with allowWrite:false → hard error, no mutation', async () => {
    const { svc, tasks } = makeServices();
    let created = false;
    tasks.create = async (...args: any[]) => {
      created = true;
      return { id: 'new', projectId: args[0], userId: args[1] };
    };
    await expect(
      tool(svc, session(['tasks:write'], false), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1' }),
    ).rejects.toThrow('Agent writes not permitted: token has no write consent');
    expect(created).toBe(false);
  });

  it('write tool with allowWrite:true → succeeds', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:write'], true), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1' });
    expect(JSON.parse(res.content[0].text).projectId).toBe('p1');
  });

  it('read tool with allowWrite:false → succeeds', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:read'], false), 'list_tasks').handler({});
    expect(JSON.parse(res.content[0].text)).toEqual([{ id: 'task1', projectId: 'p1' }]);
  });

  it('missing scope error precedes consent error', async () => {
    const { svc } = makeServices();
    // has no tasks:write scope AND no consent → the scope error wins.
    await expect(
      tool(svc, session(['tasks:read'], false), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1' }),
    ).rejects.toThrow(/scope: tasks:write/);
  });
});

describe('MCP evidence attachments', () => {
  const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
  const log = (name = 'run.log') => ({ filename: name, mimeType: 'text/plain', dataBase64: b64('boom\n') });
  // Fake ids the create fakes return; their upload dirs are removed afterwards.
  const testDirs = [
    path.join(process.cwd(), 'uploads', 'bugs', 'bugnew'),
    path.join(process.cwd(), 'uploads', 'tasks', 'new'),
    path.join(process.cwd(), 'uploads', 'tasks', 'task1'),
  ];
  afterAll(() => testDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  it('create_bug with 2 small files stores both via BugAttachmentsService and returns uploadPath', async () => {
    const { svc, bugs, bugAttachments } = makeServices();
    bugs.create.mockImplementationOnce(async (projectId: string, reporterId: string, dto: any) => ({
      id: 'bugnew', bugKey: 'AXC-BUG-9', projectId, reporterId, ...dto,
    }));
    const res = await tool(svc, session(['bugs:create', 'bugs:attach']), 'create_bug').handler({
      title: 'Crash', severity: 'HIGH', attachments: [log('a.log'), log('b.txt')],
    });
    const out = JSON.parse(res.content[0].text);
    expect(bugAttachments.create).toHaveBeenCalledTimes(2);
    expect(bugAttachments.create.mock.calls[0][0]).toBe('bugnew');
    expect(bugAttachments.create.mock.calls[0][1]).toBe('u1');
    expect(bugAttachments.create.mock.calls[0][2]).toMatchObject({ originalname: 'a.log', mimetype: 'text/plain', size: 5 });
    expect(out.uploadPath).toBe('/api/mcp/bugs/AXC-BUG-9/attachments');
    expect(out.attachments.map((a: any) => a.filename)).toEqual(['a.log', 'b.txt']);
    expect(out.attachmentErrors).toEqual([]);
    // attachments are not passed through to BugsService.create
    expect(bugs.create.mock.calls[0][2].attachments).toBeUndefined();
    // the stored file exists in the web upload layout
    const stored = bugAttachments.create.mock.calls[0][2].filename;
    expect(fs.existsSync(path.join(process.cwd(), 'uploads', 'bugs', 'bugnew', stored))).toBe(true);
  });

  it('create_bug without attachments still returns uploadPath (falls back to id)', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['bugs:create']), 'create_bug').handler({ title: 'Crash', severity: 'LOW' });
    const out = JSON.parse(res.content[0].text);
    expect(out.uploadPath).toBe('/api/mcp/bugs/bugnew/attachments');
    expect(out.attachments).toBeUndefined();
  });

  it.each([
    ['a file over 200KB', [{ filename: 'big.log', mimeType: 'text/plain', dataBase64: b64(Buffer.alloc(200 * 1024 + 1)) }], /200KB/],
    ['6 files', Array.from({ length: 6 }, (_, i) => log(`f${i}.log`)), /max 5/],
    ['an .svg file', [{ filename: 'x.svg', mimeType: 'image/png', dataBase64: b64('<svg/>') }], /not allowed/],
    ['a text/html file', [{ filename: 'x.txt', mimeType: 'text/html', dataBase64: b64('<p>') }], /not allowed/],
  ])('create_bug rejects %s before creating anything', async (_label, attachments, err) => {
    const { svc, bugs, bugAttachments } = makeServices();
    await expect(
      tool(svc, session(['bugs:create', 'bugs:attach']), 'create_bug').handler({ title: 'Crash', severity: 'HIGH', attachments }),
    ).rejects.toThrow(err);
    expect(bugs.create).not.toHaveBeenCalled();
    expect(bugAttachments.create).not.toHaveBeenCalled();
  });

  it('inline attachments schema caps the list at 5', () => {
    const { svc } = makeServices();
    const schema = tool(svc, session(['bugs:create']), 'create_bug').inputSchema.attachments as any;
    expect(schema.safeParse(Array.from({ length: 6 }, (_, i) => log(`f${i}.log`))).success).toBe(false);
    expect(schema.safeParse([log()]).success).toBe(true);
  });

  it('create_bug with attachments but without bugs:attach → scope error, nothing created', async () => {
    const { svc, bugs } = makeServices();
    await expect(
      tool(svc, session(['bugs:create']), 'create_bug').handler({ title: 'Crash', severity: 'HIGH', attachments: [log()] }),
    ).rejects.toThrow(/scope: bugs:attach/);
    expect(bugs.create).not.toHaveBeenCalled();
  });

  it('create_task with attachments but without tasks:attach → scope error, nothing created', async () => {
    const { svc, tasks } = makeServices();
    let created = false;
    tasks.create = async (...args: any[]) => {
      created = true;
      return { id: 'new', projectId: args[0], userId: args[1] };
    };
    await expect(
      tool(svc, session(['tasks:write']), 'create_task').handler({ title: 'Hello', taskTypeId: 'tt1', attachments: [log()] }),
    ).rejects.toThrow(/scope: tasks:attach/);
    expect(created).toBe(false);
  });

  it('create_task with attachments stores them via AttachmentsService and returns uploadPath', async () => {
    const { svc, attachments } = makeServices();
    const res = await tool(svc, session(['tasks:write', 'tasks:attach']), 'create_task').handler({
      title: 'Hello', taskTypeId: 'tt1', attachments: [log()],
    });
    const out = JSON.parse(res.content[0].text);
    expect(attachments.create).toHaveBeenCalledTimes(1);
    expect(attachments.create.mock.calls[0][0]).toBe('new');
    expect(out.uploadPath).toBe('/api/mcp/tasks/new/attachments');
    expect(out.attachments).toHaveLength(1);
  });

  it('insert throws → the written file is removed and reported in attachmentErrors; bug is kept', async () => {
    const { svc, bugAttachments } = makeServices();
    let stored = '';
    bugAttachments.create.mockImplementationOnce(async (_bugId: string, _u: string, file: any) => {
      stored = path.join(process.cwd(), 'uploads', 'bugs', 'bugnew', file.filename);
      expect(fs.existsSync(stored)).toBe(true);
      throw new Error('db down');
    });
    const res = await tool(svc, session(['bugs:create', 'bugs:attach']), 'create_bug').handler({
      title: 'Crash', severity: 'HIGH', attachments: [log('a.log'), log('b.log')],
    });
    const out = JSON.parse(res.content[0].text);
    expect(out.id).toBe('bugnew');
    expect(stored).not.toBe('');
    expect(fs.existsSync(stored)).toBe(false);
    expect(out.attachmentErrors).toEqual([{ filename: 'a.log', error: 'db down' }]);
    expect(out.attachments.map((a: any) => a.filename)).toEqual(['b.log']);
  });

  it('attach_task_file removes the written file when the insert throws (contract unchanged)', async () => {
    const { svc, attachments } = makeServices();
    let stored = '';
    attachments.create.mockImplementationOnce(async (_taskId: string, _u: string, file: any) => {
      stored = path.join(process.cwd(), 'uploads', 'tasks', 'task1', file.filename);
      throw new Error('db down');
    });
    await expect(
      tool(svc, session(['tasks:attach']), 'attach_task_file').handler({ taskKey: 'AXC-1', filename: 'spec.md', mimeType: 'text/markdown', dataBase64: b64('# hi') }),
    ).rejects.toThrow('db down');
    expect(stored).not.toBe('');
    expect(fs.existsSync(stored)).toBe(false);
  });

  it('get_bug and get_task include uploadPath', async () => {
    const { svc } = makeServices();
    const bug = JSON.parse((await tool(svc, session(['bugs:read']), 'get_bug').handler({ bugKey: 'AXC-BUG-1' })).content[0].text);
    expect(bug.uploadPath).toBe('/api/mcp/bugs/AXC-BUG-1/attachments');
    const task = JSON.parse((await tool(svc, session(['tasks:read']), 'get_task').handler({ id: 'task1' })).content[0].text);
    expect(task.uploadPath).toBe('/api/mcp/tasks/task1/attachments');
  });
});

describe('MCP steers agents to uploadUrl instead of base64 images', () => {
  const b64 = (s: string) => Buffer.from(s).toString('base64');

  it('create_bug rejects an inline image before creating anything, pointing to uploadUrl', async () => {
    const { svc, bugs, bugAttachments } = makeServices();
    await expect(
      tool(svc, session(['bugs:create', 'bugs:attach']), 'create_bug').handler({
        title: 'Crash', severity: 'HIGH',
        attachments: [{ filename: 'shot.jpg', mimeType: 'image/jpeg', dataBase64: b64('\xff\xd8\xff') }],
      }),
    ).rejects.toThrow(/text\/log files only.*uploadUrl/s);
    expect(bugs.create).not.toHaveBeenCalled();
    expect(bugAttachments.create).not.toHaveBeenCalled();
  });

  it.each(['text/plain', 'text/csv', 'application/json', 'application/x-ndjson', 'text/plain; charset=utf-8'])(
    'create_task accepts inline %s',
    async (mimeType) => {
      const { svc, attachments } = makeServices();
      await tool(svc, session(['tasks:write', 'tasks:attach']), 'create_task').handler({
        title: 'Hello', taskTypeId: 'tt1', attachments: [{ filename: 'out.txt', mimeType, dataBase64: b64('ok') }],
      });
      expect(attachments.create).toHaveBeenCalledTimes(1);
    },
  );

  it('create_task rejects an inline PDF', async () => {
    const { svc, attachments } = makeServices();
    await expect(
      tool(svc, session(['tasks:write', 'tasks:attach']), 'create_task').handler({
        title: 'Hello', taskTypeId: 'tt1', attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', dataBase64: b64('%PDF') }],
      }),
    ).rejects.toThrow(/uploadUrl/);
    expect(attachments.create).not.toHaveBeenCalled();
  });

  it('results carry an absolute uploadUrl when the base URL is known', async () => {
    const { svc } = makeServices();
    const base = 'https://careone.example.com';
    const created = JSON.parse((await svc.tools(session(['bugs:create']), base).find((t) => t.name === 'create_bug')!
      .handler({ title: 'Crash', severity: 'LOW' })).content[0].text);
    expect(created.uploadUrl).toBe(`${base}/api/mcp/bugs/bugnew/attachments`);
    const bug = JSON.parse((await svc.tools(session(['bugs:read']), base).find((t) => t.name === 'get_bug')!
      .handler({ bugKey: 'AXC-BUG-1' })).content[0].text);
    expect(bug.uploadUrl).toBe(`${base}/api/mcp/bugs/AXC-BUG-1/attachments`);
    const task = JSON.parse((await svc.tools(session(['tasks:read']), base).find((t) => t.name === 'get_task')!
      .handler({ id: 'task1' })).content[0].text);
    expect(task.uploadUrl).toBe(`${base}/api/mcp/tasks/task1/attachments`);
  });

  it('with the attach scope + write consent, uploadUrl carries a ticket bound to this token and entity', async () => {
    const { svc, bugs } = makeServices();
    const base = 'https://careone.example.com';
    bugs.create.mockImplementationOnce(async (projectId: string, reporterId: string, dto: any) => ({
      id: 'bugnew', bugKey: 'AXC-BUG-9', projectId, reporterId, ...dto,
    }));
    const created = JSON.parse((await svc.tools(session(['bugs:create', 'bugs:attach']), base).find((t) => t.name === 'create_bug')!
      .handler({ title: 'Crash', severity: 'LOW' })).content[0].text);
    expect(created.uploadPath).toBe('/api/mcp/bugs/AXC-BUG-9/attachments');
    expect(created.uploadUrl).toBe(`${base}/api/mcp/bugs/AXC-BUG-9/attachments?ticket=${created.uploadTicket}`);
    expect(verifyUploadTicket(created.uploadTicket)).toMatchObject({ tokenId: 't1', kind: 'bug', entityId: 'bugnew' });
    expect(new Date(created.uploadTicketExpiresAt).getTime()).toBeGreaterThan(Date.now());

    const task = JSON.parse((await svc.tools(session(['tasks:read', 'tasks:attach']), base).find((t) => t.name === 'get_task')!
      .handler({ id: 'task1' })).content[0].text);
    expect(verifyUploadTicket(task.uploadTicket)).toMatchObject({ kind: 'task', entityId: 'task1' });
    expect(task.uploadUrl).toContain('?ticket=');
  });

  it('no ticket without the attach scope or without write consent', async () => {
    const { svc } = makeServices();
    const noScope = JSON.parse((await tool(svc, session(['bugs:read']), 'get_bug').handler({ bugKey: 'AXC-BUG-1' })).content[0].text);
    expect(noScope.uploadTicket).toBeUndefined();
    const noConsent = JSON.parse((await tool(svc, session(['bugs:read', 'bugs:attach'], false), 'get_bug').handler({ bugKey: 'AXC-BUG-1' })).content[0].text);
    expect(noConsent.uploadTicket).toBeUndefined();
    const wrongKind = JSON.parse((await tool(svc, session(['bugs:read', 'tasks:attach']), 'get_bug').handler({ bugKey: 'AXC-BUG-1' })).content[0].text);
    expect(wrongKind.uploadTicket).toBeUndefined();
  });

  it('create/get tool descriptions tell the agent to upload from disk with the .mcp.json header', () => {
    const { svc } = makeServices();
    for (const name of ['create_bug', 'create_task', 'get_bug', 'get_task']) {
      const d = tool(svc, session([]), name).description;
      expect(d).toMatch(/never base64 a screenshot/);
      expect(d).toContain('uploadUrl');
      expect(d).toContain(".mcp.json').mcpServers.pulsetrack.headers.Authorization");
      expect(d).toMatch(/never printed/);
      // Windows PowerShell: plain `curl` is Invoke-WebRequest, so the recipe must say curl.exe.
      expect(d).toContain('curl.exe -sS -F "files=@');
      expect(d).toContain('(Get-Content .mcp.json -Raw | ConvertFrom-Json).mcpServers.pulsetrack.headers.Authorization');
      expect(d).toMatch(/must exist on disk/);
    }
  });
});

describe('publicBaseUrl', () => {
  const req = (headers: Record<string, string>, protocol = 'http') => ({ headers, protocol }) as any;
  afterEach(() => {
    delete process.env.MCP_PUBLIC_URL;
  });

  it('uses MCP_PUBLIC_URL when set (trailing slash trimmed)', () => {
    process.env.MCP_PUBLIC_URL = 'https://careone.example.com/';
    expect(publicBaseUrl(req({ host: 'localhost:3000' }))).toBe('https://careone.example.com');
  });

  it('prefers proxy headers over Host', () => {
    expect(publicBaseUrl(req({ host: 'api:3000', 'x-forwarded-host': 'careone.example.com', 'x-forwarded-proto': 'https, http' })))
      .toBe('https://careone.example.com');
  });

  it('falls back to Host + request protocol, or undefined without a host', () => {
    expect(publicBaseUrl(req({ host: 'localhost:3000' }))).toBe('http://localhost:3000');
    expect(publicBaseUrl(req({}))).toBeUndefined();
  });
});

describe('MCP labels', () => {
  it('list_labels works with tasks:read or bugs:read, not without', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['bugs:read']), 'list_labels').handler({});
    expect(JSON.parse(res.content[0].text).map((l: any) => l.name)).toEqual(['Frontend', 'Legacy']);
    await expect(tool(svc, session(['tasks:read']), 'list_labels').handler({})).resolves.toBeDefined();
    await expect(tool(svc, session(['testcases:read']), 'list_labels').handler({})).rejects.toThrow(/scope/);
  });

  it('update_task maps label names (case-insensitive) to ids', async () => {
    const { svc } = makeServices();
    const res = await tool(svc, session(['tasks:write']), 'update_task').handler({ id: 'task1', labels: ['frontend'] });
    const out = JSON.parse(res.content[0].text);
    expect(out.labelIds).toEqual(['lbl-fe']);
    expect(out.labels).toBeUndefined();
  });

  it('create_bug passes labelIds and rejects unknown names', async () => {
    const { svc, bugs } = makeServices();
    await tool(svc, session(['bugs:create']), 'create_bug').handler({ title: 'Broken', severity: 'HIGH', labels: ['Frontend'] });
    expect(bugs.create.mock.calls[0][2].labelIds).toEqual(['lbl-fe']);
    await expect(
      tool(svc, session(['bugs:write']), 'update_bug').handler({ id: 'bug1', labels: ['Nope'] }),
    ).rejects.toThrow('Unknown label(s): Nope');
    expect(bugs.update).not.toHaveBeenCalled();
  });
});
