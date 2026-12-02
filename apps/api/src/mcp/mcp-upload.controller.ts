import {
  BadRequestException, Controller, ForbiddenException, HttpCode, NotFoundException,
  Param, Post, Req, UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { McpUploadGuard, type McpSession, type McpUploadTarget } from './mcp-pat.guard';
import type { UploadKind } from './mcp-upload-ticket';
import { requireScope } from './mcp-server.service';
import { BugsService } from '../bugs/bugs.service';
import { TasksService } from '../tasks/tasks.service';
import { BugAttachmentsService } from '../bug-attachments/bug-attachments.service';
import { AttachmentsService } from '../attachments/attachments.service';
import { assertAllowedEvidence, safeBasename } from '../common/upload/evidence-file';

export const MCP_UPLOAD_MAX_FILES = 5;
export const MCP_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

// Resolved per call (not at import) so the upload root follows process.cwd().
const uploadsRoot = () => path.join(process.cwd(), 'uploads');
export const mcpTmpDir = () => path.join(uploadsRoot(), 'mcp-tmp');

export const mcpEvidenceUploadOptions: MulterOptions = {
  storage: diskStorage({
    destination: (_req, _file, cb) => {
      const dir = mcpTmpDir();
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      cb(null, `${randomUUID()}${path.extname(safeBasename(file.originalname))}`);
    },
  }),
  limits: { fileSize: MCP_UPLOAD_MAX_BYTES, files: MCP_UPLOAD_MAX_FILES },
  fileFilter: (_req, file, cb) => {
    try {
      assertAllowedEvidence(file.originalname, file.mimetype);
      cb(null, true);
    } catch (e) {
      cb(new BadRequestException((e as Error).message), false);
    }
  },
};

type Saved = { id: string; filename: string; size: number; mimeType: string };

// PAT-authorized multipart upload of evidence files for MCP agents. Sending the
// bytes as multipart keeps them out of the model's output tokens (unlike base64
// tool args). Files land in a temp dir, are moved into the same layout the web
// upload routes use, and are recorded through the same services, so history
// entries and the UI behave exactly like a web upload. The token's project is
// the isolation boundary: an entity in another project is a 404.
// Auth is the PAT (Authorization header) or a `?ticket=` upload ticket from a
// tool result; a ticket only works for the one bug/task it was minted for.
@Controller('mcp')
@UseGuards(McpUploadGuard)
export class McpUploadController {
  constructor(
    private readonly bugs: BugsService,
    private readonly tasks: TasksService,
    private readonly bugAttachments: BugAttachmentsService,
    private readonly attachments: AttachmentsService,
  ) {}

  @Post('bugs/:ref/attachments')
  @HttpCode(201)
  @UseInterceptors(FilesInterceptor('files', MCP_UPLOAD_MAX_FILES, mcpEvidenceUploadOptions))
  async uploadBugEvidence(
    @Param('ref') ref: string,
    @Req() req: any,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    try {
      const session = req.mcpSession as McpSession;
      this.assertScope(session, 'bugs:attach');
      this.assertFiles(files);
      const bug = await this.findInProject(session, ref, (k) => this.bugs.findByBugKey(k), (id) => this.bugs.findOne(id));
      if (!bug) throw new NotFoundException('Bug not found');
      this.assertTicketTarget(req, 'bug', bug.id);
      return {
        attachments: await this.store(files, path.join(uploadsRoot(), 'bugs', bug.id), (f) =>
          this.bugAttachments.create(bug.id, session.userId, f),
        ),
      };
    } finally {
      cleanupTemp(files);
    }
  }

  @Post('tasks/:ref/attachments')
  @HttpCode(201)
  @UseInterceptors(FilesInterceptor('files', MCP_UPLOAD_MAX_FILES, mcpEvidenceUploadOptions))
  async uploadTaskEvidence(
    @Param('ref') ref: string,
    @Req() req: any,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    try {
      const session = req.mcpSession as McpSession;
      this.assertScope(session, 'tasks:attach');
      this.assertFiles(files);
      const task = await this.findInProject(session, ref, (k) => this.tasks.findByTaskKey(k), (id) => this.tasks.findOne(id));
      if (!task) throw new NotFoundException('Task not found');
      this.assertTicketTarget(req, 'task', task.id);
      return {
        attachments: await this.store(files, path.join(uploadsRoot(), 'tasks', task.id), (f) =>
          this.attachments.create(task.id, session.userId, f),
        ),
      };
    } finally {
      cleanupTemp(files);
    }
  }

  private assertScope(session: McpSession | undefined, scope: string) {
    if (!session) throw new ForbiddenException('Missing MCP session');
    try {
      requireScope(session, scope);
    } catch (e) {
      throw new ForbiddenException((e as Error).message);
    }
  }

  // A ticket-authorized request may only upload to the entity it was minted for.
  private assertTicketTarget(req: any, kind: UploadKind, entityId: string) {
    const target = req.mcpUploadTarget as McpUploadTarget | undefined;
    if (target && (target.kind !== kind || target.entityId !== entityId)) {
      throw new ForbiddenException(`Upload ticket is not valid for this ${kind}`);
    }
  }

  private assertFiles(files: Express.Multer.File[] | undefined) {
    if (!files?.length) throw new BadRequestException('No files uploaded (multipart field "files")');
  }

  // ref is a human key (e.g. CARIS-BUG-12) or a raw id. Keys are globally unique,
  // so the project check after lookup is what enforces isolation.
  private async findInProject<T extends { id: string; projectId: string }>(
    session: McpSession,
    ref: string,
    byKey: (key: string) => Promise<T | null>,
    byId: (id: string) => Promise<T | null>,
  ): Promise<T | null> {
    const found = (await byKey(ref).catch(() => null)) ?? (await byId(ref).catch(() => null));
    return found && found.projectId === session.projectId ? found : null;
  }

  // Moves each temp file into destDir and records it. A file whose DB insert
  // fails is removed so no orphan is left on disk.
  private async store(
    files: Express.Multer.File[],
    destDir: string,
    create: (f: Express.Multer.File) => Promise<{ id: string }>,
  ): Promise<Saved[]> {
    fs.mkdirSync(destDir, { recursive: true });
    const saved: Saved[] = [];
    for (const file of files) {
      const dest = path.join(destDir, file.filename);
      moveFile(file.path, dest);
      const record: Express.Multer.File = {
        ...file,
        originalname: safeBasename(file.originalname),
        destination: destDir,
        path: dest,
      };
      try {
        const row = await create(record);
        saved.push({ id: row.id, filename: record.originalname, size: record.size, mimeType: record.mimetype });
      } catch (e) {
        fs.rmSync(dest, { force: true });
        throw e;
      }
    }
    return saved;
  }
}

function moveFile(from: string, to: string) {
  try {
    fs.renameSync(from, to);
  } catch (e: any) {
    if (e?.code !== 'EXDEV') throw e;
    fs.copyFileSync(from, to);
    fs.rmSync(from, { force: true });
  }
}

function cleanupTemp(files: Express.Multer.File[] | undefined) {
  for (const f of files ?? []) {
    if (f?.path) fs.rmSync(f.path, { force: true });
  }
}
