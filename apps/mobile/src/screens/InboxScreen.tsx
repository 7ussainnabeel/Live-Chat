import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  RefreshControl,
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
import { ThemeColors } from '../theme';
import { ConversationRow } from '../types';

type FilterKey = 'ALL' | 'UNREAD' | 'AI' | 'HUMAN' | 'ATTENTION' | 'RESOLVED';

interface InboxScreenProps {
  theme: ThemeColors;
  conversations: ConversationRow[];
  refreshing: boolean;
  isConnected: boolean;
  onRefresh: () => void;
  onSelectConversation: (conv: ConversationRow) => void;
  onLogout: () => void;
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return '';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function InboxScreen({
  theme,
  conversations,
  refreshing,
  isConnected,
  onRefresh,
  onSelectConversation,
  onLogout,
}: InboxScreenProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('ALL');

  const totalUnread = useMemo(
    () => conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [conversations],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'UNREAD' && c.unreadCount <= 0) return false;
      if (filter === 'AI' && c.ownership !== 'AI') return false;
      if (filter === 'HUMAN' && c.ownership !== 'HUMAN') return false;
      if (filter === 'ATTENTION' && !c.requiresHumanAttention && c.ownership !== 'PENDING_HANDOVER') return false;
      if (filter === 'RESOLVED' && c.status !== 'RESOLVED') return false;
      if (!q) return true;
      return (
        c.customer.name.toLowerCase().includes(q) ||
        (c.lastMessagePreview || '').toLowerCase().includes(q) ||
        c.channelType.toLowerCase().includes(q)
      );
    });
  }, [conversations, filter, query]);

  const filters: { key: FilterKey; label: string }[] = [
    { key: 'ALL', label: `All (${conversations.length})` },
    { key: 'UNREAD', label: `Unread${totalUnread > 0 ? ` (${totalUnread})` : ''}` },
    { key: 'ATTENTION', label: 'Attention' },
    { key: 'AI', label: 'AI Managed' },
    { key: 'HUMAN', label: 'Human' },
    { key: 'RESOLVED', label: 'Resolved' },
  ];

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
      {/* Top App Bar */}
      <View style={[styles.topBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={styles.topLeft}>
          <Image source={require('../../assets/icon.png')} style={styles.miniLogo} />
          <View>
            <Text style={[styles.screenTitle, { color: theme.text }]}>Inbox</Text>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: isConnected ? theme.success : theme.warning },
                ]}
              />
              <Text style={[styles.statusText, { color: theme.textMuted }]}>
                {isConnected ? 'Live sync active' : 'Reconnecting…'}
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.iconBtn, { backgroundColor: theme.dangerSoft }]}
          onPress={onLogout}
          activeOpacity={0.75}
          accessibilityLabel="Sign out"
        >
          <Ionicons name="log-out-outline" size={19} color={theme.danger} />
        </TouchableOpacity>
      </View>

      {/* Search & Filter Header */}
      <View style={[styles.controlsWrap, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.searchBox, { backgroundColor: theme.surfaceMuted }]}>
          <Ionicons name="search-outline" size={17} color={theme.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: theme.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search customers or messages..."
            placeholderTextColor={theme.textMuted}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={theme.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {filters.map((f) => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.primary : theme.surfaceMuted,
                  },
                ]}
                onPress={() => setFilter(f.key)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? '#FFFFFF' : theme.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Conversation List */}
      <FlatList
        data={filtered}
        keyExtractor={(c) => c.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
          />
        }
        contentContainerStyle={filtered.length === 0 ? styles.emptyContainer : undefined}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.surfaceMuted }]}>
              <Ionicons name="chatbubbles-outline" size={32} color={theme.textMuted} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>No conversations</Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              {query
                ? 'Try clearing your search or switching filters.'
                : 'New customer messages across your channels will appear here in real time.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const channelMeta = getChannelMeta(item.channelType);
          const timestamp = formatRelativeTime(item.lastMessageAt || item.updatedAt);
          const isUnread = item.unreadCount > 0;
          const isAi = item.ownership !== 'HUMAN';

          return (
            <TouchableOpacity
              style={[
                styles.row,
                {
                  backgroundColor: isUnread
                    ? theme.isDark
                      ? '#172033'
                      : '#F8FAFF'
                    : theme.surface,
                  borderBottomColor: theme.border,
                },
              ]}
              onPress={() => onSelectConversation(item)}
              activeOpacity={0.7}
            >
              <Avatar name={item.customer.name} size={48} channelType={item.channelType} />

              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Text
                    style={[
                      styles.customerName,
                      { color: theme.text, fontWeight: isUnread ? '800' : '600' },
                    ]}
                    numberOfLines={1}
                  >
                    {item.customer.name}
                  </Text>
                  {timestamp ? (
                    <Text
                      style={[
                        styles.timeText,
                        { color: isUnread ? theme.primary : theme.textMuted },
                      ]}
                    >
                      {timestamp}
                    </Text>
                  ) : null}
                </View>

                <Text
                  numberOfLines={1}
                  style={[
                    styles.previewText,
                    {
                      color: isUnread ? theme.text : theme.textSecondary,
                      fontWeight: isUnread ? '600' : '400',
                    },
                  ]}
                >
                  {item.lastMessagePreview || 'No messages yet'}
                </Text>

                <View style={styles.metaRow}>
                  <View
                    style={[
                      styles.ownerTag,
                      {
                        backgroundColor: isAi ? theme.accentAiSoft : theme.surfaceMuted,
                      },
                    ]}
                  >
                    <Ionicons
                      name={isAi ? 'sparkles' : 'person-outline'}
                      size={10}
                      color={isAi ? theme.accentAi : theme.textSecondary}
                    />
                    <Text
                      style={[
                        styles.ownerTagText,
                        { color: isAi ? theme.accentAi : theme.textSecondary },
                      ]}
                    >
                      {isAi ? 'AI Agent' : 'Human'}
                    </Text>
                  </View>

                  <Text style={[styles.channelLabel, { color: theme.textMuted }]}>
                    {channelMeta.label}
                  </Text>

                  <View style={{ flex: 1 }} />

                  {isUnread && (
                    <View style={[styles.unreadBadge, { backgroundColor: theme.primary }]}>
                      <Text style={styles.unreadBadgeText}>
                        {item.unreadCount > 99 ? '99+' : item.unreadCount}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  miniLogo: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '500',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsWrap: {
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    height: '100%',
  },
  filterRow: {
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 8,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowBody: {
    flex: 1,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  customerName: {
    fontSize: 15,
    flex: 1,
  },
  timeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  previewText: {
    fontSize: 13.5,
    marginTop: 3,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 7,
  },
  ownerTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ownerTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  channelLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
  },
});
