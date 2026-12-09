import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ProjectRolesGuard } from '../auth/project-roles.guard';
import { RequirePermission } from '../auth/require-permission.decorator';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { SetDefaultWatchersDto } from './dto/set-default-watchers.dto';
import { SetTaskTypesDto } from './dto/set-task-types.dto';
import { SetTaskCategoriesDto } from './dto/set-task-categories.dto';
import { SetLabelsDto } from './dto/set-labels.dto';

@Controller('projects')
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  constructor(private projectsService: ProjectsService) {}

  @Post()
  create(@Req() req: any, @Body() dto: CreateProjectDto) {
    return this.projectsService.create(req.user.id, dto);
  }

  @Get()
  findAll(@Req() req: any) {
    return this.projectsService.findAllForUser(req.user.id);
  }

  @Get('by-prefix/:prefix')
  findByPrefix(@Param('prefix') prefix: string) {
    return this.projectsService.findByPrefix(prefix);
  }

  @Get(':projectId')
  @UseGuards(ProjectRolesGuard)
  findOne(@Param('projectId') projectId: string) {
    return this.projectsService.findOne(projectId);
  }

  @Patch(':projectId')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  update(@Param('projectId') projectId: string, @Body() dto: UpdateProjectDto) {
    return this.projectsService.update(projectId, dto);
  }

  @Post(':projectId/archive')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  archive(@Param('projectId') projectId: string) {
    return this.projectsService.archive(projectId);
  }

  @Post(':projectId/unarchive')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  unarchive(@Param('projectId') projectId: string) {
    return this.projectsService.unarchive(projectId);
  }

  // Owner-only: no ProjectRolesGuard — ownership is enforced in the service,
  // so a non-owner (even with projectSettings:update) is rejected.
  @Delete(':projectId')
  remove(@Req() req: any, @Param('projectId') projectId: string) {
    return this.projectsService.remove(projectId, req.user.id);
  }

  @Patch(':projectId/settings')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  updateSettings(
    @Param('projectId') projectId: string,
    @Body() dto: UpdateSettingsDto,
  ) {
    return this.projectsService.updateSettings(projectId, dto);
  }

  @Get(':projectId/default-watchers')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'view')
  getDefaultWatchers(@Param('projectId') projectId: string) {
    return this.projectsService.getDefaultWatchers(projectId);
  }

  @Put(':projectId/default-watchers')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  setDefaultWatchers(
    @Param('projectId') projectId: string,
    @Body() dto: SetDefaultWatchersDto,
  ) {
    return this.projectsService.setDefaultWatchers(projectId, dto.userIds);
  }

  @Get(':projectId/task-types')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'view')
  getTaskTypes(@Param('projectId') projectId: string) {
    return this.projectsService.getTaskTypes(projectId);
  }

  @Put(':projectId/task-types')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  setTaskTypes(
    @Param('projectId') projectId: string,
    @Body() dto: SetTaskTypesDto,
  ) {
    return this.projectsService.setTaskTypes(projectId, dto.types);
  }

  @Get(':projectId/task-categories')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'view')
  getTaskCategories(@Param('projectId') projectId: string) {
    return this.projectsService.getTaskCategories(projectId);
  }

  @Put(':projectId/task-categories')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  setTaskCategories(
    @Param('projectId') projectId: string,
    @Body() dto: SetTaskCategoriesDto,
  ) {
    return this.projectsService.setTaskCategories(projectId, dto.categories);
  }

  @Get(':projectId/labels')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'view')
  getLabels(@Param('projectId') projectId: string) {
    return this.projectsService.getLabels(projectId);
  }

  @Put(':projectId/labels')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  setLabels(
    @Req() req: any,
    @Param('projectId') projectId: string,
    @Body() dto: SetLabelsDto,
  ) {
    return this.projectsService.setLabels(projectId, dto.labels, req.user.id);
  }

  @Delete(':projectId/labels/:labelId')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  deleteLabel(
    @Param('projectId') projectId: string,
    @Param('labelId') labelId: string,
  ) {
    return this.projectsService.deleteLabel(projectId, labelId);
  }

  @Post(':projectId/avatar')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const dir = join(process.cwd(), 'uploads', 'avatars');
          mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname);
          cb(null, `${randomUUID()}${ext}`);
        },
      }),
      limits: { fileSize: 2 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (!file.mimetype.match(/^image\/(jpeg|png|gif|webp|svg\+xml)$/)) {
          cb(new BadRequestException('Only image files are allowed'), false);
        } else {
          cb(null, true);
        }
      },
    }),
  )
  async uploadAvatar(
    @Param('projectId') projectId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const avatarUrl = `/api/uploads/avatars/${file.filename}`;
    return this.projectsService.updateAvatar(projectId, avatarUrl);
  }

  @Delete(':projectId/avatar')
  @UseGuards(ProjectRolesGuard)
  @RequirePermission('projectSettings', 'update')
  removeAvatar(@Param('projectId') projectId: string) {
    return this.projectsService.updateAvatar(projectId, null);
  }
}
