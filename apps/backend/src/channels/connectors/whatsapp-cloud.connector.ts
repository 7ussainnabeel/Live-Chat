import { Injectable } from '@nestjs/common';
import { ChannelConnection, Message, MessageAttachment } from '@prisma/client';
import { ChannelConnector, OutboundSendResult } from '../connector.interface';
import { MessageType } from '@livechat/shared';
import * as crypto from 'crypto';

@Injectable()
export class WhatsAppCloudConnector implements ChannelConnector {
  private readonly graphBase = 'https://graph.facebook.com/v21.0';

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined, appSecret: string): boolean {
    if (!signatureHeader || !appSecret) return false;
    const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    const a = Buffer.from(signatureHeader);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async testConnection(
    connection: ChannelConnection,
    credentials: Record<string, string>,
  ): Promise<{ ok: boolean; status: string; details?: Record<string, unknown> }> {
    const config = (connection.config || {}) as Record<string, string>;
    const phoneNumberId = config.phoneNumberId || credentials.phoneNumberId;
    const accessToken = credentials.accessToken;
    if (!phoneNumberId || !accessToken) {
      return { ok: false, status: 'ERROR', details: { error: 'Missing phoneNumberId or accessToken' } };
    }
    try {
      const res = await fetch(`${this.graphBase}/${phoneNumberId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = (await res.json()) as Record<string, unknown>;
      return {
        ok: res.ok,
        status: res.ok ? 'CONNECTED' : 'ERROR',
        details: data,
      };
    } catch (err) {
      return { ok: false, status: 'ERROR', details: { error: (err as Error).message } };
    }
  }

  async sendMessage(params: {
    connection: ChannelConnection;
    credentials: Record<string, string>;
    recipientExternalId: string;
    message: Message & { attachments?: MessageAttachment[] };
  }): Promise<OutboundSendResult> {
    const config = (params.connection.config || {}) as Record<string, string>;
    const phoneNumberId = config.phoneNumberId || params.credentials.phoneNumberId;
    const accessToken = params.credentials.accessToken;
    const to = params.recipientExternalId.replace(/\D/g, '');

    let body: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: params.message.content },
    };

    const attachment = params.message.attachments?.[0];
    if (attachment && params.message.messageType === MessageType.IMAGE) {
      body = {
        messaging_product: 'whatsapp',
        to,
        type: 'image',
        image: { link: attachment.url, caption: params.message.content || undefined },
      };
    } else if (attachment) {
      body = {
        messaging_product: 'whatsapp',
        to,
        type: 'document',
        document: { link: attachment.url, filename: attachment.fileName },
      };
    } else if (params.message.messageType === MessageType.TEMPLATE) {
      const meta = (params.message.metadata || {}) as { templateName?: string; languageCode?: string };
      body = {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: meta.templateName || 'hello_world',
          language: { code: meta.languageCode || 'en_US' },
        },
      };
    }

    try {
      const res = await fetch(`${this.graphBase}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { messages?: Array<{ id: string }>; error?: { message: string } };
      if (!res.ok) {
        return { success: false, error: data.error?.message || `HTTP ${res.status}` };
      }
      return { success: true, externalMessageId: data.messages?.[0]?.id };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }
}
