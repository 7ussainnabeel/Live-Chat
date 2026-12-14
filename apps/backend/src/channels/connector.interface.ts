import { ChannelConnection, Message, MessageAttachment } from '@prisma/client';

export interface OutboundSendResult {
  externalMessageId?: string;
  success: boolean;
  error?: string;
}

export interface ChannelConnector {
  testConnection(connection: ChannelConnection, credentials: Record<string, string>): Promise<{
    ok: boolean;
    status: string;
    details?: Record<string, unknown>;
  }>;

  sendMessage(params: {
    connection: ChannelConnection;
    credentials: Record<string, string>;
    recipientExternalId: string;
    message: Message & { attachments?: MessageAttachment[] };
  }): Promise<OutboundSendResult>;
}
