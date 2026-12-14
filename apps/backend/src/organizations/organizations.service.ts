import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { UserRole } from '@livechat/shared';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getSettings(organizationId: string) {
    return this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
  }

  async updateSettings(
    organizationId: string,
    userId: string,
    data: Partial<{
      companyName: string;
      logoUrl: string | null;
      primaryColor: string;
      accentColor: string;
      customFont: string;
      timezone: string;
      language: string;
      dateFormat: string;
      emergencyAiShutdown: boolean;
      maintenanceMode: boolean;
      dataRetentionDays: number;
      aiMemoryRetentionDays: number;
    }>,
  ) {
    const updated = await this.prisma.organizationSettings.update({
      where: { organizationId },
      data,
    });
    await this.auditService.log({
      organizationId,
      userId,
      action: 'ORG_SETTINGS_UPDATED',
      resourceType: 'OrganizationSettings',
      resourceId: updated.id,
      metadata: data,
    });
    return updated;
  }

  async listUsers(organizationId: string) {
    const users = await this.prisma.user.findMany({
      where: { organizationId, deletedAt: null },
      include: {
        role: true,
        agentProfile: true,
        teamMemberships: { include: { team: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return users.map(({ passwordHash: _p, twoFactorSecret: _t, ...u }) => u);
  }

  async createUser(
    organizationId: string,
    actorId: string,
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
    const existing = await this.prisma.user.findUnique({
      where: { organizationId_email: { organizationId, email: body.email.toLowerCase() } },
    });
    if (existing) {
      throw new BadRequestException('User with this email already exists in organization');
    }

    const role = await this.prisma.role.findUnique({
      where: { organizationId_name: { organizationId, name: body.roleName } },
    });
    if (!role) {
      throw new NotFoundException(`Role ${body.roleName} not found`);
    }

    const passwordHash = await argon2.hash(body.password);
    const created = await this.prisma.user.create({
      data: {
        organizationId,
        email: body.email.toLowerCase(),
        passwordHash,
        firstName: body.firstName,
        lastName: body.lastName,
        roleId: role.id,
        agentProfile: {
          create: {
            organizationId,
            presence: 'OFFLINE',
            languages: body.languages || ['en'],
          },
        },
      },
      include: { role: true, agentProfile: true },
    });

    await this.auditService.log({
      organizationId,
      userId: actorId,
      action: 'USER_CREATED',
      resourceType: 'User',
      resourceId: created.id,
      metadata: { email: created.email, role: body.roleName },
    });

    const { passwordHash: _p, twoFactorSecret: _t, ...safe } = created;
    return safe;
  }

  async listDepartments(organizationId: string) {
    return this.prisma.department.findMany({
      where: { organizationId },
      include: { teams: true },
    });
  }

  async createDepartment(organizationId: string, name: string, description?: string) {
    return this.prisma.department.create({
      data: { organizationId, name, description },
    });
  }

  async listTeams(organizationId: string) {
    return this.prisma.team.findMany({
      where: { organizationId },
      include: {
        department: true,
        members: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
      },
    });
  }

  async createTeam(
    organizationId: string,
    body: { name: string; description?: string; departmentId?: string; autoAssign?: boolean },
  ) {
    return this.prisma.team.create({
      data: {
        organizationId,
        name: body.name,
        description: body.description,
        departmentId: body.departmentId,
        autoAssign: body.autoAssign ?? true,
      },
    });
  }

  async addTeamMember(teamId: string, userId: string, isLead = false) {
    return this.prisma.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      create: { teamId, userId, isLead },
      update: { isLead },
    });
  }

  async updateAgentPresence(userId: string, presence: string) {
    return this.prisma.agentProfile.update({
      where: { userId },
      data: { presence, lastSeenAt: new Date() },
    });
  }

  async listBusinessHours(organizationId: string) {
    return this.prisma.businessHours.findMany({ where: { organizationId } });
  }

  async upsertBusinessHours(
    organizationId: string,
    body: { id?: string; name: string; timezone: string; schedule: Record<string, unknown>; isDefault?: boolean },
  ) {
    if (body.id) {
      return this.prisma.businessHours.update({
        where: { id: body.id },
        data: {
          name: body.name,
          timezone: body.timezone,
          schedule: body.schedule as object,
          isDefault: body.isDefault ?? false,
        },
      });
    }
    return this.prisma.businessHours.create({
      data: {
        organizationId,
        name: body.name,
        timezone: body.timezone,
        schedule: body.schedule as object,
        isDefault: body.isDefault ?? false,
      },
    });
  }

  async listAuditLogs(organizationId: string, limit = 100) {
    return this.prisma.auditLog.findMany({
      where: { organizationId },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
