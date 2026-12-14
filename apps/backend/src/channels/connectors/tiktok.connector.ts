import { Injectable } from '@nestjs/common';
import { ChannelConnection, Message, MessageAttachment } from '@prisma/client';
import { ChannelConnector, OutboundSendResult } from '../connector.interface';

/**
 * Official TikTok Business Messaging API Connector.
 * Requires approved TikTok Business Messaging API permissions (`im.chat.read`, `im.chat.write`).
 * Never uses unofficial scraping or automation to bypass platform restrictions.
 */
@Injectable()
export class TikTokConnector implements ChannelConnector {
  private readonly apiBase = 'https://business-api.tiktok.com/open_api/v1.3';

  async testConnection(
    _connection: ChannelConnection,
    credentials: Record<string, string>,
  ): Promise<{ ok: boolean; status: string; details?: Record<string, unknown> }> {
    const accessToken = credentials.accessToken;
    if (!accessToken) {
      return {
        ok: false,
        status: 'DISCONNECTED',
        details: {
          error: 'TikTok Business Messaging accessToken not configured',
          requiredScopes: ['im.chat.read', 'im.chat.write'],
        },
      };
    }

    try {
      const res = await fetch(`${this.apiBase}/user/info/`, {
        headers: { 'Access-Token': accessToken },
      });
      const data = (await res.json()) as { code?: number; message?: string };
      const ok = res.ok && data.code === 0;
      return {
        ok,
        status: ok ? 'CONNECTED' : 'ERROR',
        details: data as Record<string, unknown>,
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
    if (!accessToken || !config.businessId) {
      return {
        success: false,
        error: 'TikTok messaging requires approved Business API accessToken and businessId',
      };
    }

    try {
      const res = await fetch(`${this.apiBase}/business/message/send/`, {
        method: 'POST',
        headers: {
          'Access-Token': accessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          business_id: config.businessId,
          recipient_type: 'CONVERSATION',
          recipient: params.recipientExternalId,
          message_type: 'TEXT',
          text: { body: params.message.content },
        }),
      });
      const data = (await res.json()) as { code?: number; message?: string; data?: { message_id?: string } };
      if (!res.ok || data.code !== 0) {
        return { success: false, error: data.message || `TikTok API error ${res.status}` };
      }
      return { success: true, externalMessageId: data.data?.message_id };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }
}
