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
import { WahaConnector } from './connectors/waha.connector';
import { ChannelType, DeliveryStatus, MessageType } from '@livechat/shared';

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly messagingService: MessagingService,
    private readonly whatsappCloud: WhatsAppCloudConnector,
    private readonly waha: WahaConnector,
  ) {}

  /**
   * WAHA Self-Hosted WhatsApp Webhook (global fallback without connectionId)
   */
  @Post('waha')
  async handleWahaGlobalWebhook(@Body() body: Record<string, unknown>) {
    const sessionName = String(body.session || 'default');
    const wahaConns = await this.prisma.channelConnection.findMany({
      where: { channelType: ChannelType.WAHA },
      orderBy: { createdAt: 'desc' },
    });
    if (!wahaConns.length) return { ok: false, reason: 'No WAHA connection configured' };

    const conn =
      wahaConns.find((c) => {
        const cfg = (c.config || {}) as Record<string, unknown>;
        return String(cfg.sessionName || 'default') === sessionName;
      }) || wahaConns[0];

    return this.processWahaEvent(conn.id, conn.organizationId, body);
  }

  /**
   * WAHA Self-Hosted WhatsApp Webhook (connection-scoped)
   */
  @Post('waha/:connectionId')
  async handleWahaWebhook(
    @Param('connectionId') connectionId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const conn = await this.prisma.channelConnection.findUnique({ where: { id: connectionId } });
    if (!conn) return { ok: false, reason: 'Unknown connection' };

    return this.processWahaEvent(conn.id, conn.organizationId, body);
  }

  private async processWahaEvent(
    connectionId: string,
    organizationId: string,
    body: Record<string, unknown>,
  ) {
    const event = String(body.event || '');
    const payload = (body.payload || {}) as Record<string, unknown>;

    if (event === 'session.status') {
      const status = String(payload.status || 'DISCONNECTED');
      const mapped =
        status === 'WORKING' ? 'CONNECTED' : status === 'SCAN_QR_CODE' ? 'QR_REQUIRED' : 'DISCONNECTED';
      await this.prisma.channelConnection.update({
        where: { id: connectionId },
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
          where: { organizationId, externalMessageId: extId },
          data: { deliveryStatus: status, readAt: status === DeliveryStatus.READ ? new Date() : undefined },
        });
      }
      return { ok: true };
    }

    if (event === 'message.reaction') {
      const reactionObj = (payload.reaction && typeof payload.reaction === 'object'
        ? payload.reaction
        : {}) as Record<string, unknown>;
      const emoji = String(
        reactionObj.text ?? (typeof payload.reaction === 'string' ? payload.reaction : '') ?? '',
      );
      const targetId = String(
        reactionObj.messageId ||
          (reactionObj.key as Record<string, unknown>)?.id ||
          payload.reactionMessageId ||
          '',
      );
      const from = String(payload.from || payload.participant || 'whatsapp');
      if (targetId) {
        await this.messagingService.recordMessageReaction({
          organizationId,
          targetExternalMessageId: targetId,
          emoji,
          from,
          fromMe: Boolean(payload.fromMe),
        });
      }
      return { ok: true };
    }

    if (event === 'message' || event === 'message.any') {
      const rawData = (payload._data || {}) as Record<string, unknown>;
      const rawMsg = (rawData.message || {}) as Record<string, unknown>;
      const reactionMsg = rawMsg.reactionMessage as Record<string, unknown> | undefined;
      if (reactionMsg) {
        const targetId = String((reactionMsg.key as Record<string, unknown>)?.id || '');
        const emoji = String(reactionMsg.text || '');
        const from = String(payload.from || payload.participant || 'whatsapp');
        if (targetId) {
          await this.messagingService.recordMessageReaction({
            organizationId,
            targetExternalMessageId: targetId,
            emoji,
            from,
            fromMe: Boolean(payload.fromMe),
          });
        }
        return { ok: true };
      }
    }

    if ((event === 'message' || event === 'message.any') && !payload.fromMe) {
      const from = String(payload.from || '');
      if (!from || from === 'status@broadcast') {
        return { ok: true, ignored: true };
      }

      const rawData = (payload._data || {}) as Record<string, unknown>;
      const rawKey = (rawData.key || {}) as Record<string, unknown>;
      const rawMsg = (rawData.message || {}) as Record<string, unknown>;

      // Resolve real phone number (WhatsApp @lid IDs are NOT phone numbers)
      const phoneCandidates = [
        from,
        String(rawKey.remoteJidAlt || ''),
        String(rawKey.participantAlt || ''),
        String(payload.senderPn || ''),
        String(rawData.senderPn || ''),
        String(payload.participant || ''),
      ];
      let realDigits: string | null = null;
      for (const candidate of phoneCandidates) {
        if (candidate.endsWith('@c.us') || candidate.endsWith('@s.whatsapp.net')) {
          const digits = candidate.split('@')[0].replace(/\D/g, '');
          if (digits) {
            realDigits = digits;
            break;
          }
        }
      }

      if (!realDigits && from.endsWith('@lid')) {
        const connRecord = await this.prisma.channelConnection.findUnique({ where: { id: connectionId } });
        if (connRecord) {
          const creds = this.cryptoService.decryptJson<Record<string, string>>(connRecord.encryptedCredentials);
          realDigits = await this.waha.resolvePhoneFromLid(connRecord, creds, from);
        }
      }

      const extId = String(payload.id || rawKey.id || `${Date.now()}`);
      const text = String(
        payload.body ||
          rawMsg.conversation ||
          (rawMsg.extendedTextMessage as Record<string, unknown>)?.text ||
          (rawMsg.imageMessage as Record<string, unknown>)?.caption ||
          (rawMsg.videoMessage as Record<string, unknown>)?.caption ||
          '',
      );
      const hasMedia = Boolean(payload.hasMedia);

      if (!text && !hasMedia) {
        return { ok: true, ignored: true };
      }

      const fallbackLabel = realDigits || from.split('@')[0];
      return this.messagingService.ingestInboundMessage({
        organizationId,
        channelConnectionId: connectionId,
        channelType: ChannelType.WAHA,
        externalMessageId: extId,
        externalThreadId: from,
        customerExternalId: from,
        customerName: String(rawData.notifyName || rawData.pushName || fallbackLabel),
        customerPhone: realDigits ? `+${realDigits}` : undefined,
        content: text || '[Media attachment]',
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
      // WhatsApp Cloud API & Instagram Graph API (changes format)
      const changes = (entry.changes as Array<Record<string, unknown>>) || [];
      for (const change of changes) {
        const value = (change.value || {}) as Record<string, unknown>;

        // Instagram Graph API `field === 'messages'` format
        if (change.field === 'messages' && value.sender && value.message) {
          const sender = (value.sender as Record<string, string>)?.id;
          const msg = value.message as Record<string, unknown>;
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
              metadata: value,
            });
          }
          continue;
        }

        // WhatsApp Cloud API format
        const messages = (value.messages as Array<Record<string, unknown>>) || [];
        const contacts = (value.contacts as Array<Record<string, unknown>>) || [];
        const contactName = (contacts[0]?.profile as Record<string, string>)?.name;

        for (const msg of messages) {
          const from = String(msg.from || '');
          const interactive = msg.interactive as Record<string, Record<string, string>> | undefined;
          const textBody =
            (msg.text as Record<string, string>)?.body ||
            interactive?.button_reply?.title ||
            interactive?.list_reply?.title ||
            (msg.button as Record<string, string>)?.text ||
            (msg.image as Record<string, string>)?.caption ||
            (msg.video as Record<string, string>)?.caption ||
            (msg.document as Record<string, string>)?.caption ||
            (msg.type === 'audio' ? '[Audio message]' : msg.type === 'location' ? '[Location]' : '[Media message]');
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
        const postback = item.postback as Record<string, unknown> | undefined;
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
        } else if (sender && postback) {
          await this.messagingService.ingestInboundMessage({
            organizationId: conn.organizationId,
            channelConnectionId: conn.id,
            channelType: conn.channelType as ChannelType,
            externalMessageId: String(postback.mid || `pb-${sender}-${Date.now()}`),
            externalThreadId: sender,
            customerExternalId: sender,
            customerName: `${conn.channelType} User ${sender.slice(-4)}`,
            content: String(postback.title || postback.payload || '[Postback]'),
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

    const data = (body.data && typeof body.data === 'object' ? body.data : body) as Record<string, unknown>;
    const senderId = String(data.sender_open_id || data.from_user_id || body.sender_open_id || '');
    const messageId = String(data.message_id || body.message_id || '');
    let parsedContent: Record<string, unknown> | undefined;
    if (typeof data.content === 'string') {
      try {
        parsedContent = JSON.parse(data.content) as Record<string, unknown>;
      } catch {
        parsedContent = { text: data.content };
      }
    } else if (data.content && typeof data.content === 'object') {
      parsedContent = data.content as Record<string, unknown>;
    }
    const text = String(parsedContent?.text || data.text || body.text || '');

    if (senderId && messageId) {
      await this.messagingService.ingestInboundMessage({
        organizationId: conn.organizationId,
        channelConnectionId: conn.id,
        channelType: ChannelType.TIKTOK,
        externalMessageId: messageId,
        externalThreadId: String(data.conversation_id || body.conversation_id || senderId),
        customerExternalId: senderId,
        customerName: String(data.sender_name || body.sender_name || `TikTok ${senderId.slice(-4)}`),
        content: text || '[Attachment]',
        messageType: MessageType.TEXT,
        metadata: body,
      });
    }

    return { ok: true };
  }
}
