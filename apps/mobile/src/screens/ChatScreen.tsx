import React, { useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../components/Avatar';
import { getChannelMeta } from '../components/ChannelBadge';
import { ThemeColors, cardShadow } from '../theme';
import { ConversationRow, InternalNoteRow, MessageRow } from '../types';

interface ChatScreenProps {
  theme: ThemeColors;
  conversation: ConversationRow;
  messages: MessageRow[];
  notes: InternalNoteRow[];
  draft: string;
  copilotText: string | null;
  onChangeDraft: (text: string) => void;
  onSend: () => void;
  onBack: () => void;
  onTakeOver: () => void;
  onReturnToAi: () => void;
  onResolve: () => void;
  onAddNote: (content: string) => Promise<void>;
  onUseCopilot: (text: string) => void;
  onDismissCopilot: () => void;
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function ChatScreen({
  theme,
  conversation,
  messages,
  notes,
  draft,
  copilotText,
  onChangeDraft,
  onSend,
  onBack,
  onTakeOver,
  onReturnToAi,
  onResolve,
  onAddNote,
  onUseCopilot,
  onDismissCopilot,
}: ChatScreenProps) {
  const listRef = useRef<FlatList<MessageRow>>(null);
  const [subTab, setSubTab] = useState<'CHAT' | 'INFO'>('CHAT');
  const [noteDraft, setNoteDraft] = useState('');
  const channelMeta = getChannelMeta(conversation.channelType);
  const canSend = draft.trim().length > 0;

  return (
    <SafeAreaView
      style={[
        styles.flex,
        {
          backgroundColor: theme.bg,
          paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0,
        },
      ]}
    >
      {/* Native Chat Header */}
      <View
        style={[
          styles.header,
          { backgroundColor: theme.surface, borderBottomColor: theme.border },
        ]}
      >
        <TouchableOpacity
          onPress={onBack}
          style={styles.backBtn}
          hitSlop={10}
          activeOpacity={0.7}
        >
          <Ionicons
            name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'}
            size={24}
            color={theme.primary}
          />
        </TouchableOpacity>

        <Avatar
          name={conversation.customer.name}
          size={38}
          channelType={conversation.channelType}
        />

        <View style={styles.headerInfo}>
          <Text style={[styles.headerName, { color: theme.text }]} numberOfLines={1}>
            {conversation.customer.name}
          </Text>
          <Text style={[styles.headerSub, { color: theme.textMuted }]} numberOfLines={1}>
            {channelMeta.label} • {conversation.ownership === 'HUMAN' ? 'Human' : 'AI Managed'}
          </Text>
        </View>

        {conversation.ownership !== 'HUMAN' ? (
          <TouchableOpacity
            onPress={onTakeOver}
            style={[styles.takeoverBtn, { backgroundColor: theme.warning }]}
            activeOpacity={0.85}
          >
            <Ionicons name="hand-left-outline" size={13} color="#FFFFFF" />
            <Text style={styles.takeoverText}>Take Over</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={onReturnToAi}
            style={[styles.takeoverBtn, { backgroundColor: theme.ai }]}
            activeOpacity={0.85}
          >
            <Ionicons name="sparkles-outline" size={13} color="#FFFFFF" />
            <Text style={styles.takeoverText}>Give AI</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={onResolve}
          style={[styles.iconActionBtn, { backgroundColor: theme.surfaceMuted }]}
          activeOpacity={0.8}
        >
          <Ionicons name="checkmark-done-outline" size={16} color={theme.success} />
        </TouchableOpacity>
      </View>

      {/* Sub-tabs: Chat vs Profile & Notes */}
      <View style={[styles.subTabBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => setSubTab('CHAT')}
          style={[styles.subTabBtn, subTab === 'CHAT' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
        >
          <Text style={[styles.subTabText, { color: subTab === 'CHAT' ? theme.primary : theme.textMuted }]}>
            Messages ({messages.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('INFO')}
          style={[styles.subTabBtn, subTab === 'INFO' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
        >
          <Text style={[styles.subTabText, { color: subTab === 'INFO' ? theme.primary : theme.textMuted }]}>
            Profile & Notes ({notes.length})
          </Text>
        </TouchableOpacity>
      </View>

      {(conversation.requiresHumanAttention || conversation.handoverReason) && (
        <View style={[styles.attentionBanner, { backgroundColor: theme.warningSoft }]}>
          <Ionicons name="warning-outline" size={15} color={theme.warning} />
          <Text style={[styles.attentionText, { color: theme.warning }]} numberOfLines={2}>
            {conversation.handoverReason || 'Human attention requested'}
          </Text>
        </View>
      )}

      {subTab === 'INFO' ? (
        <ScrollView style={styles.flex} contentContainerStyle={styles.infoScroll}>
          <View style={[styles.infoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.infoSectionTitle, { color: theme.text }]}>Customer Profile</Text>
            <Text style={[styles.infoRow, { color: theme.textMuted }]}>Name: {conversation.customer.name}</Text>
            {conversation.customer.phone && (
              <Text style={[styles.infoRow, { color: theme.textMuted }]}>Phone: {conversation.customer.phone}</Text>
            )}
            {conversation.customer.email && (
              <Text style={[styles.infoRow, { color: theme.textMuted }]}>Email: {conversation.customer.email}</Text>
            )}
            <Text style={[styles.infoRow, { color: theme.textMuted }]}>
              Status: {conversation.status || 'OPEN'} • Ownership: {conversation.ownership}
            </Text>
          </View>

          <View style={[styles.infoCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.infoSectionTitle, { color: theme.text }]}>Internal Notes</Text>
            <View style={styles.noteInputRow}>
              <TextInput
                value={noteDraft}
                onChangeText={setNoteDraft}
                placeholder="Add private internal note..."
                placeholderTextColor={theme.textMuted}
                style={[styles.noteInput, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity
                onPress={async () => {
                  const txt = noteDraft.trim();
                  if (!txt) return;
                  setNoteDraft('');
                  await onAddNote(txt);
                }}
                style={[styles.noteSaveBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={styles.noteSaveText}>Save</Text>
              </TouchableOpacity>
            </View>
            {notes.length === 0 ? (
              <Text style={[styles.infoRow, { color: theme.textMuted }]}>No internal notes yet.</Text>
            ) : (
              notes.map((n) => (
                <View key={n.id} style={[styles.noteItem, { backgroundColor: theme.surfaceMuted }]}>
                  <Text style={[styles.noteContent, { color: theme.text }]}>{n.content}</Text>
                  <Text style={[styles.noteMeta, { color: theme.textMuted }]}>
                    {n.author ? `${n.author.firstName} ${n.author.lastName} • ` : ''}
                    {formatMessageTime(n.createdAt)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      ) : (
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        {/* Message Timeline */}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.listContent}
          onLayout={() => listRef.current?.scrollToEnd({ animated: false })}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={[styles.emptyText, { color: theme.textMuted }]}>
                No messages in this conversation yet.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isCustomer = item.senderType === 'CUSTOMER';
            const bubbleBg = isCustomer
              ? theme.customerBubble
              : item.isAiGenerated
                ? theme.aiBubble
                : theme.agentBubble;

            return (
              <View
                style={[
                  styles.bubbleWrap,
                  isCustomer ? styles.alignLeft : styles.alignRight,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    {
                      backgroundColor: bubbleBg,
                      borderColor: isCustomer ? theme.border : 'transparent',
                      borderWidth: isCustomer ? StyleSheet.hairlineWidth : 0,
                      borderBottomLeftRadius: isCustomer ? 6 : 18,
                      borderBottomRightRadius: isCustomer ? 18 : 6,
                    },
                    isCustomer ? cardShadow : undefined,
                  ]}
                >
                  {item.isAiGenerated && (
                    <View style={styles.aiHeader}>
                      <Ionicons name="sparkles" size={11} color="#E0E7FF" />
                      <Text style={styles.aiTag}>AI Assistant</Text>
                    </View>
                  )}

                  <Text
                    style={[
                      styles.msgText,
                      { color: isCustomer ? theme.text : '#FFFFFF' },
                    ]}
                  >
                    {item.content}
                  </Text>

                  <View style={styles.msgFooter}>
                    <Text
                      style={[
                        styles.msgTime,
                        { color: isCustomer ? theme.textMuted : 'rgba(255,255,255,0.75)' },
                      ]}
                    >
                      {item.pending ? 'Queued offline' : formatMessageTime(item.createdAt)}
                    </Text>
                  </View>
                </View>
                {(() => {
                  const reactions = item.metadata?.reactions || [];
                  const counts = reactions.reduce<Record<string, number>>((acc, r) => {
                    if (r.emoji) acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                    return acc;
                  }, {});
                  const entries = Object.entries(counts);
                  if (!entries.length) return null;
                  return (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                      {entries.map(([emoji, count]) => (
                        <View
                          key={emoji}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 999,
                            backgroundColor: theme.surface,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: theme.border,
                          }}
                        >
                          <Text style={{ fontSize: 12 }}>{emoji}</Text>
                          {count > 1 ? (
                            <Text style={{ fontSize: 10, color: theme.textMuted, marginLeft: 3 }}>
                              {count}
                            </Text>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  );
                })()}
              </View>
            );
          }}
        />

        {/* AI Copilot Banner */}
        {copilotText ? (
          <View
            style={[
              styles.copilotCard,
              cardShadow,
              {
                backgroundColor: theme.accentAiSoft,
                borderColor: theme.accentAi,
              },
            ]}
          >
            <View style={styles.copilotTop}>
              <View style={styles.copilotTitleRow}>
                <Ionicons name="sparkles" size={14} color={theme.accentAi} />
                <Text style={[styles.copilotTitle, { color: theme.accentAi }]}>
                  AI Copilot Suggestion
                </Text>
              </View>
              <TouchableOpacity onPress={onDismissCopilot} hitSlop={8}>
                <Ionicons name="close" size={16} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.copilotBody, { color: theme.text }]} numberOfLines={3}>
              {copilotText}
            </Text>
            <TouchableOpacity
              style={[styles.copilotUseBtn, { backgroundColor: theme.accentAi }]}
              onPress={() => onUseCopilot(copilotText)}
              activeOpacity={0.85}
            >
              <Text style={styles.copilotUseText}>Insert Reply</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Native Composer */}
        <View
          style={[
            styles.composer,
            { backgroundColor: theme.surface, borderTopColor: theme.border },
          ]}
        >
          <TextInput
            style={[
              styles.composerInput,
              {
                backgroundColor: theme.surfaceMuted,
                color: theme.text,
              },
            ]}
            value={draft}
            onChangeText={onChangeDraft}
            placeholder="Write a reply..."
            placeholderTextColor={theme.textMuted}
            multiline
            maxLength={4000}
          />
          <TouchableOpacity
            style={[
              styles.sendBtn,
              {
                backgroundColor: canSend ? theme.primary : theme.surfaceMuted,
              },
            ]}
            onPress={onSend}
            disabled={!canSend}
            activeOpacity={0.8}
          >
            <Ionicons
              name="arrow-up"
              size={20}
              color={canSend ? '#FFFFFF' : theme.textMuted}
            />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  backBtn: {
    padding: 4,
  },
  headerInfo: {
    flex: 1,
  },
  headerName: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 12,
    marginTop: 1,
  },
  takeoverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  takeoverText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingVertical: 16,
    flexGrow: 1,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 14,
  },
  bubbleWrap: {
    marginBottom: 10,
    maxWidth: '82%',
  },
  alignLeft: {
    alignSelf: 'flex-start',
  },
  alignRight: {
    alignSelf: 'flex-end',
  },
  bubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  aiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  aiTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E0E7FF',
  },
  msgText: {
    fontSize: 15,
    lineHeight: 21,
  },
  msgFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  msgTime: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  copilotCard: {
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copilotTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  copilotTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  copilotTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  copilotBody: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  copilotUseBtn: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  copilotUseText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  composerInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 10 : 8,
    paddingBottom: Platform.OS === 'ios' ? 10 : 8,
    fontSize: 15,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  subTabBar: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subTabBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
  },
  subTabText: {
    fontSize: 13,
    fontWeight: '600',
  },
  attentionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  attentionText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  infoScroll: {
    padding: 14,
    gap: 12,
  },
  infoCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  infoSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  infoRow: {
    fontSize: 13,
  },
  noteInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  noteInput: {
    flex: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  noteSaveBtn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  noteSaveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  noteItem: {
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  noteContent: {
    fontSize: 13,
  },
  noteMeta: {
    fontSize: 11,
  },
});
