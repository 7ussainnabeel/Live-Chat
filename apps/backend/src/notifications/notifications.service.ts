import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SOCKET_EVENTS } from '@livechat/shared';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async list(organizationId: string, userId: string) {
    return this.prisma.notification.findMany({
      where: {
        organizationId,
        OR: [{ userId }, { userId: null }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markRead(organizationId: string, userId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id, organizationId, OR: [{ userId }, { userId: null }] },
      data: { isRead: true },
    });
    return { ok: true };
  }

  async markAllRead(organizationId: string, userId: string) {
    await this.prisma.notification.updateMany({
      where: { organizationId, isRead: false, OR: [{ userId }, { userId: null }] },
      data: { isRead: true },
    });
    return { ok: true };
  }

  async createAndEmit(params: {
    organizationId: string;
    userId?: string | null;
    type: string;
    title: string;
    body: string;
    priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
    data?: Record<string, unknown>;
  }) {
    const notification = await this.prisma.notification.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId ?? null,
        type: params.type,
        title: params.title,
        body: params.body,
        priority: params.priority || 'NORMAL',
        data: (params.data ?? {}) as object,
      },
    });
    if (params.userId) {
      this.realtime.emitToUser(params.userId, SOCKET_EVENTS.NOTIFICATION_CREATED, notification);
    } else {
      this.realtime.emitToOrg(params.organizationId, SOCKET_EVENTS.NOTIFICATION_CREATED, notification);
    }
    return notification;
  }
}
