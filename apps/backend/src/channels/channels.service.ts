import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { MessagingService } from '../messaging/messaging.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { WahaConnector } from './connectors/waha.connector';
import { WhatsAppCloudConnector } from './connectors/whatsapp-cloud.connector';
import { MetaSocialConnector } from './connectors/meta-social.connector';
import { TikTokConnector } from './connectors/tiktok.connector';
import { ChannelType, DeliveryStatus, SOCKET_EVENTS } from '@livechat/shared';
import { OutboundSendResult } from './connector.interface';
import * as crypto from 'crypto';

@Injectable()
export class ChannelsService implements OnModuleInit {
  private readonly logger = new Logger(ChannelsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly messagingService: MessagingService,
    private readonly realtime: RealtimeGateway,
    private readonly waha: WahaConnector,
    private readonly whatsappCloud: WhatsAppCloudConnector,
    private readonly metaSocial: MetaSocialConnector,
    private readonly tiktok: TikTokConnector,
  ) {}

  onModuleInit() {
    this.messagingService.registerOutboundDispatchHandler((msgId) => this.dispatchOutboundMessage(msgId));
  }

  async listConnections(organizationId: string) {
    const connections = await this.prisma.channelConnection.findMany({
      where: { organizationId },
      include: { channel: true, websiteWidgets: true },
      orderBy: { createdAt: 'desc' },
    });
    // Never expose encryptedCredentials to frontend
    return connections.map(({ encryptedCredentials: _enc, ...rest }) => rest);
  }

  async createConnection(
    organizationId: string,
    body: {
      channelType: ChannelType;
      name: string;
      credentials: Record<string, string>;
      config?: Record<string, unknown>;
      aiOperatingMode?: string;
      defaultAiAgentId?: string;
    },
  ) {
    const channel = await this.prisma.channel.upsert({
      where: {
        organizationId_type_name: {
          organizationId,
          type: body.channelType,
          name: body.channelType,
        },
      },
      create: {
        organizationId,
        type: body.channelType,
        name: body.channelType,
      },
      update: {},
    });

    const encryptedCredentials = this.cryptoService.encryptJson(body.credentials || {});
    const webhookSecret = crypto.randomBytes(24).toString('hex');

    const connection = await this.prisma.channelConnection.create({
      data: {
        organizationId,
        channelId: channel.id,
        channelType: body.channelType,
        name: body.name,
        encryptedCredentials,
        config: (body.config ?? {}) as object,
        webhookSecret,
        aiOperatingMode: body.aiOperatingMode || 'HYBRID',
        defaultAiAgentId: body.defaultAiAgentId || null,
        status: body.channelType === ChannelType.WEB_WIDGET ? 'CONNECTED' : 'DISCONNECTED',
      },
    });

    const { encryptedCredentials: _enc, ...safe } = connection;

    if (body.channelType === ChannelType.WAHA) {
      const fallbackApiUrl = process.env.INTERNAL_API_URL || process.env.PUBLIC_API_URL || 'http://backend:3001';
      this.startWahaSession(organizationId, connection.id, fallbackApiUrl).catch((err) => {
        this.logger.warn(`Auto-configuring WAHA webhook failed (will retry on session start): ${(err as Error).message}`);
      });
    }

    return safe;
  }

  async testConnection(organizationId: string, connectionId: string) {
    const conn = await this.prisma.channelConnection.findFirst({
      where: { id: connectionId, organizationId },
    });
    if (!conn) throw new NotFoundException('Channel connection not found');

    const credentials = this.cryptoService.decryptJson<Record<string, string>>(conn.encryptedCredentials);
    let result = { ok: true, status: 'CONNECTED', details: {} as Record<string, unknown> };

    switch (conn.channelType) {
      case ChannelType.WAHA:
        result = { details: {}, ...(await this.waha.testConnection(conn, credentials)) };
        break;
      case ChannelType.WHATSAPP_CLOUD:
        result = { details: {}, ...(await this.whatsappCloud.testConnection(conn, credentials)) };
        break;
      case ChannelType.INSTAGRAM:
      case ChannelType.FACEBOOK:
        result = { details: {}, ...(await this.metaSocial.testConnection(conn, credentials)) };
        break;
      case ChannelType.TIKTOK:
        result = { details: {}, ...(await this.tiktok.testConnection(conn, credentials)) };
        break;
    }

    await this.prisma.channelConnection.update({
      where: { id: conn.id },
      data: {
        status: result.status,
        lastHealthCheckAt: new Date(),
        lastError: result.ok ? null : JSON.stringify(result.details),
      },
    });

    this.realtime.emitToOrg(organizationId, SOCKET_EVENTS.CHANNEL_STATUS_UPDATED, {
      connectionId: conn.id,
      status: result.status,
    });

    return result;
  }

  async deleteConnection(organizationId: string, connectionId: string) {
    const conn = await this.prisma.channelConnection.findFirst({
      where: { id: connectionId, organizationId },
    });
    if (!conn) throw new NotFoundException('Channel connection not found');

    await this.prisma.channelConnection.delete({ where: { id: conn.id } });

    this.realtime.emitToOrg(organizationId, SOCKET_EVENTS.CHANNEL_STATUS_UPDATED, {
      connectionId: conn.id,
      status: 'DELETED',
    });

    return { deleted: true, id: conn.id };
  }

  async getWahaQr(organizationId: string, connectionId: string) {
    const conn = await this.prisma.channelConnection.findFirst({
      where: { id: connectionId, organizationId, channelType: ChannelType.WAHA },
    });
    if (!conn) throw new NotFoundException('WAHA connection not found');
    const creds = this.cryptoService.decryptJson<Record<string, string>>(conn.encryptedCredentials);
    return this.waha.getSessionQr(conn, creds);
  }

  async startWahaSession(organizationId: string, connectionId: string, publicApiUrl: string) {
    const conn = await this.prisma.channelConnection.findFirst({
      where: { id: connectionId, organizationId, channelType: ChannelType.WAHA },
    });
    if (!conn) throw new NotFoundException('WAHA connection not found');
    const creds = this.cryptoService.decryptJson<Record<string, string>>(conn.encryptedCredentials);
    const config = (conn.config || {}) as Record<string, string>;
    const serverUrl = creds.serverUrl || config.serverUrl || '';
    const isDockerWaha = /^https?:\/\/waha(?::\d+)?/i.test(serverUrl);
    const isLocalhostPublic = /^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?/i.test(publicApiUrl);
    const baseUrl =
      process.env.INTERNAL_API_URL || (isDockerWaha && isLocalhostPublic ? 'http://backend:3001' : publicApiUrl);
    const webhookUrl = `${baseUrl.replace(/\/$/, '')}/api/webhooks/waha/${conn.id}`;
    return this.waha.startOrRestartSession(conn, creds, webhookUrl);
  }

  async createWidget(
    organizationId: string,
    body: {
      channelConnectionId: string;
      name: string;
      allowedDomains?: string[];
      branding?: Record<string, unknown>;
      collectVisitorInfo?: boolean;
      requireConsent?: boolean;
    },
  ) {
    const siteKey = `lc_${crypto.randomBytes(16).toString('hex')}`;
    return this.prisma.websiteWidget.create({
      data: {
        organizationId,
        channelConnectionId: body.channelConnectionId,
        siteKey,
        name: body.name,
        allowedDomains: body.allowedDomains || [],
        branding: (body.branding ?? {
          primaryColor: '#2563EB',
          welcomeMessage: 'Hi! How can we help you today?',
          offlineMessage: 'We are currently offline. Leave a message and we will reply soon.',
        }) as object,
        collectVisitorInfo: body.collectVisitorInfo ?? true,
        requireConsent: body.requireConsent ?? true,
      },
    });
  }

  async listWidgets(organizationId: string) {
    return this.prisma.websiteWidget.findMany({ where: { organizationId } });
  }

  /**
   * Dispatches a queued outbound message through the appropriate channel connector.
   */
  async dispatchOutboundMessage(messageId: string) {
    const message = await this.prisma.message.findUnique({
      where: { id: messageId },
      include: {
        attachments: true,
        conversation: {
          include: {
            channelConnection: true,
            customer: { include: { identities: true } },
          },
        },
      },
    });
    if (!message) return;

    const conn = message.conversation.channelConnection;
    const identity = message.conversation.customer.identities.find(
      (i) => i.channelType === message.channelType,
    );
    const recipientExternalId =
      identity?.externalId || message.conversation.externalThreadId || '';

    // Website widget messages are delivered directly via Socket.IO
    if (message.channelType === ChannelType.WEB_WIDGET) {
      await this.prisma.message.update({
        where: { id: message.id },
        data: { deliveryStatus: DeliveryStatus.SENT },
      });
      this.realtime.emitToConversation(message.conversationId, SOCKET_EVENTS.MESSAGE_UPDATED, {
        id: message.id,
        deliveryStatus: DeliveryStatus.SENT,
      });
      return;
    }

    await this.prisma.message.update({
      where: { id: message.id },
      data: { deliveryStatus: DeliveryStatus.SENDING },
    });

    const credentials = this.cryptoService.decryptJson<Record<string, string>>(conn.encryptedCredentials);
    let res: OutboundSendResult = { success: false, error: 'Unsupported channel' };

    switch (message.channelType) {
      case ChannelType.WAHA:
        res = await this.waha.sendMessage({ connection: conn, credentials, recipientExternalId, message });
        break;
      case ChannelType.WHATSAPP_CLOUD:
        res = await this.whatsappCloud.sendMessage({ connection: conn, credentials, recipientExternalId, message });
        break;
      case ChannelType.INSTAGRAM:
      case ChannelType.FACEBOOK:
        res = await this.metaSocial.sendMessage({ connection: conn, credentials, recipientExternalId, message });
        break;
      case ChannelType.TIKTOK:
        res = await this.tiktok.sendMessage({ connection: conn, credentials, recipientExternalId, message });
        break;
    }

    const updated = await this.prisma.message.update({
      where: { id: message.id },
      data: {
        deliveryStatus: res.success ? DeliveryStatus.SENT : DeliveryStatus.FAILED,
        externalMessageId: res.externalMessageId || message.externalMessageId,
        failureReason: res.success ? null : res.error,
        retryCount: res.success ? message.retryCount : { increment: 1 },
      },
    });

    if (!res.success) {
      await this.prisma.integrationLog.create({
        data: {
          organizationId: message.organizationId,
          channelConnectionId: conn.id,
          level: 'ERROR',
          message: `Outbound delivery failed: ${res.error}`,
          details: { messageId: message.id },
        },
      });
      this.logger.warn(`Message ${message.id} failed delivery: ${res.error}`);
    }

    this.realtime.emitToOrg(message.organizationId, SOCKET_EVENTS.MESSAGE_UPDATED, updated);
    this.realtime.emitToConversation(message.conversationId, SOCKET_EVENTS.MESSAGE_UPDATED, updated);
  }
}
