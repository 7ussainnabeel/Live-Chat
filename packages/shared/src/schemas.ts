import { z } from 'zod';
import {
  AIOperatingMode,
  ChannelType,
  ConversationOwnership,
  ConversationPriority,
  ConversationStatus,
  MessageType,
} from './enums';

export const sendMessageSchema = z.object({
  content: z.string().max(10000).default(''),
  messageType: z.nativeEnum(MessageType).default(MessageType.TEXT),
  replyToMessageId: z.string().uuid().optional(),
  clientTempId: z.string().max(128).optional(),
  attachmentIds: z.array(z.string().uuid()).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const updateConversationSchema = z.object({
  status: z.nativeEnum(ConversationStatus).optional(),
  ownership: z.nativeEnum(ConversationOwnership).optional(),
  priority: z.nativeEnum(ConversationPriority).optional(),
  aiOperatingMode: z.nativeEnum(AIOperatingMode).nullable().optional(),
  assignedAgentId: z.string().uuid().nullable().optional(),
  assignedAiAgentId: z.string().uuid().nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  requiresHumanAttention: z.boolean().optional(),
  tags: z.array(z.string().min(1).max(64)).optional(),
  customFields: z.record(z.unknown()).optional(),
});

export const createCustomerSchema = z.object({
  name: z.string().min(1).max(200),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(40).optional(),
  country: z.string().max(80).optional(),
  avatarUrl: z.string().url().optional(),
  tags: z.array(z.string()).optional(),
  customFields: z.record(z.unknown()).optional(),
});

export const normalizePhone = (phone?: string | null): string | null => {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, '');
  return cleaned.length >= 6 ? cleaned : null;
};

export const CHANNEL_DISPLAY_NAMES: Record<ChannelType, string> = {
  [ChannelType.WAHA]: 'WhatsApp (WAHA)',
  [ChannelType.WHATSAPP_CLOUD]: 'WhatsApp Cloud API',
  [ChannelType.INSTAGRAM]: 'Instagram DM',
  [ChannelType.FACEBOOK]: 'Facebook Messenger',
  [ChannelType.TIKTOK]: 'TikTok Messaging',
  [ChannelType.WEB_WIDGET]: 'Website Live Chat',
};
