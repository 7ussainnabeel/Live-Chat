import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { OrganizationsService } from './organizations.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '@livechat/shared';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('org')
export class OrganizationsController {
  constructor(private readonly orgService: OrganizationsService) {}

  @Get('settings')
  getSettings(@CurrentUser() user: AuthUser) {
    return this.orgService.getSettings(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Patch('settings')
  updateSettings(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.orgService.updateSettings(user.organizationId, user.userId, body);
  }

  @Get('users')
  listUsers(@CurrentUser() user: AuthUser) {
    return this.orgService.listUsers(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('users')
  createUser(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      email: string;
      password: string;
      firstName: string;
      lastName: string;
      roleName: UserRole;
      departmentId?: string;
      languages?: string[];
    },
  ) {
    return this.orgService.createUser(user.organizationId, user.userId, body);
  }

  @Get('departments')
  listDepartments(@CurrentUser() user: AuthUser) {
    return this.orgService.listDepartments(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('departments')
  createDepartment(
    @CurrentUser() user: AuthUser,
    @Body() body: { name: string; description?: string },
  ) {
    return this.orgService.createDepartment(user.organizationId, body.name, body.description);
  }

  @Get('teams')
  listTeams(@CurrentUser() user: AuthUser) {
    return this.orgService.listTeams(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('teams')
  createTeam(
    @CurrentUser() user: AuthUser,
    @Body() body: { name: string; description?: string; departmentId?: string; autoAssign?: boolean },
  ) {
    return this.orgService.createTeam(user.organizationId, body);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('teams/:teamId/members')
  addTeamMember(
    @Param('teamId') teamId: string,
    @Body() body: { userId: string; isLead?: boolean },
  ) {
    return this.orgService.addTeamMember(teamId, body.userId, body.isLead);
  }

  @Patch('presence')
  updatePresence(@CurrentUser() user: AuthUser, @Body() body: { presence: string }) {
    return this.orgService.updateAgentPresence(user.userId, body.presence);
  }

  @Get('business-hours')
  listBusinessHours(@CurrentUser() user: AuthUser) {
    return this.orgService.listBusinessHours(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('business-hours')
  upsertBusinessHours(
    @CurrentUser() user: AuthUser,
    @Body() body: { id?: string; name: string; timezone: string; schedule: Record<string, unknown>; isDefault?: boolean },
  ) {
    return this.orgService.upsertBusinessHours(user.organizationId, body);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SUPERVISOR)
  @Get('audit-logs')
  listAuditLogs(@CurrentUser() user: AuthUser, @Query('limit') limit?: string) {
    return this.orgService.listAuditLogs(user.organizationId, limit ? Number(limit) : 100);
  }
}
