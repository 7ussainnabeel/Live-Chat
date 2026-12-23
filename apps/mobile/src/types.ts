export interface ConversationRow {
  id: string;
  channelType: string;
  ownership: string;
  status?: string;
  priority?: string;
  requiresHumanAttention?: boolean;
  handoverReason?: string;
  lastMessagePreview?: string;
  lastMessageAt?: string;
  updatedAt?: string;
  unreadCount: number;
  customer: {
    id?: string;
    name: string;
    phone?: string;
    email?: string;
    tags?: string[];
  };
}

export interface MessageRow {
  id: string;
  senderType: string;
  content: string;
  isAiGenerated: boolean;
  createdAt: string;
  pending?: boolean;
  metadata?: {
    reactions?: Array<{ emoji: string; from: string; fromMe: boolean; updatedAt?: string }>;
  };
}

export interface InternalNoteRow {
  id: string;
  content: string;
  createdAt: string;
  author?: { firstName: string; lastName: string };
}

export interface CustomerRow {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  tags: string[];
  _count?: { conversations: number };
}

export interface AiProviderRow {
  id: string;
  name: string;
  providerType: string;
  isDefault: boolean;
  models: Array<{ id: string; modelName: string; displayName: string }>;
}

export interface AiAgentRow {
  id: string;
  name: string;
  operatingMode: string;
  systemInstructions: string;
  listingsWebsiteUrl?: string | null;
  provider: { id: string; name: string };
  model: { id: string; displayName: string };
}

export interface PropertyRow {
  id: string;
  title: string;
  propertyType: string;
  purpose: string;
  location: string;
  price: number;
  currency: string;
  bedrooms?: number | null;
  status: string;
}

export interface KnowledgeBaseRow {
  id: string;
  name: string;
  description?: string | null;
  _count?: { documents: number };
}

export interface ChannelConnectionRow {
  id: string;
  channelType: string;
  name: string;
  status: string;
  lastError?: string | null;
}

export interface DeviceRow {
  id: string;
  name: string;
  deviceType: string;
  lastActiveAt: string;
  isRevoked: boolean;
}

export interface OrgSettingsRow {
  companyName: string;
  logoUrl?: string | null;
  primaryColor?: string;
  accentColor?: string;
  emergencyAiShutdown: boolean;
}
