import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChannelsService } from './channels.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser, CurrentUser } from '../auth/decorators/current-user.decorator';
import { ChannelType, UserRole } from '@livechat/shared';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('channels')
export class ChannelsController {
  constructor(
    private readonly channelsService: ChannelsService,
    private readonly config: ConfigService,
  ) {}

  @Get('connections')
  listConnections(@CurrentUser() user: AuthUser) {
    return this.channelsService.listConnections(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('connections')
  createConnection(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      channelType: ChannelType;
      name: string;
      credentials: Record<string, string>;
      config?: Record<string, unknown>;
      aiOperatingMode?: string;
      defaultAiAgentId?: string;
    },
  ) {
    return this.channelsService.createConnection(user.organizationId, body);
  }

  @Post('connections/:id/test')
  testConnection(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.channelsService.testConnection(user.organizationId, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Delete('connections/:id')
  deleteConnection(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.channelsService.deleteConnection(user.organizationId, id);
  }

  @Get('waha/:id/qr')
  getWahaQr(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.channelsService.getWahaQr(user.organizationId, id);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('waha/:id/start')
  startWaha(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const publicUrl = this.config.get<string>('PUBLIC_API_URL') || 'http://localhost:3001';
    return this.channelsService.startWahaSession(user.organizationId, id, publicUrl);
  }

  @Get('widgets')
  listWidgets(@CurrentUser() user: AuthUser) {
    return this.channelsService.listWidgets(user.organizationId);
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @Post('widgets')
  createWidget(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      channelConnectionId: string;
      name: string;
      allowedDomains?: string[];
      branding?: Record<string, unknown>;
      collectVisitorInfo?: boolean;
      requireConsent?: boolean;
    },
  ) {
    return this.channelsService.createWidget(user.organizationId, body);
  }
}
