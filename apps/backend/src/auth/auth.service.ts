import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../common/audit.service';
import { DeviceType, UserRole } from '@livechat/shared';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly cryptoService: CryptoService,
    private readonly auditService: AuditService,
  ) {}

  async registerOrganization(params: {
    organizationName: string;
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    deviceName?: string;
    deviceType?: DeviceType;
  }) {
    const slugBase = params.organizationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const slug = `${slugBase || 'org'}-${crypto.randomBytes(3).toString('hex')}`;
    const passwordHash = await argon2.hash(params.password);

    const result = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: params.organizationName,
          slug,
          settings: {
            create: {
              companyName: params.organizationName,
            },
          },
          aiConfigurations: {
            create: {},
          },
        },
      });

      const roleNames = [
        UserRole.SUPER_ADMIN,
        UserRole.ADMIN,
        UserRole.SUPERVISOR,
        UserRole.AGENT,
        UserRole.VIEWER,
      ];
      const roles = await Promise.all(
        roleNames.map((name) =>
          tx.role.create({
            data: {
              organizationId: org.id,
              name,
              isSystem: true,
            },
          }),
        ),
      );
      const superAdminRole = roles.find((r) => r.name === UserRole.SUPER_ADMIN)!;

      const user = await tx.user.create({
        data: {
          organizationId: org.id,
          email: params.email.toLowerCase(),
          passwordHash,
          firstName: params.firstName,
          lastName: params.lastName,
          roleId: superAdminRole.id,
          agentProfile: {
            create: {
              organizationId: org.id,
              presence: 'ONLINE',
            },
          },
        },
        include: { role: true },
      });

      return { org, user };
    });

    return this.issueSessionTokens({
      user: result.user,
      deviceName: params.deviceName || 'Web Browser',
      deviceType: params.deviceType || DeviceType.WEB,
    });
  }

  async login(params: {
    email: string;
    password: string;
    organizationSlug?: string;
    deviceName?: string;
    deviceType?: DeviceType;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const whereClause = params.organizationSlug
      ? {
          email: params.email.toLowerCase(),
          organization: { slug: params.organizationSlug },
          deletedAt: null,
        }
      : {
          email: params.email.toLowerCase(),
          deletedAt: null,
        };

    const user = await this.prisma.user.findFirst({
      where: whereClause,
      include: { role: true, organization: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await argon2.verify(user.passwordHash, params.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await this.auditService.log({
      organizationId: user.organizationId,
      userId: user.id,
      action: 'USER_LOGIN',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: params.ipAddress,
    });

    return this.issueSessionTokens({
      user,
      deviceName: params.deviceName || 'Web Browser',
      deviceType: params.deviceType || DeviceType.WEB,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
  }

  async issueSessionTokens(params: {
    user: { id: string; organizationId: string; email: string; firstName: string; lastName: string; role: { name: string } };
    deviceName: string;
    deviceType: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const refreshToken = crypto.randomBytes(48).toString('hex');
    const refreshTokenHash = this.cryptoService.sha256(refreshToken);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const device = await this.prisma.device.create({
      data: {
        organizationId: params.user.organizationId,
        userId: params.user.id,
        name: params.deviceName,
        deviceType: params.deviceType,
      },
    });

    const session = await this.prisma.deviceSession.create({
      data: {
        userId: params.user.id,
        deviceId: device.id,
        refreshTokenHash,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        expiresAt,
      },
    });

    const accessToken = await this.jwtService.signAsync({
      sub: params.user.id,
      orgId: params.user.organizationId,
      email: params.user.email,
      role: params.user.role.name,
      deviceId: device.id,
      sessionId: session.id,
    });

    return {
      accessToken,
      refreshToken,
      deviceId: device.id,
      sessionId: session.id,
      user: {
        id: params.user.id,
        organizationId: params.user.organizationId,
        email: params.user.email,
        firstName: params.user.firstName,
        lastName: params.user.lastName,
        role: params.user.role.name,
      },
    };
  }

  async refreshTokens(refreshToken: string, ipAddress?: string) {
    if (!refreshToken) {
      throw new BadRequestException('Refresh token is required');
    }
    const hash = this.cryptoService.sha256(refreshToken);
    const session = await this.prisma.deviceSession.findFirst({
      where: {
        refreshTokenHash: hash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        device: true,
        user: { include: { role: true } },
      },
    });

    if (!session || session.device.isRevoked || !session.user.isActive) {
      throw new UnauthorizedException('Invalid or revoked refresh token');
    }

    // Rotate refresh token
    const nextRefreshToken = crypto.randomBytes(48).toString('hex');
    const nextHash = this.cryptoService.sha256(nextRefreshToken);
    const nextExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await this.prisma.$transaction([
      this.prisma.deviceSession.update({
        where: { id: session.id },
        data: {
          refreshTokenHash: nextHash,
          expiresAt: nextExpiresAt,
          ipAddress: ipAddress || session.ipAddress,
        },
      }),
      this.prisma.device.update({
        where: { id: session.deviceId },
        data: { lastActiveAt: new Date() },
      }),
    ]);

    const accessToken = await this.jwtService.signAsync({
      sub: session.user.id,
      orgId: session.user.organizationId,
      email: session.user.email,
      role: session.user.role.name,
      deviceId: session.deviceId,
      sessionId: session.id,
    });

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      deviceId: session.deviceId,
      sessionId: session.id,
    };
  }

  async logout(sessionId?: string) {
    if (!sessionId) return { ok: true };
    await this.prisma.deviceSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        agentProfile: true,
        organization: { include: { settings: true } },
      },
    });
    if (!user) throw new UnauthorizedException();
    const { passwordHash: _pw, twoFactorSecret: _2fa, ...safeUser } = user;
    return safeUser;
  }
}
