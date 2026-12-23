import { Injectable } from '@nestjs/common';
import { ChannelConnection, Message, MessageAttachment } from '@prisma/client';
import { ChannelConnector, OutboundSendResult } from '../connector.interface';
import { MessageType } from '@livechat/shared';

@Injectable()
export class WahaConnector implements ChannelConnector {
  private headers(apiKey?: string): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    const key = apiKey || process.env.WAHA_API_KEY;
    if (key) h['X-Api-Key'] = key;
    return h;
  }

  private async fetchWaha(serverUrl: string, path: string, init?: RequestInit): Promise<Response> {
    const base = serverUrl.replace(/\/$/, '');
    try {
      return await fetch(`${base}${path}`, init);
    } catch (err) {
      if (/^https?:\/\/(localhost|127\.0\.0\.1):3000$/i.test(base)) {
        return fetch(`http://waha:3000${path}`, init);
      }
      throw err;
    }
  }

  async testConnection(
    connection: ChannelConnection,
    credentials: Record<string, string>,
  ): Promise<{ ok: boolean; status: string; details?: Record<string, unknown> }> {
    const config = (connection.config || {}) as Record<string, string>;
    const serverUrl = (credentials.serverUrl || config.serverUrl || 'http://waha:3000').replace(/\/$/, '');
    const session = config.sessionName || 'default';
    if (!serverUrl) {
      return { ok: false, status: 'ERROR', details: { error: 'WAHA serverUrl not configured' } };
    }
    try {
      const res = await this.fetchWaha(serverUrl, `/api/sessions/${encodeURIComponent(session)}`, {
        headers: this.headers(credentials.apiKey),
      });
      if (!res.ok) {
        return { ok: false, status: 'DISCONNECTED', details: { httpStatus: res.status } };
      }
      const data = (await res.json()) as Record<string, unknown>;
      const wahaStatus = String(data.status || 'UNKNOWN');
      const mapped =
        wahaStatus === 'WORKING'
          ? 'CONNECTED'
          : wahaStatus === 'SCAN_QR_CODE'
          ? 'QR_REQUIRED'
          : 'DISCONNECTED';
      return { ok: mapped === 'CONNECTED', status: mapped, details: data };
    } catch (err) {
      return { ok: false, status: 'ERROR', details: { error: (err as Error).message } };
    }
  }

  async getSessionQr(
    connection: ChannelConnection,
    credentials: Record<string, string>,
  ): Promise<{ qrBase64?: string; status: string; message?: string }> {
    const config = (connection.config || {}) as Record<string, string>;
    const serverUrl = (credentials.serverUrl || config.serverUrl || 'http://waha:3000').replace(/\/$/, '');
    const session = config.sessionName || 'default';

    try {
      const statusRes = await this.fetchWaha(serverUrl, `/api/sessions/${encodeURIComponent(session)}`, {
        headers: this.headers(credentials.apiKey),
      });
      if (statusRes.ok) {
        const sessionData = (await statusRes.json()) as { status?: string };
        const wahaStatus = String(sessionData.status || '');
        if (wahaStatus === 'WORKING') {
          return {
            status: 'CONNECTED',
            message: 'WhatsApp is already connected and working. No QR scan needed.',
          };
        }
        if (wahaStatus === 'STOPPED' || wahaStatus === 'FAILED') {
          await this.fetchWaha(serverUrl, `/api/sessions/${encodeURIComponent(session)}/start`, {
            method: 'POST',
            headers: this.headers(credentials.apiKey),
          });
          await new Promise((r) => setTimeout(r, 1500));
        }
      } else if (statusRes.status === 404) {
        await this.fetchWaha(serverUrl, `/api/sessions/start`, {
          method: 'POST',
          headers: this.headers(credentials.apiKey),
          body: JSON.stringify({ name: session }),
        });
        await new Promise((r) => setTimeout(r, 1500));
      }

      const res = await this.fetchWaha(serverUrl, `/api/${encodeURIComponent(session)}/auth/qr?format=image`, {
        headers: this.headers(credentials.apiKey),
      });
      if (!res.ok) {
        return {
          status: 'UNAVAILABLE',
          message: `QR code is not available right now (WAHA HTTP ${res.status}). If already linked, no QR is needed.`,
        };
      }
      const buf = Buffer.from(await res.arrayBuffer());
      return { qrBase64: `data:image/png;base64,${buf.toString('base64')}`, status: 'QR_REQUIRED' };
    } catch (err) {
      return {
        status: 'ERROR',
        message: `Failed to fetch WAHA QR: ${(err as Error).message}`,
      };
    }
  }

  async startOrRestartSession(
    connection: ChannelConnection,
    credentials: Record<string, string>,
    webhookUrl: string,
  ) {
    const config = (connection.config || {}) as Record<string, string>;
    const serverUrl = (credentials.serverUrl || config.serverUrl || 'http://waha:3000').replace(/\/$/, '');
    const session = config.sessionName || 'default';
    if (!serverUrl) {
      return { ok: false, status: 400 };
    }

    const sessionConfig = {
      webhooks: [
        {
          url: webhookUrl,
          events: ['message', 'message.any', 'message.reaction', 'message.ack', 'session.status'],
        },
      ],
    };

    // Update existing session webhook config if it already exists, then ensure started
    const putRes = await this.fetchWaha(serverUrl, `/api/sessions/${encodeURIComponent(session)}`, {
      method: 'PUT',
      headers: this.headers(credentials.apiKey),
      body: JSON.stringify({ config: sessionConfig }),
    });

    if (putRes.ok) {
      const startRes = await this.fetchWaha(serverUrl, `/api/sessions/${encodeURIComponent(session)}/start`, {
        method: 'POST',
        headers: this.headers(credentials.apiKey),
      });
      return { ok: startRes.ok || startRes.status === 422, status: startRes.status };
    }

    const res = await this.fetchWaha(serverUrl, `/api/sessions/start`, {
      method: 'POST',
      headers: this.headers(credentials.apiKey),
      body: JSON.stringify({
        name: session,
        config: sessionConfig,
      }),
    });
    return { ok: res.ok, status: res.status };
  }

  async resolvePhoneFromLid(
    connection: ChannelConnection,
    credentials: Record<string, string>,
    lid: string,
  ): Promise<string | null> {
    const config = (connection.config || {}) as Record<string, string>;
    const serverUrl = (credentials.serverUrl || config.serverUrl || 'http://waha:3000').replace(/\/$/, '');
    const session = config.sessionName || 'default';
    if (!serverUrl || !lid) return null;

    // 1. Try WAHA LIDs mapping endpoint (/api/{session}/lids/{lid})
    try {
      const res = await this.fetchWaha(
        serverUrl,
        `/api/${encodeURIComponent(session)}/lids/${encodeURIComponent(lid)}`,
        { headers: this.headers(credentials.apiKey) },
      );
      if (res.ok) {
        const data = (await res.json()) as { pn?: string; phoneNumber?: string; number?: string };
        const raw = String(data.pn || data.phoneNumber || data.number || '');
        if (raw) {
          const digits = raw.split('@')[0].replace(/\D/g, '');
          if (digits) return digits;
        }
      }
    } catch {
      // fall through to contacts lookup
    }

    // 2. Fallback: WAHA Contacts endpoint (/api/contacts?contactId=...&session=...)
    try {
      const res = await this.fetchWaha(
        serverUrl,
        `/api/contacts?contactId=${encodeURIComponent(lid)}&session=${encodeURIComponent(session)}`,
        { headers: this.headers(credentials.apiKey) },
      );
      if (res.ok) {
        const data = (await res.json()) as { number?: string; id?: string };
        const candidate = String(data.number || '');
        const digits = candidate.replace(/\D/g, '');
        if (digits) return digits;
        const idStr = String(data.id || '');
        if (idStr.endsWith('@c.us') || idStr.endsWith('@s.whatsapp.net')) {
          const idDigits = idStr.split('@')[0].replace(/\D/g, '');
          if (idDigits) return idDigits;
        }
      }
    } catch {
      // ignore
    }

    return null;
  }

  async sendMessage(params: {
    connection: ChannelConnection;
    credentials: Record<string, string>;
    recipientExternalId: string;
    message: Message & { attachments?: MessageAttachment[] };
  }): Promise<OutboundSendResult> {
    const config = (params.connection.config || {}) as Record<string, string>;
    const serverUrl = (params.credentials.serverUrl || config.serverUrl || 'http://waha:3000').replace(/\/$/, '');
    const session = config.sessionName || 'default';
    const chatId = params.recipientExternalId.includes('@')
      ? params.recipientExternalId
      : `${params.recipientExternalId.replace(/\D/g, '')}@c.us`;

    try {
      const attachment = params.message.attachments?.[0];
      let path = `/api/sendText`;
      let payload: Record<string, unknown> = {
        session,
        chatId,
        text: params.message.content,
      };

      if (attachment && params.message.messageType === MessageType.IMAGE) {
        path = `/api/sendImage`;
        payload = {
          session,
          chatId,
          file: { url: attachment.url, filename: attachment.fileName },
          caption: params.message.content,
        };
      } else if (attachment) {
        path = `/api/sendFile`;
        payload = {
          session,
          chatId,
          file: { url: attachment.url, filename: attachment.fileName },
          caption: params.message.content,
        };
      }

      const res = await this.fetchWaha(serverUrl, path, {
        method: 'POST',
        headers: this.headers(params.credentials.apiKey),
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        return { success: false, error: `WAHA ${res.status}: ${errText}` };
      }
      const data = (await res.json()) as { id?: string; key?: { id?: string } };
      return {
        success: true,
        externalMessageId: data.id || data.key?.id,
      };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }
}
