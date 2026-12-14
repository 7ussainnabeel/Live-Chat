import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as argon2 from 'argon2';
import * as QRCode from 'qrcode';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { AuditService } from '../common/audit.service';
import { AuthService } from '../auth/auth.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { DeviceType, NotificationType, SOCKET_EVENTS } from '@livechat/shared';

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly auditService: AuditService,
    private readonly authService: AuthService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async createPairingSession(userId: string) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.cryptoService.sha256(rawToken);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    const pairing = await this.prisma.pairingToken.create({
      data: {
        userId,
        tokenHash,
        status: 'PENDING',
        expiresAt,
      },
    });

    // Never store permanent access tokens in QR codes — only ephemeral single-use pairing token
    const qrPayload = JSON.stringify({
      type: 'LIVECHAT_DEVICE_PAIRING',
      token: rawToken,
      expiresAt: expiresAt.toISOString(),
    });
    const qrDataUrl = await QRCode.toDataURL(qrPayload);

    return {
      pairingId: pairing.id,
      token: rawToken,
      qrDataUrl,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async inspectPairingToken(rawToken: string) {
    const tokenHash = this.cryptoService.sha256(rawToken);
    const pairing = await this.prisma.pairingToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            organization: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!pairing || pairing.status !== 'PENDING' || pairing.expiresAt < new Date()) {
      throw new BadRequestException('Pairing token is invalid or expired');
    }

    return {
      pairingId: pairing.id,
      user: pairing.user,
      expiresAt: pairing.expiresAt,
    };
  }

  async confirmPairing(params: {
    rawToken: string;
    password: string;
    deviceName: string;
    deviceType: DeviceType;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const tokenHash = this.cryptoService.sha256(params.rawToken);
    const pairing = await this.prisma.pairingToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { role: true } } },
    });

    if (!pairing || pairing.status !== 'PENDING' || pairing.expiresAt < new Date()) {
      throw new BadRequestException('Pairing token is invalid, already used, or expired');
    }

    const validPassword = await argon2.verify(pairing.user.passwordHash, params.password);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid account password');
    }

    // Mark single-use token as CONFIRMED
    await this.prisma.pairingToken.update({
      where: { id: pairing.id },
      data: {
        status: 'CONFIRMED',
        deviceName: params.deviceName,
        deviceType: params.deviceType,
        confirmedAt: new Date(),
      },
    });

    const sessionResult = await this.authService.issueSessionTokens({
      user: pairing.user,
      deviceName: params.deviceName,
      deviceType: params.deviceType,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    await this.prisma.notification.create({
      data: {
        organizationId: pairing.user.organizationId,
        userId: pairing.user.id,
        type: NotificationType.NEW_DEVICE,
        title: 'New Device Paired',
        body: `${params.deviceName} (${params.deviceType}) was paired to your account.`,
        priority: 'HIGH',
      },
    });

    await this.auditService.log({
      organizationId: pairing.user.organizationId,
      userId: pairing.user.id,
      action: 'DEVICE_PAIRED',
      resourceType: 'Device',
      resourceId: sessionResult.deviceId,
      ipAddress: params.ipAddress,
      metadata: { deviceName: params.deviceName, deviceType: params.deviceType },
    });

    this.realtime.emitToUser(pairing.user.id, SOCKET_EVENTS.DEVICE_PAIRED, {
      deviceId: sessionResult.deviceId,
      deviceName: params.deviceName,
      deviceType: params.deviceType,
    });

    return sessionResult;
  }

  async listDevices(userId: string) {
    return this.prisma.device.findMany({
      where: { userId },
      include: {
        sessions: {
          where: { revokedAt: null },
          select: { id: true, ipAddress: true, userAgent: true, expiresAt: true, createdAt: true },
        },
      },
      orderBy: { lastActiveAt: 'desc' },
    });
  }

  async renameDevice(userId: string, deviceId: string, name: string) {
    const device = await this.prisma.device.findFirst({ where: { id: deviceId, userId } });
    if (!device) throw new NotFoundException('Device not found');
    return this.prisma.device.update({ where: { id: deviceId }, data: { name } });
  }

  async revokeDevice(organizationId: string, userId: string, deviceId: string) {
    const device = await this.prisma.device.findFirst({ where: { id: deviceId, userId } });
    if (!device) throw new NotFoundException('Device not found');

    await this.prisma.$transaction([
      this.prisma.device.update({ where: { id: deviceId }, data: { isRevoked: true } }),
      this.prisma.deviceSession.updateMany({
        where: { deviceId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditService.log({
      organizationId,
      userId,
      action: 'DEVICE_REVOKED',
      resourceType: 'Device',
      resourceId: deviceId,
    });

    this.realtime.emitToUser(userId, SOCKET_EVENTS.DEVICE_REVOKED, { deviceId });
    return { ok: true };
  }

  async registerPushToken(userId: string, deviceId: string, pushToken: string) {
    await this.prisma.device.updateMany({
      where: { id: deviceId, userId },
      data: { pushToken },
    });
    return { ok: true };
  }
}
