import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LABEL_NAME_MAX } from '../labels/label-assign.util';
import { WorkflowService } from '../workflow/workflow.service';
import { SYSTEM_ROLE_PERMISSIONS, DEFAULT_MEMBER_PERMISSIONS } from '../auth/permissions';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';

const DEFAULT_TASK_TYPES = [
  'Development',
  'Change',
  'Defect',
  'Support',
];

const DEFAULT_TASK_CATEGORIES = [
  'Analysis & Consulting',
  'Design',
  'Development',
  'UI/UX Design',
  'Testing & QC',
  'Bug Fix',
  'Project Management',
  'Meeting & Communication',
  'Support & Maintenance',
  'Documentation',
  'Internal',
];

@Injectable()
export class ProjectsService {
  constructor(
    private prisma: PrismaService,
    private workflowService: WorkflowService,
  ) {}

  async create(userId: string, dto: CreateProjectDto) {
    const prefix = dto.prefix?.trim() || 'US';
    const existing = await this.prisma.project.findUnique({ where: { prefix } });
    if (existing) {
      throw new ConflictException(`Project prefix "${prefix}" already exists`);
    }

    const project = await this.prisma.$transaction(async (tx) => {
      const p = await tx.project.create({
        data: {
          name: dto.name?.trim() || 'Untitled Project',
          description: dto.description,
          prefix,
          ownerId: userId,
          // Hide Story points, Sprint, and Task type by default on new projects.
          fieldConfig: { storyPoints: false, sprint: false, taskCategory: false },
        },
      });

      const pmRole = await tx.customRole.create({
        data: {
          projectId: p.id,
          name: 'PM',
          permissions: SYSTEM_ROLE_PERMISSIONS as any,
          isSystem: true,
          isDefault: false,
        },
      });

      await tx.customRole.create({
        data: {
          projectId: p.id,
          name: 'Member',
          permissions: DEFAULT_MEMBER_PERMISSIONS as any,
          isSystem: false,
          isDefault: true,
        },
      });

      await tx.projectMember.create({
        data: {
          projectId: p.id,
          userId,
          roleId: pmRole.id,
        },
      });

      await tx.projectTaskType.createMany({
        data: DEFAULT_TASK_TYPES.map((name, position) => ({
          projectId: p.id,
          name,
          position,
        })),
      });

      await tx.projectTaskCategory.createMany({
        data: DEFAULT_TASK_CATEGORIES.map((name, position) => ({
          projectId: p.id,
          name,
          position,
          createdBy: userId,
        })),
      });

      return p;
    });

    await this.workflowService.seedDefaultWorkflow(project.id);
    await this.workflowService.seedDefaultBugWorkflow(project.id);

    return project;
  }

  async findAllForUser(userId: string) {
    const memberships = await this.prisma.projectMember.findMany({
      where: { userId },
      include: {
        customRole: true,
        project: {
          include: {
            _count: {
              select: { tasks: true },
            },
            workflowStatuses: {
              select: { id: true, isClosed: true, key: true },
            },
            tasks: {
              select: { workflowStatusId: true },
              where: { workflowStatusId: { not: null } },
            },
            members: {
              include: {
                user: { select: { id: true, name: true, username: true, imageUrl: true } },
              },
            },
          },
        },
      },
    });

    return memberships
      .filter((m) => !m.project.archived && !m.project.deletedAt)
      .map((m) => {
        const closedIds = new Set(
          m.project.workflowStatuses.filter((s) => s.isClosed).map((s) => s.id),
        );

        const activeCount = m.project.tasks.filter(
          (t) => t.workflowStatusId && !closedIds.has(t.workflowStatusId),
        ).length;

        return {
          id: m.project.id,
          name: m.project.name,
          description: m.project.description,
          prefix: m.project.prefix,
          avatarUrl: m.project.avatarUrl,
          archived: m.project.archived,
          createdAt: m.project.createdAt,
          userRole: m.customRole.name,
          taskSummary: {
            total: m.project._count.tasks,
            active: activeCount,
          },
          members: m.project.members.map((pm) => ({ user: pm.user })),
        };
      });
  }

  async findOne(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, email: true, username: true, name: true, imageUrl: true },
            },
          },
        },
      },
    });

    if (!project || project.deletedAt) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    return project;
  }

  async update(projectId: string, dto: UpdateProjectDto) {
    return this.prisma.project.update({
      where: { id: projectId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.prefix !== undefined && { prefix: dto.prefix }),
        ...(dto.fieldConfig !== undefined && { fieldConfig: dto.fieldConfig }),
      },
    });
  }

  async archive(projectId: string) {
    return this.prisma.project.update({
      where: { id: projectId },
      data: { archived: true },
    });
  }

  async unarchive(projectId: string) {
    return this.prisma.project.update({
      where: { id: projectId },
      data: { archived: false },
    });
  }

  // Owner-only soft delete. Deliberately NOT permission-gated (ProjectRolesGuard):
  // a non-owner member — even one with projectSettings:update — must be rejected.
  async remove(projectId: string, userId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { ownerId: true, deletedAt: true },
    });

    if (!project || project.deletedAt) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }
    if (project.ownerId !== userId) {
      throw new ForbiddenException('Only the project owner can delete this project');
    }

    return this.prisma.project.update({
      where: { id: projectId },
      data: { deletedAt: new Date() },
    });
  }

  async findByPrefix(prefix: string) {
    const project = await this.prisma.project.findUnique({
      where: { prefix },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, email: true, username: true, name: true, imageUrl: true },
            },
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundException(`Project with prefix ${prefix} not found`);
    }

    return project;
  }

  async updateSettings(projectId: string, dto: UpdateSettingsDto) {
    return this.prisma.project.update({
      where: { id: projectId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.prefix !== undefined && { prefix: dto.prefix }),
        ...(dto.emailNotificationsEnabled !== undefined && {
          emailNotificationsEnabled: dto.emailNotificationsEnabled,
        }),
      },
    });
  }

  async updateAvatar(projectId: string, avatarUrl: string | null) {
    return this.prisma.project.update({
      where: { id: projectId },
      data: { avatarUrl },
    });
  }

  async getDefaultWatchers(projectId: string) {
    return this.prisma.projectDefaultWatcher.findMany({
      where: { projectId },
      include: {
        user: { select: { id: true, username: true, email: true, name: true, imageUrl: true } },
      },
    });
  }

  async setDefaultWatchers(projectId: string, userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (ids.length) {
      const members = await this.prisma.projectMember.findMany({
        where: { projectId, userId: { in: ids } },
        select: { userId: true },
      });
      const memberIds = new Set(members.map((m) => m.userId));
      const invalid = ids.filter((id) => !memberIds.has(id));
      if (invalid.length) {
        throw new BadRequestException(`Not project members: ${invalid.join(', ')}`);
      }
    }
    await this.prisma.$transaction([
      this.prisma.projectDefaultWatcher.deleteMany({ where: { projectId } }),
      ...(ids.length
        ? [this.prisma.projectDefaultWatcher.createMany({ data: ids.map((userId) => ({ projectId, userId })) })]
        : []),
    ]);
    return this.getDefaultWatchers(projectId);
  }

  async getTaskTypes(projectId: string) {
    return this.prisma.projectTaskType.findMany({
      where: { projectId },
      orderBy: { position: 'asc' },
    });
  }

  async setTaskTypes(
    projectId: string,
    types: { id?: string; name: string; isActive: boolean }[],
  ) {
    const cleaned = types.map((t) => ({ ...t, name: t.name?.trim() }));

    if (cleaned.some((t) => !t.name)) {
      throw new BadRequestException('Ticket type name cannot be empty');
    }
    const activeNames = cleaned.filter((t) => t.isActive).map((t) => t.name);
    if (new Set(activeNames).size !== activeNames.length) {
      throw new BadRequestException('Duplicate active ticket type name');
    }
    if (activeNames.length === 0) {
      throw new BadRequestException('At least one active ticket type is required');
    }

    const existing = await this.prisma.projectTaskType.findMany({
      where: { projectId },
      select: { id: true },
    });
    const keptIds = new Set(cleaned.filter((t) => t.id).map((t) => t.id!));
    const droppedIds = existing.filter((e) => !keptIds.has(e.id)).map((e) => e.id);

    await this.prisma.$transaction([
      // omitted existing types are deactivated, never deleted (existing tasks keep the FK)
      ...(droppedIds.length
        ? [
            this.prisma.projectTaskType.updateMany({
              where: { id: { in: droppedIds } },
              data: { isActive: false },
            }),
          ]
        : []),
      ...cleaned.map((t, position) =>
        t.id
          ? this.prisma.projectTaskType.update({
              where: { id: t.id },
              data: { name: t.name, isActive: t.isActive, position },
            })
          : this.prisma.projectTaskType.create({
              data: { projectId, name: t.name, isActive: t.isActive, position },
            }),
      ),
    ]);
    return this.getTaskTypes(projectId);
  }

  async getTaskCategories(projectId: string) {
    const rows = await this.prisma.projectTaskCategory.findMany({
      where: { projectId },
      orderBy: { position: 'asc' },
    });
    if (rows.length === 0) {
      // lazy-seed the 11 defaults for projects created before this feature.
      // skipDuplicates makes it race-safe: two concurrent first-reads (modal +
      // detail page) would otherwise collide on @@unique([projectId,name]).
      await this.prisma.projectTaskCategory.createMany({
        data: DEFAULT_TASK_CATEGORIES.map((name, position) => ({
          projectId,
          name,
          position,
        })),
        skipDuplicates: true,
      });
      return this.prisma.projectTaskCategory.findMany({
        where: { projectId },
        orderBy: { position: 'asc' },
      });
    }
    return rows;
  }

  async setTaskCategories(
    projectId: string,
    categories: { id?: string; name: string; isActive: boolean }[],
  ) {
    const cleaned = categories.map((c) => ({ ...c, name: c.name?.trim() }));

    if (cleaned.some((c) => !c.name)) {
      throw new BadRequestException('Task type name cannot be empty');
    }
    const activeNames = cleaned.filter((c) => c.isActive).map((c) => c.name);
    if (new Set(activeNames).size !== activeNames.length) {
      throw new BadRequestException('Duplicate active task type name');
    }
    if (activeNames.length === 0) {
      throw new BadRequestException('At least one active task type is required');
    }

    const existing = await this.prisma.projectTaskCategory.findMany({
      where: { projectId },
      select: { id: true },
    });
    const keptIds = new Set(cleaned.filter((c) => c.id).map((c) => c.id!));
    const droppedIds = existing.filter((e) => !keptIds.has(e.id)).map((e) => e.id);

    await this.prisma.$transaction([
      // omitted categories are deactivated, never deleted (existing tasks keep the FK)
      ...(droppedIds.length
        ? [
            this.prisma.projectTaskCategory.updateMany({
              where: { id: { in: droppedIds } },
              data: { isActive: false },
            }),
          ]
        : []),
      ...cleaned.map((c, position) =>
        c.id
          ? this.prisma.projectTaskCategory.update({
              where: { id: c.id },
              data: { name: c.name, isActive: c.isActive, position },
            })
          : this.prisma.projectTaskCategory.create({
              data: { projectId, name: c.name, isActive: c.isActive, position },
            }),
      ),
    ]);
    return this.getTaskCategories(projectId);
  }

  getLabels(projectId: string) {
    return this.prisma.projectLabel.findMany({
      where: { projectId },
      orderBy: { position: 'asc' },
      // usage counts: shown before a permanent delete
      include: { _count: { select: { tasks: true, bugs: true } } },
    });
  }

  /**
   * Permanently deletes an inactive label. Its task/bug links are removed by the
   * FK cascade; history entries keep the old name as plain text.
   */
  async deleteLabel(projectId: string, labelId: string) {
    const label = await this.prisma.projectLabel.findFirst({
      where: { id: labelId, projectId },
      select: { id: true, isActive: true },
    });
    if (!label) throw new NotFoundException('Label not found');
    if (label.isActive) {
      throw new BadRequestException('Remove (deactivate) the label before deleting it permanently');
    }
    await this.prisma.projectLabel.delete({ where: { id: labelId } });
    return { deleted: true };
  }

  async setLabels(
    projectId: string,
    labels: { id?: string; name: string; color: string; isActive: boolean }[],
    actorId?: string,
  ) {
    const cleaned = labels.map((l) => ({
      ...l,
      name: l.name?.trim(),
      color: l.color?.trim().toLowerCase(),
    }));

    if (cleaned.some((l) => !l.name)) {
      throw new BadRequestException('Label name cannot be empty');
    }
    if (cleaned.some((l) => l.name.length > LABEL_NAME_MAX)) {
      throw new BadRequestException(`Label name must be ${LABEL_NAME_MAX} characters or fewer`);
    }
    if (cleaned.some((l) => !/^#[0-9a-f]{6}$/.test(l.color ?? ''))) {
      throw new BadRequestException('Label color must be a hex color like #3b82f6');
    }
    const allNames = cleaned.map((l) => l.name.toLowerCase());
    if (new Set(allNames).size !== allNames.length) {
      throw new BadRequestException('Duplicate label name');
    }

    const existing = await this.prisma.projectLabel.findMany({
      where: { projectId },
      select: { id: true, name: true },
    });
    const existingIds = new Set(existing.map((e) => e.id));
    if (cleaned.some((l) => l.id && !existingIds.has(l.id))) {
      throw new BadRequestException('Label does not belong to this project');
    }

    // A new row whose name matches an omitted (e.g. previously deactivated) label
    // reuses that row instead of hitting @@unique([projectId, name]).
    const keptIds = new Set(cleaned.filter((l) => l.id).map((l) => l.id!));
    const omittedByName = new Map(
      existing.filter((e) => !keptIds.has(e.id)).map((e) => [e.name.toLowerCase(), e.id]),
    );
    const items = cleaned.map((l) => ({
      ...l,
      id: l.id ?? omittedByName.get(l.name.toLowerCase()),
    }));
    const finalIds = new Set(items.filter((l) => l.id).map((l) => l.id!));
    const droppedIds = existing.filter((e) => !finalIds.has(e.id)).map((e) => e.id);
    const updates = items.filter((l) => l.id);

    await this.prisma.$transaction(async (tx) => {
      // Omitted labels are deactivated, never deleted: tickets keep them.
      if (droppedIds.length) {
        await tx.projectLabel.updateMany({
          where: { id: { in: droppedIds } },
          data: { isActive: false, updatedBy: actorId },
        });
      }
      // Two-phase rename so swapping names between rows can't collide on the unique index.
      for (const l of updates) {
        await tx.projectLabel.update({ where: { id: l.id! }, data: { name: `__tmp__${l.id}` } });
      }
      for (const [position, l] of items.entries()) {
        if (l.id) {
          await tx.projectLabel.update({
            where: { id: l.id },
            data: { name: l.name, color: l.color, isActive: l.isActive, position, updatedBy: actorId },
          });
        } else {
          await tx.projectLabel.create({
            data: {
              projectId,
              name: l.name,
              color: l.color,
              isActive: l.isActive,
              position,
              createdBy: actorId,
            },
          });
        }
      }
    });
    return this.getLabels(projectId);
  }
}
