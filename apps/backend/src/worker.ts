import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';
import { AppModule } from './app.module';
import { ChannelsService } from './channels/channels.service';
import { AiOrchestratorService } from './ai/ai-orchestrator.service';
import { createRedisConnection, QUEUE_NAMES } from './messaging/queues';

async function bootstrapWorker() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const channelsService = app.get(ChannelsService);
  const aiOrchestrator = app.get(AiOrchestratorService);
  const connection = createRedisConnection();

  if (!connection) {
    console.warn('REDIS_URL not configured — worker exiting');
    await app.close();
    return;
  }

  new Worker(
    QUEUE_NAMES.OUTBOUND_MESSAGE,
    async (job) => {
      const { messageId } = job.data as { messageId: string };
      await channelsService.dispatchOutboundMessage(messageId);
    },
    { connection, concurrency: 10 },
  );

  new Worker(
    QUEUE_NAMES.AI_REPLY,
    async (job) => {
      const { conversationId, messageId } = job.data as {
        conversationId: string;
        messageId: string;
      };
      await aiOrchestrator.handleInboundMessage(conversationId, messageId);
    },
    { connection, concurrency: 5 },
  );

  console.log('BullMQ workers started for outbound-message and ai-reply');
}

bootstrapWorker();
