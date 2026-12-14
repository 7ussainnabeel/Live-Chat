import { ConflictException } from '@nestjs/common';
import { MessagingService } from './messaging.service';
import { ChannelType, ConversationOwnership, SenderType } from '@livechat/shared';

describe('MessagingService', () => {
  const mockPrisma = {
    webhookEvent: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    conversation: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    message: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
  };
  const mockRealtime = {
    emitToOrg: jest.fn(),
    emitToConversation: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.DISABLE_QUEUES = 'true';
  });

  it('ignores duplicate webhooks idempotently', async () => {
    mockPrisma.webhookEvent.findUnique.mockResolvedValue({ status: 'PROCESSED' });
    const svc = new MessagingService(mockPrisma as never, mockRealtime as never);

    const res = await svc.ingestInboundMessage({
      organizationId: 'org-1',
      channelConnectionId: 'conn-1',
      channelType: ChannelType.WAHA,
      externalMessageId: 'waha-msg-1',
      customerExternalId: '12345@c.us',
      content: 'Hello',
    });

    expect(res).toEqual({ duplicate: true });
    expect(mockPrisma.message.create).not.toHaveBeenCalled();
  });

  it('blocks AI from replying when conversation is owned by a human agent', async () => {
    mockPrisma.conversation.findFirst.mockResolvedValue({
      id: 'conv-1',
      organizationId: 'org-1',
      ownership: ConversationOwnership.HUMAN,
    });
    const svc = new MessagingService(mockPrisma as never, mockRealtime as never);

    await expect(
      svc.sendOutboundMessage({
        organizationId: 'org-1',
        conversationId: 'conv-1',
        senderType: SenderType.AI_AGENT,
        content: 'Automated reply',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('returns existing message when clientTempId matches (offline queue idempotency)', async () => {
    mockPrisma.conversation.findFirst.mockResolvedValue({
      id: 'conv-1',
      organizationId: 'org-1',
      ownership: ConversationOwnership.HUMAN,
    });
    const existing = { id: 'msg-existing', content: 'Hi' };
    mockPrisma.message.findFirst.mockResolvedValue(existing);
    const svc = new MessagingService(mockPrisma as never, mockRealtime as never);

    const res = await svc.sendOutboundMessage({
      organizationId: 'org-1',
      conversationId: 'conv-1',
      senderId: 'agent-1',
      senderType: SenderType.HUMAN_AGENT,
      content: 'Hi',
      clientTempId: 'temp-123',
    });

    expect(res).toBe(existing);
    expect(mockPrisma.message.create).not.toHaveBeenCalled();
  });
});
