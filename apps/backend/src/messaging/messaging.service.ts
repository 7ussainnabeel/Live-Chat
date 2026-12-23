import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import {
  AIOperatingMode,
  ChannelType,
  ConversationOwnership,
  ConversationPriority,
  ConversationStatus,
  DeliveryStatus,
  MessageType,
  SenderType,
  SOCKET_EVENTS,
} from '@livechat/shared';
import { createQueue, createRedisConnection, QUEUE_NAMES } from './queues';
import { Queue } from 'bullmq';

export interface InboundMessageInput {
  organizationId: string;
  channelConnectionId: string;
  channelType: ChannelType;
  externalMessageId: string;
  externalThreadId?: string;
  customerExternalId: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAvatarUrl?: string;
  content: string;
  messageType?: MessageType;
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    storageKey: string;
    url: string;
  }>;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);
  private readonly outboundQueue: Queue | null;
  private readonly aiReplyQueue: Queue | null;
  private aiTriggerHandler?: (conversationId: string, messageId: string) => Promise<void>;
  private outboundDispatchHandler?: (messageId: string) => Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {
    const conn = createRedisConnection();
    this.outboundQueue = createQueue(QUEUE_NAMES.OUTBOUND_MESSAGE, conn);
    this.aiReplyQueue = createQueue(QUEUE_NAMES.AI_REPLY, conn);
  }

  registerAiTriggerHandler(fn: (conversationId: string, messageId: string) => Promise<void>) {
    this.aiTriggerHandler = fn;
  }

  registerOutboundDispatchHandler(fn: (messageId: string) => Promise<void>) {
    this.outboundDispatchHandler = fn;
  }

  /**
   * Idempotently ingest an inbound message from any channel connector.
   * Deduplicates by (channelType, externalMessageId) via WebhookEvent & Message unique constraints.
   */
  async ingestInboundMessage(input: InboundMessageInput) {
    // 1. Webhook deduplication check
    const existingWebhook = await this.prisma.webhookEvent.findUnique({
      where: {
        channelType_externalId: {
          channelType: input.channelType,
          externalId: input.externalMessageId,
        },
      },
    });
    if (existingWebhook && existingWebhook.status === 'PROCESSED') {
      this.logger.debug(`Duplicate webhook ignored: ${input.channelType}:${input.externalMessageId}`);
      return { duplicate: true };
    }

    await this.prisma.webhookEvent.upsert({
      where: {
        channelType_externalId: {
          channelType: input.channelType,
          externalId: input.externalMessageId,
        },
      },
      create: {
        organizationId: input.organizationId,
        channelType: input.channelType,
        externalId: input.externalMessageId,
        payload: (input.metadata ?? {}) as object,
        status: 'RECEIVED',
      },
      update: {},
    });

    // 2. Resolve or create Customer + CustomerIdentity
    let identity = await this.prisma.customerIdentity.findUnique({
      where: {
        channelType_externalId: {
          channelType: input.channelType,
          externalId: input.customerExternalId,
        },
      },
      include: { customer: true },
    });

    let customer = identity?.customer;
    if (!customer) {
      customer = await this.prisma.customer.create({
        data: {
          organizationId: input.organizationId,
          name: input.customerName || input.customerPhone || input.customerExternalId,
          phone: input.customerPhone || null,
          email: input.customerEmail || null,
          avatarUrl: input.customerAvatarUrl || null,
          lastInteractionAt: new Date(),
          identities: {
            create: {
              channelType: input.channelType,
              externalId: input.customerExternalId,
            },
          },
        },
      });
    } else {
      const rawExternalDigits = input.customerExternalId.split('@')[0].replace(/\D/g, '');
      const hasBogusLidPhone =
        input.customerExternalId.endsWith('@lid') &&
        rawExternalDigits &&
        customer.phone === `+${rawExternalDigits}`;
      await this.prisma.customer.update({
        where: { id: customer.id },
        data: {
          lastInteractionAt: new Date(),
          ...((!customer.phone || hasBogusLidPhone) && input.customerPhone
            ? { phone: input.customerPhone }
            : {}),
        },
      });
    }

    // 3. Resolve or create Conversation
    const connection = await this.prisma.channelConnection.findUnique({
      where: { id: input.channelConnectionId },
    });

    let conversation = await this.prisma.conversation.findFirst({
      where: {
        organizationId: input.organizationId,
        customerId: customer.id,
        channelConnectionId: input.channelConnectionId,
        status: { in: [ConversationStatus.OPEN, ConversationStatus.PENDING] },
        deletedAt: null,
      },
    });

    const conversationInclude = {
      customer: true,
      assignedAgent: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
      assignedAiAgent: { select: { id: true, name: true, avatarUrl: true } },
      department: { select: { id: true, name: true } },
      tags: { include: { tag: true } },
    };

    let isNewConversation = false;
    if (!conversation) {
      isNewConversation = true;
      const defaultMode = connection?.aiOperatingMode || AIOperatingMode.HYBRID;
      const initialOwnership =
        defaultMode === AIOperatingMode.FULLY_AUTOMATIC || defaultMode === AIOperatingMode.HYBRID
          ? ConversationOwnership.AI
          : ConversationOwnership.UNASSIGNED;

      conversation = await this.prisma.conversation.create({
        data: {
          organizationId: input.organizationId,
          customerId: customer.id,
          channelConnectionId: input.channelConnectionId,
          channelType: input.channelType,
          externalThreadId: input.externalThreadId || input.customerExternalId,
          status: ConversationStatus.OPEN,
          ownership: initialOwnership,
          aiOperatingMode: defaultMode,
          assignedAiAgentId: connection?.defaultAiAgentId || null,
          unreadCount: 1,
          sequence: 1,
          lastMessageAt: new Date(),
          lastMessagePreview: input.content.slice(0, 140),
        },
        include: conversationInclude,
      });
    } else {
      conversation = await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          unreadCount: { increment: 1 },
          sequence: { increment: 1 },
          lastMessageAt: new Date(),
          lastMessagePreview: input.content.slice(0, 140),
        },
        include: conversationInclude,
      });
    }

    // 4. Create normalized Message (idempotent on externalMessageId)
    const existingMsg = await this.prisma.message.findUnique({
      where: {
        organizationId_channelType_externalMessageId: {
          organizationId: input.organizationId,
          channelType: input.channelType,
          externalMessageId: input.externalMessageId,
        },
      },
    });
    if (existingMsg) {
      return { duplicate: true, message: existingMsg, conversation };
    }

    const message = await this.prisma.message.create({
      data: {
        organizationId: input.organizationId,
        conversationId: conversation.id,
        customerId: customer.id,
        externalMessageId: input.externalMessageId,
        senderId: customer.id,
        senderType: SenderType.CUSTOMER,
        channelType: input.channelType,
        content: input.content,
        messageType: input.messageType || MessageType.TEXT,
        deliveryStatus: DeliveryStatus.DELIVERED,
        metadata: (input.metadata ?? {}) as object,
        attachments: input.attachments?.length
          ? { create: input.attachments }
          : undefined,
      },
      include: { attachments: true },
    });

    await this.prisma.webhookEvent.update({
      where: {
        channelType_externalId: {
          channelType: input.channelType,
          externalId: input.externalMessageId,
        },
      },
      data: { status: 'PROCESSED', processedAt: new Date() },
    });

    // 5. Broadcast real-time events across Web, Desktop, Mobile, and Widget
    this.realtime.emitToOrg(
      input.organizationId,
      isNewConversation ? SOCKET_EVENTS.CONVERSATION_CREATED : SOCKET_EVENTS.CONVERSATION_UPDATED,
      conversation,
    );
    this.realtime.emitToOrg(input.organizationId, SOCKET_EVENTS.MESSAGE_CREATED, message);
    this.realtime.emitToConversation(conversation.id, SOCKET_EVENTS.MESSAGE_CREATED, message);

    // 6. Trigger AI orchestration if eligible
    await this.maybeTriggerAi(conversation.id, message.id);

    return { duplicate: false, message, conversation };
  }

  private async maybeTriggerAi(conversationId: string, messageId: string) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { organization: { include: { settings: true } } },
    });
    if (!conv) return;
    if (conv.organization.settings?.emergencyAiShutdown) return;
    if (conv.ownership === ConversationOwnership.HUMAN) return;

    const mode = conv.aiOperatingMode || AIOperatingMode.HYBRID;
    if (mode === AIOperatingMode.HUMAN_ONLY) return;

    if (this.aiReplyQueue) {
      await this.aiReplyQueue.add('process-ai-reply', { conversationId, messageId });
    } else if (this.aiTriggerHandler) {
      await this.aiTriggerHandler(conversationId, messageId);
    }
  }

  async recordMessageReaction(params: {
    organizationId: string;
    targetExternalMessageId: string;
    emoji: string;
    from: string;
    fromMe: boolean;
  }) {
    const targetId = params.targetExternalMessageId.trim();
    if (!targetId) return null;
    const shortId = targetId.includes('_') ? targetId.split('_').pop() || targetId : targetId;

    const msg = await this.prisma.message.findFirst({
      where: {
        organizationId: params.organizationId,
        OR: [
          { externalMessageId: targetId },
          { externalMessageId: { endsWith: `_${targetId}` } },
          ...(shortId !== targetId
            ? [{ externalMessageId: shortId }, { externalMessageId: { endsWith: `_${shortId}` } }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!msg) return null;

    const meta = ((msg.metadata || {}) as Record<string, unknown>) || {};
    const existing = Array.isArray(meta.reactions)
      ? (meta.reactions as Array<{ emoji: string; from: string; fromMe: boolean; updatedAt?: string }>)
      : [];

    const filtered = existing.filter(
      (r) => !(r.from === params.from && Boolean(r.fromMe) === Boolean(params.fromMe)),
    );
    if (params.emoji.trim()) {
      filtered.push({
        emoji: params.emoji.trim(),
        from: params.from,
        fromMe: params.fromMe,
        updatedAt: new Date().toISOString(),
      });
    }

    const updated = await this.prisma.message.update({
      where: { id: msg.id },
      data: {
        metadata: {
          ...meta,
          reactions: filtered,
        } as object,
      },
      include: { attachments: true, receipts: true },
    });

    this.realtime.emitToOrg(params.organizationId, SOCKET_EVENTS.MESSAGE_UPDATED, updated);
    this.realtime.emitToConversation(msg.conversationId, SOCKET_EVENTS.MESSAGE_UPDATED, updated);
    return updated;
  }

  /**
   * Send an outbound message from a human agent or AI agent.
   */
  async sendOutboundMessage(params: {
    organizationId: string;
    conversationId: string;
    senderId?: string;
    senderType: SenderType.HUMAN_AGENT | SenderType.AI_AGENT;
    content: string;
    messageType?: MessageType;
    replyToMessageId?: string;
    clientTempId?: string;
    attachmentIds?: string[];
    isAiGenerated?: boolean;
    aiModelInfo?: Record<string, unknown>;
  }) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: params.conversationId, organizationId: params.organizationId, deletedAt: null },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');

    // Prevent AI from replying if a human owns the conversation
    if (
      params.senderType === SenderType.AI_AGENT &&
      conversation.ownership === ConversationOwnership.HUMAN
    ) {
      throw new ConflictException('Conversation is currently owned by a human agent');
    }

    // Idempotency check for offline mobile/desktop queue retries
    if (params.clientTempId) {
      const existing = await this.prisma.message.findFirst({
        where: { organizationId: params.organizationId, clientTempId: params.clientTempId },
        include: { attachments: true },
      });
      if (existing) return existing;
    }

    // If a human replies in HYBRID/AI mode, automatically take ownership & pause AI
    if (
      params.senderType === SenderType.HUMAN_AGENT &&
      conversation.ownership !== ConversationOwnership.HUMAN
    ) {
      await this.transferOwnership({
        organizationId: params.organizationId,
        conversationId: conversation.id,
        toOwnership: ConversationOwnership.HUMAN,
        actorType: 'HUMAN',
        actorId: params.senderId,
        assignedAgentId: params.senderId,
        reason: 'Human agent replied to conversation',
      });
    }

    const message = await this.prisma.message.create({
      data: {
        organizationId: params.organizationId,
        conversationId: conversation.id,
        customerId: conversation.customerId,
        senderId: params.senderId || null,
        senderType: params.senderType,
        channelType: conversation.channelType,
        content: params.content,
        messageType: params.messageType || MessageType.TEXT,
        deliveryStatus: DeliveryStatus.QUEUED,
        replyToMessageId: params.replyToMessageId || null,
        clientTempId: params.clientTempId || null,
        isAiGenerated: params.isAiGenerated ?? params.senderType === SenderType.AI_AGENT,
        aiModelInfo: (params.aiModelInfo ?? undefined) as object | undefined,
      },
      include: { attachments: true },
    });

    if (params.attachmentIds?.length) {
      await this.prisma.messageAttachment.updateMany({
        where: { id: { in: params.attachmentIds } },
        data: { messageId: message.id },
      });
    }

    const updatedConv = await this.prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: new Date(),
        lastMessagePreview: params.content.slice(0, 140),
        firstResponseAt: conversation.firstResponseAt || new Date(),
        sequence: { increment: 1 },
      },
    });

    this.realtime.emitToOrg(params.organizationId, SOCKET_EVENTS.MESSAGE_CREATED, message);
    this.realtime.emitToConversation(conversation.id, SOCKET_EVENTS.MESSAGE_CREATED, message);
    this.realtime.emitToOrg(params.organizationId, SOCKET_EVENTS.CONVERSATION_UPDATED, updatedConv);

    // Enqueue or dispatch to external channel connector
    if (this.outboundQueue) {
      await this.outboundQueue.add('send-outbound', { messageId: message.id });
    } else if (this.outboundDispatchHandler) {
      await this.outboundDispatchHandler(message.id);
    }

    return message;
  }

  async transferOwnership(params: {
    organizationId: string;
    conversationId: string;
    toOwnership: ConversationOwnership;
    actorType: 'SYSTEM' | 'AI' | 'HUMAN';
    actorId?: string;
    assignedAgentId?: string | null;
    reason?: string;
  }) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: params.conversationId, organizationId: params.organizationId },
    });
    if (!conv) throw new NotFoundException('Conversation not found');

    const updated = await this.prisma.conversation.updateMany({
      where: { id: conv.id, lockVersion: conv.lockVersion },
      data: {
        ownership: params.toOwnership,
        assignedAgentId:
          params.assignedAgentId !== undefined ? params.assignedAgentId : conv.assignedAgentId,
        requiresHumanAttention:
          params.toOwnership === ConversationOwnership.PENDING_HANDOVER
            ? true
            : params.toOwnership === ConversationOwnership.HUMAN
            ? false
            : conv.requiresHumanAttention,
        handoverReason: params.reason || conv.handoverReason,
        lockVersion: { increment: 1 },
        sequence: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      throw new ConflictException('Concurrent conversation ownership update detected');
    }

    await this.prisma.conversationOwnershipLog.create({
      data: {
        conversationId: conv.id,
        fromOwnership: conv.ownership,
        toOwnership: params.toOwnership,
        actorType: params.actorType,
        actorId: params.actorId,
        reason: params.reason,
      },
    });

    const latest = await this.prisma.conversation.findUnique({ where: { id: conv.id } });
    this.realtime.emitToOrg(params.organizationId, SOCKET_EVENTS.CONVERSATION_UPDATED, latest);
    return latest;
  }

  async handBackToAi(
    organizationId: string,
    conversationId: string,
    actorId: string,
    continueChat = true,
  ) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId, deletedAt: null },
      include: { channelConnection: true },
    });
    if (!conv) throw new NotFoundException('Conversation not found');

    // Ensure aiOperatingMode allows AI replies if it was previously HUMAN_ONLY
    if (conv.aiOperatingMode === AIOperatingMode.HUMAN_ONLY) {
      await this.prisma.conversation.update({
        where: { id: conv.id },
        data: {
          aiOperatingMode:
            conv.channelConnection?.aiOperatingMode &&
            conv.channelConnection.aiOperatingMode !== AIOperatingMode.HUMAN_ONLY
              ? conv.channelConnection.aiOperatingMode
              : AIOperatingMode.HYBRID,
        },
      });
    }

    await this.prisma.conversation.update({
      where: { id: conv.id },
      data: { requiresHumanAttention: false },
    });

    const latest = await this.transferOwnership({
      organizationId,
      conversationId,
      toOwnership: ConversationOwnership.AI,
      actorType: 'HUMAN',
      actorId,
      reason: 'Handed back to AI agent',
    });

    if (continueChat) {
      const lastMessage = await this.prisma.message.findFirst({
        where: { conversationId: conv.id },
        orderBy: { createdAt: 'desc' },
      });
      if (lastMessage && lastMessage.senderType === SenderType.CUSTOMER) {
        await this.maybeTriggerAi(conv.id, lastMessage.id);
      }
    }

    return latest;
  }

  async listConversations(
    organizationId: string,
    userId: string,
    query: {
      category?: string;
      channel?: string;
      agentId?: string;
      departmentId?: string;
      status?: string;
      ownership?: string;
      search?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 30));

    const where: Record<string, unknown> = {
      organizationId,
      deletedAt: null,
    };

    switch (query.category) {
      case 'mine':
        where.assignedAgentId = userId;
        break;
      case 'unassigned':
        where.assignedAgentId = null;
        where.ownership = ConversationOwnership.UNASSIGNED;
        break;
      case 'assigned':
        where.assignedAgentId = { not: null };
        break;
      case 'ai':
        where.ownership = ConversationOwnership.AI;
        break;
      case 'human':
        where.ownership = ConversationOwnership.HUMAN;
        break;
      case 'pending':
        where.status = ConversationStatus.PENDING;
        break;
      case 'resolved':
        where.status = ConversationStatus.RESOLVED;
        break;
      case 'archived':
        where.status = ConversationStatus.ARCHIVED;
        break;
      case 'spam':
        where.status = ConversationStatus.SPAM;
        break;
      case 'priority':
        where.priority = { in: [ConversationPriority.HIGH, ConversationPriority.URGENT] };
        break;
      case 'unread':
        where.unreadCount = { gt: 0 };
        break;
      case 'attention':
        where.requiresHumanAttention = true;
        break;
    }

    if (query.channel) where.channelType = query.channel;
    if (query.agentId) where.assignedAgentId = query.agentId;
    if (query.departmentId) where.departmentId = query.departmentId;
    if (query.status) where.status = query.status;
    if (query.ownership) where.ownership = query.ownership;
    if (query.dateFrom || query.dateTo) {
      where.lastMessageAt = {
        ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { lastMessagePreview: { contains: query.search, mode: 'insensitive' } },
        { customer: { name: { contains: query.search, mode: 'insensitive' } } },
        { customer: { email: { contains: query.search, mode: 'insensitive' } } },
        { customer: { phone: { contains: query.search, mode: 'insensitive' } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        include: {
          customer: true,
          assignedAgent: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
          assignedAiAgent: { select: { id: true, name: true, avatarUrl: true } },
          department: { select: { id: true, name: true } },
          tags: { include: { tag: true } },
        },
        orderBy: [{ lastMessageAt: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.conversation.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getConversation(organizationId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId, deletedAt: null },
      include: {
        customer: { include: { identities: true, customFields: true } },
        assignedAgent: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } },
        assignedAiAgent: true,
        department: true,
        tags: { include: { tag: true } },
        internalNotes: {
          include: { author: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'asc' },
        },
        messages: {
          where: { deletedAt: null },
          include: { attachments: true, receipts: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!conv) throw new NotFoundException('Conversation not found');
    return conv;
  }

  async updateConversation(
    organizationId: string,
    conversationId: string,
    actorId: string,
    body: {
      status?: ConversationStatus;
      ownership?: ConversationOwnership;
      priority?: ConversationPriority;
      aiOperatingMode?: AIOperatingMode | null;
      assignedAgentId?: string | null;
      assignedAiAgentId?: string | null;
      departmentId?: string | null;
      requiresHumanAttention?: boolean;
      tags?: string[];
      customFields?: Record<string, unknown>;
    },
  ) {
    const existing = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Conversation not found');

    if (body.ownership && body.ownership !== existing.ownership) {
      await this.transferOwnership({
        organizationId,
        conversationId,
        toOwnership: body.ownership,
        actorType: 'HUMAN',
        actorId,
        assignedAgentId: body.assignedAgentId,
        reason: 'Manual ownership update',
      });
    }

    if (body.assignedAgentId !== undefined && body.assignedAgentId !== existing.assignedAgentId) {
      await this.prisma.conversationAssignment.create({
        data: {
          conversationId,
          assignedToId: body.assignedAgentId,
          assignedById: actorId,
          departmentId: body.departmentId ?? existing.departmentId,
        },
      });
    }

    if (body.tags) {
      await this.prisma.conversationTag.deleteMany({ where: { conversationId } });
      for (const tagName of body.tags) {
        const tag = await this.prisma.tag.upsert({
          where: { organizationId_name: { organizationId, name: tagName } },
          create: { organizationId, name: tagName },
          update: {},
        });
        await this.prisma.conversationTag.create({
          data: { conversationId, tagId: tag.id },
        });
      }
    }

    const updated = await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        status: body.status,
        priority: body.priority,
        aiOperatingMode: body.aiOperatingMode,
        assignedAgentId: body.assignedAgentId,
        assignedAiAgentId: body.assignedAiAgentId,
        departmentId: body.departmentId,
        requiresHumanAttention: body.requiresHumanAttention,
        customFields: body.customFields as object | undefined,
        resolvedAt: body.status === ConversationStatus.RESOLVED ? new Date() : undefined,
        sequence: { increment: 1 },
      },
      include: {
        customer: true,
        tags: { include: { tag: true } },
        assignedAgent: { select: { id: true, firstName: true, lastName: true } },
        assignedAiAgent: { select: { id: true, name: true } },
      },
    });

    this.realtime.emitToOrg(organizationId, SOCKET_EVENTS.CONVERSATION_UPDATED, updated);
    return updated;
  }

  async addInternalNote(
    organizationId: string,
    conversationId: string,
    authorId: string,
    content: string,
    isPrivate = false,
  ) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
    });
    if (!conv) throw new NotFoundException('Conversation not found');

    const note = await this.prisma.internalNote.create({
      data: { conversationId, authorId, content, isPrivate },
      include: { author: { select: { id: true, firstName: true, lastName: true } } },
    });
    this.realtime.emitToOrg(organizationId, SOCKET_EVENTS.CONVERSATION_UPDATED, {
      id: conversationId,
      newNote: note,
    });
    return note;
  }

  async markRead(organizationId: string, conversationId: string) {
    await this.prisma.conversation.updateMany({
      where: { id: conversationId, organizationId },
      data: { unreadCount: 0, sequence: { increment: 1 } },
    });
    this.realtime.emitToOrg(organizationId, SOCKET_EVENTS.CONVERSATION_UPDATED, {
      id: conversationId,
      unreadCount: 0,
    });
    return { ok: true };
  }

  async retryFailedMessage(organizationId: string, messageId: string) {
    const msg = await this.prisma.message.findFirst({
      where: { id: messageId, organizationId },
    });
    if (!msg) throw new NotFoundException('Message not found');
    if (msg.deliveryStatus !== DeliveryStatus.FAILED) {
      throw new BadRequestException('Only failed messages can be retried');
    }
    await this.prisma.message.update({
      where: { id: messageId },
      data: { deliveryStatus: DeliveryStatus.QUEUED, failureReason: null },
    });
    if (this.outboundQueue) {
      await this.outboundQueue.add('send-outbound', { messageId });
    } else if (this.outboundDispatchHandler) {
      await this.outboundDispatchHandler(messageId);
    }
    return { ok: true };
  }

  async listCannedResponses(organizationId: string) {
    return this.prisma.cannedResponse.findMany({
      where: { organizationId },
      orderBy: { shortCode: 'asc' },
    });
  }

  async createCannedResponse(
    organizationId: string,
    body: { shortCode: string; title: string; content: string },
  ) {
    return this.prisma.cannedResponse.create({
      data: { organizationId, ...body },
    });
  }
}
