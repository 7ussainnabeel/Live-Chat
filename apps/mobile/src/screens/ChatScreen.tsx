import React, { useRef } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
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
import { ConversationRow, MessageRow } from '../types';

interface ChatScreenProps {
  theme: ThemeColors;
  conversation: ConversationRow;
  messages: MessageRow[];
  draft: string;
  copilotText: string | null;
  onChangeDraft: (text: string) => void;
  onSend: () => void;
  onBack: () => void;
  onTakeOver: () => void;
  onReturnToAi: () => void;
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
  draft,
  copilotText,
  onChangeDraft,
  onSend,
  onBack,
  onTakeOver,
  onReturnToAi,
  onUseCopilot,
  onDismissCopilot,
}: ChatScreenProps) {
  const listRef = useRef<FlatList<MessageRow>>(null);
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
      </View>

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
});
