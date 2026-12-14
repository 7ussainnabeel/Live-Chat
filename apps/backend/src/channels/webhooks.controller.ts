import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Post,
  Query,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { CryptoService } from '../common/crypto.service';
import { MessagingService } from '../messaging/messaging.service';
import { WhatsAppCloudConnector } from './connectors/whatsapp-cloud.connector';
import { ChannelType, DeliveryStatus, MessageType } from '@livechat/shared';

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly messagingService: MessagingService,
    private readonly whatsappCloud: WhatsAppCloudConnector,
  ) {}

  /**
   * WAHA Self-Hosted WhatsApp Webhook
   */
  @Post('waha/:connectionId')
  async handleWahaWebhook(
    @Param('connectionId') connectionId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const conn = await this.prisma.channelConnection.findUnique({ where: { id: connectionId } });
    if (!conn) return { ok: false, reason: 'Unknown connection' };

    const event = String(body.event || '');
    const payload = (body.payload || {}) as Record<string, unknown>;

    if (event === 'session.status') {
      const status = String(payload.status || 'DISCONNECTED');
      const mapped =
        status === 'WORKING' ? 'CONNECTED' : status === 'SCAN_QR_CODE' ? 'QR_REQUIRED' : 'DISCONNECTED';
      await this.prisma.channelConnection.update({
        where: { id: conn.id },
        data: { status: mapped },
      });
      return { ok: true };
    }

    if (event === 'message.ack') {
      const extId = String(payload.id || '');
      const ack = Number(payload.ack || 0);
      if (extId) {
        const status =
          ack >= 3 ? DeliveryStatus.READ : ack === 2 ? DeliveryStatus.DELIVERED : DeliveryStatus.SENT;
        await this.prisma.message.updateMany({
          where: { organizationId: conn.organizationId, externalMessageId: extId },
          data: { deliveryStatus: status, readAt: status === DeliveryStatus.READ ? new Date() : undefined },
        });
      }
      return { ok: true };
    }

    if (event === 'message' && !payload.fromMe) {
      const from = String(payload.from || '');
      const phone = from.split('@')[0];
      const extId = String(payload.id || `${Date.now()}`);
      const text = String(payload.body || '');
      const hasMedia = Boolean(payload.hasMedia);

      return this.messagingService.ingestInboundMessage({
        organizationId: conn.organizationId,
        channelConnectionId: conn.id,
        channelType: ChannelType.WAHA,
        externalMessageId: extId,
        externalThreadId: from,
        customerExternalId: from,
        customerName: String((payload._data as Record<string, unknown>)?.notifyName || phone),
        customerPhone: `+${phone}`,
        content: text || (hasMedia ? '[Media attachment]' : ''),
        messageType: hasMedia ? MessageType.IMAGE : MessageType.TEXT,
        metadata: body,
      });
    }

    return { ok: true };
  }

  /**
   * Meta Webhook Verification (WhatsApp Cloud API, Instagram, Facebook Messenger)
   */
  @Get('meta/:connectionId')
  async verifyMetaWebhook(
    @Param('connectionId') connectionId: string,
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') verifyToken: string,
    @Query('hub.challenge') challenge: string,
  ) {
    const conn = await this.prisma.channelConnection.findUnique({ where: { id: connectionId } });
    if (!conn) throw new ForbiddenException('Unknown connection');
    const creds = this.cryptoService.decryptJson<Record<string, string>>(conn.encryptedCredentials);
    const expectedToken = creds.verifyToken || conn.webhookSecret;
    if (mode === 'subscribe' && verifyToken === expectedToken) {
      return challenge;
    }
    throw new ForbiddenException('Webhook verification failed');
  }

  /**
   * Meta Webhook Receiver (WhatsApp Cloud API, Instagram, Facebook Messenger)
   */
  @Post('meta/:connectionId')
  async handleMetaWebhook(
    @Param('connectionId') connectionId: string,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Req() req: RawBodyRequest<Request>,
    @Body() body: Record<string, unknown>,
  ) {
    const conn = await this.prisma.channelConnection.findUnique({ where: { id: connectionId } });
    if (!conn) return { ok: false };

    const creds = this.cryptoService.decryptJson<Record<string, string>>(conn.encryptedCredentials);
    if (creds.appSecret && req.rawBody) {
      const valid = this.whatsappCloud.verifyWebhookSignature(req.rawBody, signature, creds.appSecret);
      if (!valid) {
        throw new ForbiddenException('Invalid Meta webhook signature');
      }
    }

    const entries = (body.entry as Array<Record<string, unknown>>) || [];
    for (const entry of entries) {
      // WhatsApp Cloud API format
      const changes = (entry.changes as Array<Record<string, unknown>>) || [];
      for (const change of changes) {
        const value = (change.value || {}) as Record<string, unknown>;
        const messages = (value.messages as Array<Record<string, unknown>>) || [];
        const contacts = (value.contacts as Array<Record<string, unknown>>) || [];
        const contactName = (contacts[0]?.profile as Record<string, string>)?.name;

        for (const msg of messages) {
          const from = String(msg.from || '');
          const textBody = (msg.text as Record<string, string>)?.body || '[Media message]';
          await this.messagingService.ingestInboundMessage({
            organizationId: conn.organizationId,
            channelConnectionId: conn.id,
            channelType: ChannelType.WHATSAPP_CLOUD,
            externalMessageId: String(msg.id),
            externalThreadId: from,
            customerExternalId: from,
            customerName: contactName || from,
            customerPhone: `+${from}`,
            content: textBody,
            messageType: msg.type === 'image' ? MessageType.IMAGE : MessageType.TEXT,
            metadata: msg,
          });
        }
      }

      // Facebook Messenger & Instagram Messaging format
      const messaging = (entry.messaging as Array<Record<string, unknown>>) || [];
      for (const item of messaging) {
        const sender = (item.sender as Record<string, string>)?.id;
        const msg = item.message as Record<string, unknown> | undefined;
        if (sender && msg && !msg.is_echo) {
          await this.messagingService.ingestInboundMessage({
            organizationId: conn.organizationId,
            channelConnectionId: conn.id,
            channelType: conn.channelType as ChannelType,
            externalMessageId: String(msg.mid || `${Date.now()}`),
            externalThreadId: sender,
            customerExternalId: sender,
            customerName: `${conn.channelType} User ${sender.slice(-4)}`,
            content: String(msg.text || '[Attachment]'),
            messageType: MessageType.TEXT,
            metadata: item,
          });
        }
      }
    }

    return { ok: true };
  }

  /**
   * TikTok Official Business Messaging Webhook
   */
  @Post('tiktok/:connectionId')
  async handleTikTokWebhook(
    @Param('connectionId') connectionId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const conn = await this.prisma.channelConnection.findUnique({ where: { id: connectionId } });
    if (!conn) return { ok: false };

    const senderId = String(body.sender_open_id || body.from_user_id || '');
    const messageId = String(body.message_id || '');
    const text = String((body.content as Record<string, unknown>)?.text || body.text || '');

    if (senderId && messageId) {
      await this.messagingService.ingestInboundMessage({
        organizationId: conn.organizationId,
        channelConnectionId: conn.id,
        channelType: ChannelType.TIKTOK,
        externalMessageId: messageId,
        externalThreadId: String(body.conversation_id || senderId),
        customerExternalId: senderId,
        customerName: String(body.sender_name || `TikTok ${senderId.slice(-4)}`),
        content: text,
        messageType: MessageType.TEXT,
        metadata: body,
      });
    }

    return { ok: true };
  }
}
