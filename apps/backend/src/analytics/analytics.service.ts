import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ConversationOwnership, ConversationStatus } from '@livechat/shared';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(organizationId: string, dateFrom?: string, dateTo?: string) {
    const dateFilter =
      dateFrom || dateTo
        ? {
            createdAt: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {};

    const [
      totalConversations,
      activeConversations,
      unassignedConversations,
      resolvedConversations,
      unreadConversations,
      totalCustomers,
      connectedChannels,
      onlineAgents,
      aiOwnedConversations,
      humanOwnedConversations,
      aiEscalations,
      aiUsageAgg,
      channelCounts,
    ] = await Promise.all([
      this.prisma.conversation.count({ where: { organizationId, deletedAt: null, ...dateFilter } }),
      this.prisma.conversation.count({
        where: { organizationId, status: ConversationStatus.OPEN, deletedAt: null, ...dateFilter },
      }),
      this.prisma.conversation.count({
        where: { organizationId, ownership: ConversationOwnership.UNASSIGNED, deletedAt: null },
      }),
      this.prisma.conversation.count({
        where: { organizationId, status: ConversationStatus.RESOLVED, deletedAt: null, ...dateFilter },
      }),
      this.prisma.conversation.count({
        where: { organizationId, unreadCount: { gt: 0 }, deletedAt: null },
      }),
      this.prisma.customer.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.channelConnection.count({ where: { organizationId, status: 'CONNECTED' } }),
      this.prisma.agentProfile.count({ where: { organizationId, presence: 'ONLINE' } }),
      this.prisma.conversation.count({
        where: { organizationId, ownership: ConversationOwnership.AI, deletedAt: null, ...dateFilter },
      }),
      this.prisma.conversation.count({
        where: { organizationId, ownership: ConversationOwnership.HUMAN, deletedAt: null, ...dateFilter },
      }),
      this.prisma.aIConversationLog.count({
        where: { conversation: { organizationId }, escalated: true, ...dateFilter },
      }),
      this.prisma.aIUsage.aggregate({
        where: { organizationId, ...dateFilter },
        _sum: { totalTokens: true, estimatedCostUsd: true },
        _avg: { latencyMs: true },
        _count: { id: true },
      }),
      this.prisma.conversation.groupBy({
        by: ['channelType'],
        where: { organizationId, deletedAt: null, ...dateFilter },
        _count: { id: true },
      }),
    ]);

    return {
      general: {
        totalConversations,
        activeConversations,
        unassignedConversations,
        resolvedConversations,
        unreadConversations,
        totalCustomers,
        connectedChannels,
        onlineAgents,
      },
      ai: {
        aiOwnedConversations,
        aiEscalations,
        totalAiRequests: aiUsageAgg._count.id,
        totalTokens: aiUsageAgg._sum.totalTokens ?? 0,
        estimatedCostUsd: Number((aiUsageAgg._sum.estimatedCostUsd ?? 0).toFixed(4)),
        avgLatencyMs: Math.round(aiUsageAgg._avg.latencyMs ?? 0),
      },
      human: {
        humanOwnedConversations,
      },
      channels: channelCounts.map((c) => ({
        channel: c.channelType,
        conversations: c._count.id,
      })),
    };
  }
}
