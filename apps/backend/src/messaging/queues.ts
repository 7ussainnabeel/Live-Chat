import { Queue } from 'bullmq';
import IORedis from 'ioredis';

export const QUEUE_NAMES = {
  OUTBOUND_MESSAGE: 'outbound-message',
  AI_REPLY: 'ai-reply',
  KB_INDEXING: 'kb-indexing',
} as const;

export function createRedisConnection(redisUrl?: string): IORedis | null {
  const url = redisUrl || process.env.REDIS_URL;
  if (!url || process.env.DISABLE_QUEUES === 'true') {
    return null;
  }
  return new IORedis(url, { maxRetriesPerRequest: null });
}

export function createQueue(name: string, connection: IORedis | null): Queue | null {
  if (!connection) return null;
  return new Queue(name, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 500,
      removeOnFail: 1000,
    },
  });
}
