import { vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import express from 'express';
import multer from 'multer';
import request from 'supertest';
import { HttpException } from '@nestjs/common';
import {
  McpUploadController, mcpEvidenceUploadOptions, mcpTmpDir, MCP_UPLOAD_MAX_FILES,
} from './mcp-upload.controller';
import type { McpSession } from './mcp-pat.guard';

// Runs the controller behind the same multer options Nest's FilesInterceptor
// uses, in a real temp dir (process.cwd() is pointed at it), with faked services.
// 'other' refs live in project p2; everything else in p1.

let root: string;
let cwdSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-upload-'));
  cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(root);
});
afterEach(() => {
  cwdSpy.mockRestore();
  fs.rmSync(root, { recursive: true, force: true });
});

function session(scopes: string[], allowWrite = true): McpSession {
  return { userId: 'u1', projectId: 'p1', scopes, allowWrite, tokenId: 't1' };
}

function makeApp(s: McpSession, target?: { kind: 'bug' | 'task'; entityId: string }) {
  const proj = (ref: string) => (ref.includes('other') ? 'p2' : 'p1');
  const bugs = {
    findByBugKey: vi.fn(async (k: string) => (k.includes('BUG') ? { id: 'bug1', projectId: proj(k), bugKey: k } : null)),
    findOne: vi.fn(async (id: string) => ({ id, projectId: proj(id) })),
  };
  const tasks = {
    findByTaskKey: vi.fn(async (k: string) => (k.includes('-') ? { id: 'task1', projectId: proj(k), taskKey: k } : null)),
    findOne: vi.fn(async (id: string) => ({ id, projectId: proj(id) })),
  };
  const bugAttachments = { create: vi.fn(async (_id: string, _u: string, f: any) => ({ id: `ba-${f.filename}` })) };
  const attachments = { create: vi.fn(async (_id: string, _u: string, f: any) => ({ id: `ta-${f.filename}` })) };
  const ctrl = new McpUploadController(bugs as any, tasks as any, bugAttachments as any, attachments as any);

  const upload = multer(mcpEvidenceUploadOptions as multer.Options).array('files', MCP_UPLOAD_MAX_FILES);
  const app = express();
  app.use((req: any, _res, next) => {
    req.mcpSession = s;
    if (target) req.mcpUploadTarget = target;
    next();
  });
  const route = (fn: (ref: string, req: any, files: any) => Promise<unknown>) =>
    (req: any, res: any, next: any) =>
      upload(req, res, (err: any) => {
        if (err) return next(err);
        fn(req.params.ref, req, req.files).then((body) => res.status(201).json(body), next);
      });
  app.post('/mcp/bugs/:ref/attachments', route((r, q, f) => ctrl.uploadBugEvidence(r, q, f)));
  app.post('/mcp/tasks/:ref/attachments', route((r, q, f) => ctrl.uploadTaskEvidence(r, q, f)));
  app.use((err: any, _req: any, res: any, _next: any) => {
    const status = err instanceof HttpException ? err.getStatus() : 500;
    res.status(status).json({ message: err.message });
  });
  return { app, bugs, tasks, bugAttachments, attachments };
}

const tmpFiles = () => (fs.existsSync(mcpTmpDir()) ? fs.readdirSync(mcpTmpDir()) : []);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

describe('POST /mcp/bugs/:ref/attachments', () => {
  it('own-project bug → service called, file moved into uploads/bugs/<id>, temp dir empty', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']));
    const res = await request(app)
      .post('/mcp/bugs/AXC-BUG-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' })
      .attach('files', Buffer.from('boom'), { filename: 'run.log', contentType: 'text/plain' });
    expect(res.status).toBe(201);
    expect(res.body.attachments).toHaveLength(2);
    expect(res.body.attachments[0]).toMatchObject({ filename: 'shot.png', size: png.length, mimeType: 'image/png' });
    expect(bugAttachments.create).toHaveBeenCalledTimes(2);
    const [bugId, userId, file] = bugAttachments.create.mock.calls[0];
    expect(bugId).toBe('bug1');
    expect(userId).toBe('u1');
    const dest = path.join(root, 'uploads', 'bugs', 'bug1', file.filename);
    expect(fs.readFileSync(dest)).toEqual(png);
    expect(tmpFiles()).toEqual([]);
  });

  it('resolves a raw id too', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']));
    const res = await request(app)
      .post('/mcp/bugs/raw-id-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(bugAttachments.create.mock.calls[0][0]).toBe('raw-id-1');
  });

  it('bug in another project → 404, temp file removed, nothing recorded', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']));
    const res = await request(app)
      .post('/mcp/bugs/other-BUG-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(404);
    expect(bugAttachments.create).not.toHaveBeenCalled();
    expect(tmpFiles()).toEqual([]);
  });

  it('missing bugs:attach → 403', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:create', 'tasks:attach']));
    const res = await request(app)
      .post('/mcp/bugs/AXC-BUG-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/bugs:attach/);
    expect(bugAttachments.create).not.toHaveBeenCalled();
    expect(tmpFiles()).toEqual([]);
  });

  it('allowWrite=false → 403', async () => {
    const { app } = makeApp(session(['bugs:attach'], false));
    const res = await request(app)
      .post('/mcp/bugs/AXC-BUG-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/write consent/);
    expect(tmpFiles()).toEqual([]);
  });

  it.each([
    ['page.html', 'text/plain'],
    ['icon.svg', 'image/png'],
    ['x.txt', 'text/html'],
  ])('%s (%s) → rejected by the file filter', async (filename, contentType) => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']));
    const res = await request(app)
      .post('/mcp/bugs/AXC-BUG-1/attachments')
      .attach('files', Buffer.from('<b>x</b>'), { filename, contentType });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not allowed/);
    expect(bugAttachments.create).not.toHaveBeenCalled();
    expect(tmpFiles()).toEqual([]);
  });

  it('no files → 400', async () => {
    const { app } = makeApp(session(['bugs:attach']));
    const res = await request(app).post('/mcp/bugs/AXC-BUG-1/attachments').field('x', '1');
    expect(res.status).toBe(400);
  });

  it('insert throws → moved file removed, temp dir empty', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']));
    bugAttachments.create.mockRejectedValueOnce(new Error('db down'));
    const res = await request(app)
      .post('/mcp/bugs/AXC-BUG-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(500);
    expect(fs.readdirSync(path.join(root, 'uploads', 'bugs', 'bug1'))).toEqual([]);
    expect(tmpFiles()).toEqual([]);
  });

  it('strips directory parts from the original filename', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']));
    const res = await request(app)
      .post('/mcp/bugs/AXC-BUG-1/attachments')
      .attach('files', png, { filename: '..\\..\\evil.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(bugAttachments.create.mock.calls[0][2].originalname).toBe('evil.png');
  });
});

describe('POST /mcp/tasks/:ref/attachments', () => {
  it('own-project task → service called, file moved into uploads/tasks/<id>, temp dir empty', async () => {
    const { app, attachments } = makeApp(session(['tasks:attach']));
    const res = await request(app)
      .post('/mcp/tasks/AXC-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.attachments).toHaveLength(1);
    const [taskId, userId, file] = attachments.create.mock.calls[0];
    expect(taskId).toBe('task1');
    expect(userId).toBe('u1');
    expect(fs.existsSync(path.join(root, 'uploads', 'tasks', 'task1', file.filename))).toBe(true);
    expect(tmpFiles()).toEqual([]);
  });

  it('task in another project → 404, temp file removed', async () => {
    const { app, attachments } = makeApp(session(['tasks:attach']));
    const res = await request(app)
      .post('/mcp/tasks/other-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(res.status).toBe(404);
    expect(attachments.create).not.toHaveBeenCalled();
    expect(tmpFiles()).toEqual([]);
  });

  it('missing tasks:attach → 403; allowWrite=false → 403', async () => {
    const a = makeApp(session(['bugs:attach', 'tasks:write']));
    const r1 = await request(a.app)
      .post('/mcp/tasks/AXC-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(r1.status).toBe(403);
    const b = makeApp(session(['tasks:attach'], false));
    const r2 = await request(b.app)
      .post('/mcp/tasks/AXC-1/attachments')
      .attach('files', png, { filename: 'shot.png', contentType: 'image/png' });
    expect(r2.status).toBe(403);
    expect(tmpFiles()).toEqual([]);
  });

  it('.js file → rejected by the file filter', async () => {
    const { app, attachments } = makeApp(session(['tasks:attach']));
    const res = await request(app)
      .post('/mcp/tasks/AXC-1/attachments')
      .attach('files', Buffer.from('alert(1)'), { filename: 'x.js', contentType: 'text/plain' });
    expect(res.status).toBe(400);
    expect(attachments.create).not.toHaveBeenCalled();
  });
});

describe('upload ticket target (req.mcpUploadTarget)', () => {
  const post = (app: any, url: string) =>
    request(app).post(url).attach('files', png, { filename: 'shot.png', contentType: 'image/png' });

  it('ticket for this bug → 201', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']), { kind: 'bug', entityId: 'bug1' });
    const res = await post(app, '/mcp/bugs/AXC-BUG-1/attachments');
    expect(res.status).toBe(201);
    expect(bugAttachments.create).toHaveBeenCalledTimes(1);
  });

  it('ticket for another bug → 403, nothing stored, temp dir empty', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach']), { kind: 'bug', entityId: 'bug-other' });
    const res = await post(app, '/mcp/bugs/AXC-BUG-1/attachments');
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not valid for this bug/);
    expect(bugAttachments.create).not.toHaveBeenCalled();
    expect(tmpFiles()).toEqual([]);
  });

  it('task ticket on the bug route (same id) → 403', async () => {
    const { app, bugAttachments } = makeApp(session(['bugs:attach', 'tasks:attach']), { kind: 'task', entityId: 'bug1' });
    const res = await post(app, '/mcp/bugs/AXC-BUG-1/attachments');
    expect(res.status).toBe(403);
    expect(bugAttachments.create).not.toHaveBeenCalled();
  });

  it('ticket for this task → 201; for another task → 403', async () => {
    const ok = makeApp(session(['tasks:attach']), { kind: 'task', entityId: 'task1' });
    expect((await post(ok.app, '/mcp/tasks/AXC-1/attachments')).status).toBe(201);
    const bad = makeApp(session(['tasks:attach']), { kind: 'task', entityId: 'task9' });
    expect((await post(bad.app, '/mcp/tasks/AXC-1/attachments')).status).toBe(403);
    expect(bad.attachments.create).not.toHaveBeenCalled();
  });

  it('ticket does not bypass the scope check', async () => {
    const { app } = makeApp(session(['bugs:create']), { kind: 'bug', entityId: 'bug1' });
    expect((await post(app, '/mcp/bugs/AXC-BUG-1/attachments')).status).toBe(403);
  });
});
