import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  User,
  Send,
  Search,
  AlertTriangle,
  CheckCircle2,
  Paperclip,
  Sparkles,
  StickyNote,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, useAppStore } from '../store/appStore';
import {
  CHANNEL_DISPLAY_NAMES,
  ChannelType,
  ConversationOwnership,
  ConversationStatus,
  SOCKET_EVENTS,
} from '@livechat/shared';

interface ConversationItem {
  id: string;
  channelType: ChannelType;
  status: ConversationStatus;
  ownership: ConversationOwnership;
  priority: string;
  unreadCount: number;
  requiresHumanAttention: boolean;
  handoverReason?: string;
  lastMessagePreview?: string;
  lastMessageAt?: string;
  aiSummary?: string;
  customer: { id: string; name: string; email?: string; phone?: string; tags: string[] };
  assignedAgent?: { id: string; firstName: string; lastName: string } | null;
  assignedAiAgent?: { id: string; name: string } | null;
  tags: Array<{ tag: { id: string; name: string; color: string } }>;
}

interface MessageReaction {
  emoji: string;
  from: string;
  fromMe: boolean;
  updatedAt?: string;
}

interface MessageItem {
  id: string;
  senderType: string;
  content: string;
  messageType: string;
  deliveryStatus: string;
  isAiGenerated: boolean;
  createdAt: string;
  metadata?: { reactions?: MessageReaction[] };
  attachments?: Array<{ id: string; fileName: string; url: string }>;
}

const CATEGORIES = [
  { id: 'all', label: 'All Conversations' },
  { id: 'mine', label: 'My Conversations' },
  { id: 'unassigned', label: 'Unassigned' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'ai', label: 'AI-Managed' },
  { id: 'human', label: 'Human-Managed' },
  { id: 'attention', label: 'Needs Attention' },
  { id: 'unread', label: 'Unread' },
  { id: 'priority', label: 'Priority' },
  { id: 'pending', label: 'Pending' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'archived', label: 'Archived' },
  { id: 'spam', label: 'Spam' },
];

export const InboxView: React.FC = () => {
  const qc = useQueryClient();
  const socket = useAppStore((s) => s.socket);
  const user = useAppStore((s) => s.user);

  const [category, setCategory] = useState('all');
  const [channelFilter, setChannelFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [copilotSuggestion, setCopilotSuggestion] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevConvoIdRef = useRef<string | null>(null);

  const { data: listData } = useQuery({
    queryKey: ['conversations', category, channelFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams();
      qs.set('category', category);
      if (channelFilter) qs.set('channel', channelFilter);
      if (search) qs.set('search', search);
      return apiFetch<{ items: ConversationItem[] }>(`/inbox/conversations?${qs.toString()}`);
    },
  });

  const { data: activeConvo } = useQuery({
    queryKey: ['conversation', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () =>
      apiFetch<
        ConversationItem & {
          messages: MessageItem[];
          internalNotes: Array<{ id: string; content: string; createdAt: string; author: { firstName: string; lastName: string } }>;
        }
      >(`/inbox/conversations/${selectedId}`),
  });

  useEffect(() => {
    if (!socket) return;
    const refresh = () => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      if (selectedId) qc.invalidateQueries({ queryKey: ['conversation', selectedId] });
    };
    const onCopilot = (data: { conversationId: string; suggestedText: string }) => {
      if (data.conversationId === selectedId) {
        setCopilotSuggestion(data.suggestedText);
      }
    };

    socket.on(SOCKET_EVENTS.MESSAGE_CREATED, refresh);
    socket.on(SOCKET_EVENTS.MESSAGE_UPDATED, refresh);
    socket.on(SOCKET_EVENTS.CONVERSATION_CREATED, refresh);
    socket.on(SOCKET_EVENTS.CONVERSATION_UPDATED, refresh);
    socket.on(SOCKET_EVENTS.AI_COPILOT_SUGGESTION, onCopilot);

    return () => {
      socket.off(SOCKET_EVENTS.MESSAGE_CREATED, refresh);
      socket.off(SOCKET_EVENTS.MESSAGE_UPDATED, refresh);
      socket.off(SOCKET_EVENTS.CONVERSATION_CREATED, refresh);
      socket.off(SOCKET_EVENTS.CONVERSATION_UPDATED, refresh);
      socket.off(SOCKET_EVENTS.AI_COPILOT_SUGGESTION, onCopilot);
    };
  }, [socket, selectedId, qc]);

  const lastMessageId = activeConvo?.messages?.[activeConvo.messages.length - 1]?.id;

  useEffect(() => {
    if (!activeConvo) return;
    const switchedConvo = prevConvoIdRef.current !== selectedId;
    prevConvoIdRef.current = selectedId;
    const raf = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: switchedConvo ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedId, activeConvo?.messages?.length, lastMessageId]);

  const selectConversation = async (id: string) => {
    setSelectedId(id);
    setCopilotSuggestion(null);
    qc.invalidateQueries({ queryKey: ['conversation', id] });
    await apiFetch(`/inbox/conversations/${id}/read`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['conversations'] });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !draft.trim() || sending) return;
    setSending(true);
    try {
      await apiFetch(`/inbox/conversations/${selectedId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: draft.trim(),
          clientTempId: crypto.randomUUID(),
        }),
      });
      setDraft('');
      setCopilotSuggestion(null);
      qc.invalidateQueries({ queryKey: ['conversation', selectedId] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } finally {
      setSending(false);
    }
  };

  const handleTakeOver = async () => {
    if (!selectedId || !user) return;
    await apiFetch(`/inbox/conversations/${selectedId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ownership: ConversationOwnership.HUMAN,
        assignedAgentId: user.id,
        requiresHumanAttention: false,
      }),
    });
    qc.invalidateQueries({ queryKey: ['conversation', selectedId] });
    qc.invalidateQueries({ queryKey: ['conversations'] });
  };

  const handleReturnToAi = async () => {
    if (!selectedId) return;
    await apiFetch(`/inbox/conversations/${selectedId}/return-to-ai`, {
      method: 'POST',
      body: JSON.stringify({ continueChat: true }),
    });
    qc.invalidateQueries({ queryKey: ['conversation', selectedId] });
    qc.invalidateQueries({ queryKey: ['conversations'] });
  };

  const handleResolve = async () => {
    if (!selectedId) return;
    await apiFetch(`/inbox/conversations/${selectedId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: ConversationStatus.RESOLVED }),
    });
    qc.invalidateQueries({ queryKey: ['conversation', selectedId] });
    qc.invalidateQueries({ queryKey: ['conversations'] });
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !noteDraft.trim()) return;
    await apiFetch(`/inbox/conversations/${selectedId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content: noteDraft.trim() }),
    });
    setNoteDraft('');
    qc.invalidateQueries({ queryKey: ['conversation', selectedId] });
  };

  const items = listData?.items || [];

  return (
    <div className="flex h-full overflow-hidden">
      {/* LEFT: Categories & Conversation List */}
      <div className="w-80 border-r border-border flex flex-col bg-card">
        <div className="p-3 border-b border-border space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search conversations..."
              className="w-full pl-8 pr-3 py-1.5 text-sm rounded-lg border border-border bg-background"
            />
          </div>
          <div className="flex gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="flex-1 px-2 py-1.5 text-xs rounded-lg border border-border bg-background"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="w-32 px-2 py-1.5 text-xs rounded-lg border border-border bg-background"
            >
              <option value="">All Channels</option>
              {Object.values(ChannelType).map((ch) => (
                <option key={ch} value={ch}>
                  {CHANNEL_DISPLAY_NAMES[ch]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border">
          {items.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">No conversations found</div>
          ) : (
            items.map((c) => (
              <button
                key={c.id}
                onClick={() => selectConversation(c.id)}
                className={`w-full text-left p-3 hover:bg-muted/50 transition ${
                  selectedId === c.id ? 'bg-muted' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-sm truncate">{c.customer.name}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">
                    {c.channelType}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground truncate mb-1.5">
                  {c.lastMessagePreview || 'No messages yet'}
                </p>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1">
                    {c.ownership === ConversationOwnership.AI ? (
                      <Bot className="w-3 h-3 text-violet-500" />
                    ) : (
                      <User className="w-3 h-3 text-emerald-500" />
                    )}
                    {c.ownership}
                  </span>
                  {c.unreadCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-primary text-primary-foreground text-[10px]">
                      {c.unreadCount}
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* CENTER: Message Thread & Composer */}
      <div className="flex-1 flex flex-col bg-background">
        {!activeConvo ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
            Select a conversation from the inbox to view messages
          </div>
        ) : (
          <>
            <div className="h-14 px-4 border-b border-border bg-card flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div>
                  <div className="font-semibold text-sm flex items-center gap-2">
                    {activeConvo.customer.name}
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted font-normal">
                      {CHANNEL_DISPLAY_NAMES[activeConvo.channelType]}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground flex items-center gap-2">
                    <span>
                      Ownership:{' '}
                      <strong className="text-foreground">{activeConvo.ownership}</strong>
                    </span>
                    {activeConvo.requiresHumanAttention && (
                      <span className="inline-flex items-center gap-1 text-amber-600 font-medium">
                        <AlertTriangle className="w-3 h-3" /> Attention Requested
                        {activeConvo.handoverReason ? `: ${activeConvo.handoverReason}` : ''}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {activeConvo.ownership !== ConversationOwnership.HUMAN ? (
                  <button
                    onClick={handleTakeOver}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-medium hover:opacity-90"
                  >
                    Take Over from AI
                  </button>
                ) : (
                  <button
                    onClick={handleReturnToAi}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-medium hover:opacity-90 inline-flex items-center gap-1"
                  >
                    <Bot className="w-3.5 h-3.5" /> Give AI Control
                  </button>
                )}
                <button
                  onClick={handleResolve}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Resolve
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeConvo.messages.map((msg) => {
                const isCustomer = msg.senderType === 'CUSTOMER';
                const reactions = msg.metadata?.reactions || [];
                const reactionCounts = reactions.reduce<Record<string, number>>((acc, r) => {
                  if (r.emoji) acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                  return acc;
                }, {});
                const reactionEntries = Object.entries(reactionCounts);
                return (
                  <div key={msg.id} className={`flex flex-col ${isCustomer ? 'items-start' : 'items-end'}`}>
                    <div
                      className={`max-w-[70%] rounded-2xl px-4 py-2.5 text-sm ${
                        isCustomer
                          ? 'bg-card border border-border'
                          : msg.isAiGenerated
                          ? 'bg-violet-600 text-white'
                          : 'bg-primary text-primary-foreground'
                      }`}
                    >
                      {msg.isAiGenerated && (
                        <div className="text-[10px] opacity-80 mb-1 flex items-center gap-1">
                          <Bot className="w-3 h-3" /> AI Assistant
                        </div>
                      )}
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      <div className="text-[10px] opacity-70 mt-1 flex items-center justify-end gap-2">
                        <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                        <span>{msg.deliveryStatus}</span>
                        {msg.deliveryStatus === 'FAILED' && (
                          <button
                            onClick={() =>
                              apiFetch(`/inbox/messages/${msg.id}/retry`, { method: 'POST' })
                            }
                            className="underline inline-flex items-center gap-0.5"
                          >
                            <RefreshCw className="w-2.5 h-2.5" /> Retry
                          </button>
                        )}
                      </div>
                    </div>
                    {reactionEntries.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1 px-1">
                        {reactionEntries.map(([emoji, count]) => (
                          <span
                            key={emoji}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-card border border-border text-xs shadow-sm"
                          >
                            <span>{emoji}</span>
                            {count > 1 && <span className="text-[10px] text-muted-foreground">{count}</span>}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {copilotSuggestion && (
              <div className="mx-4 mb-2 p-3 rounded-xl bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 flex items-start justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-1 mb-1">
                    <Sparkles className="w-3.5 h-3.5" /> AI Copilot Suggestion
                  </div>
                  <p>{copilotSuggestion}</p>
                </div>
                <button
                  onClick={() => {
                    setDraft(copilotSuggestion);
                    setCopilotSuggestion(null);
                  }}
                  className="px-2.5 py-1 rounded-md bg-violet-600 text-white text-xs shrink-0"
                >
                  Use Reply
                </button>
              </div>
            )}

            <form onSubmit={handleSend} className="p-3 border-t border-border bg-card flex items-center gap-2">
              <button
                type="button"
                title="Attach file"
                className="p-2 rounded-lg hover:bg-muted text-muted-foreground"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type a reply to the customer..."
                className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" /> Send
              </button>
            </form>
          </>
        )}
      </div>

      {/* RIGHT: Customer Details & Internal Notes */}
      {activeConvo && (
        <div className="w-72 border-l border-border bg-card flex flex-col overflow-y-auto p-4 space-y-5">
          <div>
            <h3 className="text-xs font-semibold uppercase text-muted-foreground mb-2">
              Customer Profile
            </h3>
            <div className="text-sm font-medium">{activeConvo.customer.name}</div>
            {activeConvo.customer.email && (
              <div className="text-xs text-muted-foreground">{activeConvo.customer.email}</div>
            )}
            {activeConvo.customer.phone && (
              <div className="text-xs text-muted-foreground">{activeConvo.customer.phone}</div>
            )}
          </div>

          {activeConvo.aiSummary && (
            <div className="p-3 rounded-lg bg-muted text-xs">
              <div className="font-semibold mb-1">AI Summary</div>
              <p className="text-muted-foreground">{activeConvo.aiSummary}</p>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold uppercase text-muted-foreground mb-2 flex items-center gap-1">
              <StickyNote className="w-3.5 h-3.5" /> Internal Notes
            </h3>
            <div className="space-y-2 mb-3">
              {activeConvo.internalNotes.map((n) => (
                <div key={n.id} className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-xs">
                  <div className="font-medium mb-0.5">
                    {n.author.firstName} {n.author.lastName}
                  </div>
                  <p>{n.content}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddNote} className="space-y-2">
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Add private note..."
                rows={2}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted"
              >
                Save Note
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
