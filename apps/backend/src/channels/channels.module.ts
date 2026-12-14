import { Module } from '@nestjs/common';
import { ChannelsController } from './channels.controller';
import { WebhooksController } from './webhooks.controller';
import { WidgetController } from './widget.controller';
import { ChannelsService } from './channels.service';
import { WahaConnector } from './connectors/waha.connector';
import { WhatsAppCloudConnector } from './connectors/whatsapp-cloud.connector';
import { MetaSocialConnector } from './connectors/meta-social.connector';
import { TikTokConnector } from './connectors/tiktok.connector';

@Module({
  controllers: [ChannelsController, WebhooksController, WidgetController],
  providers: [
    ChannelsService,
    WahaConnector,
    WhatsAppCloudConnector,
    MetaSocialConnector,
    TikTokConnector,
  ],
  exports: [ChannelsService],
})
export class ChannelsModule {}
