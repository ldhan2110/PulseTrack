import { Module } from '@nestjs/common';
import { McpTokenController } from './mcp-token.controller';
import { McpTokenService } from './mcp-token.service';
import { McpController } from './mcp.controller';
import { McpPatGuard, McpUploadGuard } from './mcp-pat.guard';
import { McpServerService } from './mcp-server.service';
import { TasksModule } from '../tasks/tasks.module';
import { BugsModule } from '../bugs/bugs.module';
import { TestCasesModule } from '../test-cases/test-cases.module';
import { TimeLogsModule } from '../time-logs/time-logs.module';
import { TestModulesModule } from '../test-modules/test-modules.module';
import { ProjectsModule } from '../projects/projects.module';
import { TestExecutionsModule } from '../test-executions/test-executions.module';
import { AttachmentsModule } from '../attachments/attachments.module';
import { CommentsModule } from '../comments/comments.module';
import { BugAttachmentsModule } from '../bug-attachments/bug-attachments.module';
import { McpUploadController } from './mcp-upload.controller';

@Module({
  imports: [TasksModule, BugsModule, TestCasesModule, TimeLogsModule, TestModulesModule, ProjectsModule, TestExecutionsModule, AttachmentsModule, CommentsModule, BugAttachmentsModule],
  controllers: [McpTokenController, McpUploadController, McpController],
  providers: [McpTokenService, McpPatGuard, McpUploadGuard, McpServerService],
  exports: [McpTokenService],
})
export class McpModule {}
