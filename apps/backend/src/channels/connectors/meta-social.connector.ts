import { Injectable } from '@nestjs/common';
import { ChannelConnection, Message, MessageAttachment } from '@prisma/client';
import { ChannelConnector, OutboundSendResult } from '../connector.interface';
import { ChannelType, MessageType } from '@livechat/shared';

@Injectable()
export class MetaSocialConnector implements ChannelConnector {
  private readonly graphBase = 'https://graph.facebook.com/v21.0';

  async testConnection(
    connection: ChannelConnection,
    credentials: Record<string, string>,
  ): Promise<{ ok: boolean; status: string; details?: Record<string, unknown> }> {
    const accessToken = credentials.accessToken;
    const config = (connection.config || {}) as Record<string, string>;
    const targetId =
      connection.channelType === ChannelType.INSTAGRAM ? config.igAccountId || 'me' : config.pageId || 'me';

    if (!accessToken) {
      return { ok: false, status: 'ERROR', details: { error: 'Missing Meta accessToken' } };
    }

    try {
      const res = await fetch(`${this.graphBase}/${targetId}?fields=id,name,username&access_token=${encodeURIComponent(accessToken)}`);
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
    const accessToken = params.credentials.accessToken;
    const config = (params.connection.config || {}) as Record<string, string>;
    const senderId =
      params.connection.channelType === ChannelType.INSTAGRAM ? config.igAccountId || 'me' : 'me';

    const attachment = params.message.attachments?.[0];
    const messagePayload: Record<string, unknown> = attachment
      ? {
          attachment: {
            type: params.message.messageType === MessageType.IMAGE ? 'image' : 'file',
            payload: { url: attachment.url, is_reusable: true },
          },
        }
      : { text: params.message.content };

    try {
      const res = await fetch(
        `${this.graphBase}/${senderId}/messages?access_token=${encodeURIComponent(accessToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: { id: params.recipientExternalId },
            message: messagePayload,
          }),
        },
      );
      const data = (await res.json()) as { message_id?: string; error?: { message: string } };
      if (!res.ok) {
        return { success: false, error: data.error?.message || `HTTP ${res.status}` };
      }
      return { success: true, externalMessageId: data.message_id };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }
}
