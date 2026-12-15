import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { MessagingService } from './messaging.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { MessageType, SenderType } from '@livechat/shared';

@UseGuards(JwtAuthGuard)
@Controller('inbox')
export class MessagingController {
  constructor(private readonly messagingService: MessagingService) {}

  @Get('conversations')
  listConversations(
    @CurrentUser() user: AuthUser,
    @Query('category') category?: string,
    @Query('channel') channel?: string,
    @Query('agentId') agentId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('status') status?: string,
    @Query('ownership') ownership?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.messagingService.listConversations(user.organizationId, user.userId, {
      category,
      channel,
      agentId,
      departmentId,
      status,
      ownership,
      search,
      dateFrom,
      dateTo,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('conversations/:id')
  getConversation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.messagingService.getConversation(user.organizationId, id);
  }

  @Patch('conversations/:id')
  updateConversation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.messagingService.updateConversation(user.organizationId, id, user.userId, body);
  }

  @Post('conversations/:id/return-to-ai')
  returnToAi(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body?: { continueChat?: boolean },
  ) {
    return this.messagingService.handBackToAi(
      user.organizationId,
      id,
      user.userId,
      body?.continueChat !== false,
    );
  }

  @Post('conversations/:id/messages')
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body()
    body: {
      content: string;
      messageType?: MessageType;
      replyToMessageId?: string;
      clientTempId?: string;
      attachmentIds?: string[];
    },
  ) {
    return this.messagingService.sendOutboundMessage({
      organizationId: user.organizationId,
      conversationId: id,
      senderId: user.userId,
      senderType: SenderType.HUMAN_AGENT,
      content: body.content,
      messageType: body.messageType,
      replyToMessageId: body.replyToMessageId,
      clientTempId: body.clientTempId,
      attachmentIds: body.attachmentIds,
    });
  }

  @Post('conversations/:id/notes')
  addNote(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: { content: string; isPrivate?: boolean },
  ) {
    return this.messagingService.addInternalNote(
      user.organizationId,
      id,
      user.userId,
      body.content,
      body.isPrivate,
    );
  }

  @Post('conversations/:id/read')
  markRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.messagingService.markRead(user.organizationId, id);
  }

  @Post('messages/:messageId/retry')
  retryMessage(@CurrentUser() user: AuthUser, @Param('messageId') messageId: string) {
    return this.messagingService.retryFailedMessage(user.organizationId, messageId);
  }

  @Get('canned-responses')
  listCanned(@CurrentUser() user: AuthUser) {
    return this.messagingService.listCannedResponses(user.organizationId);
  }

  @Post('canned-responses')
  createCanned(
    @CurrentUser() user: AuthUser,
    @Body() body: { shortCode: string; title: string; content: string },
  ) {
    return this.messagingService.createCannedResponse(user.organizationId, body);
  }
}
