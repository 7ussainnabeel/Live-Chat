import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service';
import { SOCKET_EVENTS } from '@livechat/shared';

interface AuthedSocket extends Socket {
  data: {
    userId?: string;
    organizationId?: string;
    deviceId?: string;
    visitorSessionId?: string;
  };
}

@WebSocketGateway({
  cors: { origin: '*', credentials: true },
  namespace: '/ws',
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: AuthedSocket) {
    try {
      const token =
        (client.handshake.auth?.token as string | undefined) ||
        client.handshake.headers.authorization?.replace('Bearer ', '');

      if (token) {
        const payload = await this.jwtService.verifyAsync(token);
        client.data.userId = payload.sub;
        client.data.organizationId = payload.orgId;
        client.data.deviceId = payload.deviceId;

        await client.join(`org:${payload.orgId}`);
        await client.join(`user:${payload.sub}`);

        await this.prisma.agentProfile.updateMany({
          where: { userId: payload.sub },
          data: { presence: 'ONLINE', lastSeenAt: new Date() },
        });

        this.server.to(`org:${payload.orgId}`).emit(SOCKET_EVENTS.PRESENCE_UPDATED, {
          userId: payload.sub,
          organizationId: payload.orgId,
          presence: 'ONLINE',
          lastSeenAt: new Date().toISOString(),
        });
        return;
      }

      // Widget visitor connection
      const siteKey = client.handshake.auth?.siteKey as string | undefined;
      const conversationId = client.handshake.auth?.conversationId as string | undefined;
      if (siteKey && conversationId) {
        client.data.visitorSessionId = conversationId;
        await client.join(`conversation:${conversationId}`);
        return;
      }

      client.disconnect(true);
    } catch {
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: AuthedSocket) {
    if (client.data.userId && client.data.organizationId) {
      this.logger.debug(`User ${client.data.userId} disconnected`);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.JOIN_CONVERSATION)
  async handleJoinConversation(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!data?.conversationId) return;
    await client.join(`conversation:${data.conversationId}`);
    return { ok: true };
  }

  @SubscribeMessage(SOCKET_EVENTS.LEAVE_CONVERSATION)
  async handleLeaveConversation(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!data?.conversationId) return;
    await client.leave(`conversation:${data.conversationId}`);
    return { ok: true };
  }

  @SubscribeMessage(SOCKET_EVENTS.CLIENT_TYPING_START)
  handleTypingStart(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!data?.conversationId) return;
    client.to(`conversation:${data.conversationId}`).emit(SOCKET_EVENTS.TYPING_START, {
      conversationId: data.conversationId,
      userId: client.data.userId,
    });
  }

  @SubscribeMessage(SOCKET_EVENTS.CLIENT_TYPING_STOP)
  handleTypingStop(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!data?.conversationId) return;
    client.to(`conversation:${data.conversationId}`).emit(SOCKET_EVENTS.TYPING_STOP, {
      conversationId: data.conversationId,
      userId: client.data.userId,
    });
  }

  @SubscribeMessage(SOCKET_EVENTS.CLIENT_PRESENCE_SET)
  async handlePresenceSet(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { presence: string },
  ) {
    if (!client.data.userId || !client.data.organizationId) return;
    await this.prisma.agentProfile.updateMany({
      where: { userId: client.data.userId },
      data: { presence: data.presence, lastSeenAt: new Date() },
    });
    this.emitToOrg(client.data.organizationId, SOCKET_EVENTS.PRESENCE_UPDATED, {
      userId: client.data.userId,
      organizationId: client.data.organizationId,
      presence: data.presence,
      lastSeenAt: new Date().toISOString(),
    });
  }

  @SubscribeMessage(SOCKET_EVENTS.CLIENT_READ_CONVERSATION)
  async handleReadConversation(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!client.data.organizationId || !data?.conversationId) return;
    const updated = await this.prisma.conversation.updateMany({
      where: { id: data.conversationId, organizationId: client.data.organizationId },
      data: { unreadCount: 0 },
    });
    if (updated.count > 0) {
      this.emitToOrg(client.data.organizationId, SOCKET_EVENTS.CONVERSATION_UPDATED, {
        id: data.conversationId,
        unreadCount: 0,
      });
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.CLIENT_SYNC_REQUEST)
  async handleSyncRequest(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() data: { sinceSequence?: number },
  ) {
    if (!client.data.organizationId) return;
    const conversations = await this.prisma.conversation.findMany({
      where: {
        organizationId: client.data.organizationId,
        sequence: { gt: data?.sinceSequence ?? 0 },
        deletedAt: null,
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
    });
    client.emit(SOCKET_EVENTS.SYNC_STATE, { conversations });
  }

  emitToOrg(organizationId: string, event: string, payload: unknown) {
    this.server?.to(`org:${organizationId}`).emit(event, payload);
  }

  emitToConversation(conversationId: string, event: string, payload: unknown) {
    this.server?.to(`conversation:${conversationId}`).emit(event, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }
}
