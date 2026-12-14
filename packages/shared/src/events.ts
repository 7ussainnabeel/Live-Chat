import {
  AgentPresence,
  AIOperatingMode,
  ChannelType,
  ConversationOwnership,
  ConversationPriority,
  ConversationStatus,
  DeliveryStatus,
  MessageType,
  NotificationType,
  SenderType,
} from './enums';

export const SOCKET_EVENTS = {
  // Server -> Client
  MESSAGE_CREATED: 'message:created',
  MESSAGE_UPDATED: 'message:updated',
  CONVERSATION_CREATED: 'conversation:created',
  CONVERSATION_UPDATED: 'conversation:updated',
  TYPING_START: 'typing:start',
  TYPING_STOP: 'typing:stop',
  PRESENCE_UPDATED: 'presence:updated',
  NOTIFICATION_CREATED: 'notification:created',
  AI_COPILOT_SUGGESTION: 'ai:copilot_suggestion',
  AI_HANDOVER_REQUESTED: 'ai:handover_requested',
  DEVICE_PAIRED: 'device:paired',
  DEVICE_REVOKED: 'device:revoked',
  CHANNEL_STATUS_UPDATED: 'channel:status_updated',
  SYNC_STATE: 'sync:state',

  // Client -> Server
  JOIN_ORGANIZATION: 'org:join',
  JOIN_CONVERSATION: 'conversation:join',
  LEAVE_CONVERSATION: 'conversation:leave',
  CLIENT_TYPING_START: 'client:typing_start',
  CLIENT_TYPING_STOP: 'client:typing_stop',
  CLIENT_PRESENCE_SET: 'client:presence_set',
  CLIENT_READ_CONVERSATION: 'client:read_conversation',
  CLIENT_SYNC_REQUEST: 'client:sync_request',
} as const;

export interface NormalizedMessagePayload {
  id: string;
  externalMessageId?: string | null;
  organizationId: string;
  conversationId: string;
  customerId: string;
  senderId?: string | null;
  senderType: SenderType;
  channel: ChannelType;
  content: string;
  messageType: MessageType;
  attachments: AttachmentRef[];
  createdAt: string;
  deliveryStatus: DeliveryStatus;
  readAt?: string | null;
  isAiGenerated: boolean;
  aiModelInfo?: {
    provider?: string;
    model?: string;
    agentId?: string;
    tokens?: number;
  } | null;
  replyToMessageId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AttachmentRef {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  storageKey?: string;
}

export interface ConversationSummaryPayload {
  id: string;
  organizationId: string;
  customerId: string;
  channel: ChannelType;
  channelConnectionId: string;
  status: ConversationStatus;
  ownership: ConversationOwnership;
  priority: ConversationPriority;
  aiOperatingMode?: AIOperatingMode | null;
  assignedAgentId?: string | null;
  assignedAiAgentId?: string | null;
  departmentId?: string | null;
  unreadCount: number;
  requiresHumanAttention: boolean;
  aiSummary?: string | null;
  lastMessageAt?: string | null;
  lastMessagePreview?: string | null;
  sequence: number;
}

export interface NotificationPayload {
  id: string;
  organizationId: string;
  userId?: string | null;
  type: NotificationType;
  title: string;
  body: string;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
  data?: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

export interface PresenceEventPayload {
  userId: string;
  organizationId: string;
  presence: AgentPresence;
  lastSeenAt: string;
}
