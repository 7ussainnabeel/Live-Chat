import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MessagingService } from '../messaging/messaging.service';
import { ChannelType, MessageType } from '@livechat/shared';
import { v4 as uuid } from 'uuid';

@Controller('widget')
export class WidgetController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messagingService: MessagingService,
  ) {}

  @Get(':siteKey/config')
  async getConfig(@Param('siteKey') siteKey: string) {
    const widget = await this.prisma.websiteWidget.findUnique({
      where: { siteKey },
      include: {
        organization: {
          include: {
            settings: { select: { companyName: true, logoUrl: true, primaryColor: true } },
          },
        },
      },
    });
    if (!widget || !widget.isActive) throw new NotFoundException('Widget not found');

    const onlineAgents = await this.prisma.agentProfile.count({
      where: { organizationId: widget.organizationId, presence: 'ONLINE' },
    });

    return {
      siteKey: widget.siteKey,
      name: widget.name,
      branding: widget.branding,
      collectVisitorInfo: widget.collectVisitorInfo,
      requireConsent: widget.requireConsent,
      companyName: widget.organization.settings?.companyName || widget.organization.name,
      agentsOnline: onlineAgents > 0,
    };
  }

  @Post(':siteKey/messages')
  async sendVisitorMessage(
    @Param('siteKey') siteKey: string,
    @Body()
    body: {
      visitorId: string;
      visitorName?: string;
      visitorEmail?: string;
      content: string;
      consentGiven?: boolean;
      clientMessageId?: string;
    },
  ) {
    const widget = await this.prisma.websiteWidget.findUnique({ where: { siteKey } });
    if (!widget || !widget.isActive) throw new NotFoundException('Widget not found');

    return this.messagingService.ingestInboundMessage({
      organizationId: widget.organizationId,
      channelConnectionId: widget.channelConnectionId,
      channelType: ChannelType.WEB_WIDGET,
      externalMessageId: body.clientMessageId || uuid(),
      externalThreadId: body.visitorId,
      customerExternalId: body.visitorId,
      customerName: body.visitorName || `Visitor ${body.visitorId.slice(0, 6)}`,
      customerEmail: body.visitorEmail,
      content: body.content,
      messageType: MessageType.TEXT,
      metadata: { siteKey, consentGiven: Boolean(body.consentGiven) },
    });
  }

  @Get(':siteKey/history/:visitorId')
  async getVisitorHistory(
    @Param('siteKey') siteKey: string,
    @Param('visitorId') visitorId: string,
  ) {
    const widget = await this.prisma.websiteWidget.findUnique({ where: { siteKey } });
    if (!widget) throw new NotFoundException('Widget not found');

    const conversation = await this.prisma.conversation.findFirst({
      where: {
        organizationId: widget.organizationId,
        channelConnectionId: widget.channelConnectionId,
        externalThreadId: visitorId,
        deletedAt: null,
      },
      include: {
        messages: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          include: { attachments: true },
        },
      },
    });

    return conversation || { messages: [] };
  }
}
