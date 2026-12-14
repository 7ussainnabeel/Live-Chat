export interface ConversationRow {
  id: string;
  channelType: string;
  ownership: string;
  status?: string;
  priority?: string;
  lastMessagePreview?: string;
  lastMessageAt?: string;
  updatedAt?: string;
  unreadCount: number;
  customer: { name: string };
}

export interface MessageRow {
  id: string;
  senderType: string;
  content: string;
  isAiGenerated: boolean;
  createdAt: string;
  pending?: boolean;
}
