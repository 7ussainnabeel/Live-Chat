import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileFetch } from '../services/api';
import { ThemeColors, cardShadow } from '../theme';

interface OverviewResponse {
  general: {
    totalConversations: number;
    activeConversations: number;
    unassignedConversations: number;
    resolvedConversations: number;
    unreadConversations: number;
    totalCustomers: number;
    connectedChannels: number;
    onlineAgents: number;
  };
  ai: {
    aiOwnedConversations: number;
    aiEscalations: number;
    totalAiRequests: number;
    totalTokens: number;
    estimatedCostUsd: number;
    avgLatencyMs: number;
  };
  human: {
    humanOwnedConversations: number;
  };
  channels: Array<{ channel: string; conversations: number }>;
}

export function DashboardScreen({ theme }: { theme: ThemeColors }) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await mobileFetch<OverviewResponse>('/analytics/overview');
      setData(res);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const g = data?.general;
  const ai = data?.ai;

  const kpis: Array<{ label: string; value: string | number; icon: keyof typeof Ionicons.glyphMap; color: string }> = [
    { label: 'Total Chats', value: g?.totalConversations ?? 0, icon: 'chatbubbles-outline', color: theme.primary },
    { label: 'Active', value: g?.activeConversations ?? 0, icon: 'pulse-outline', color: theme.success },
    { label: 'Resolved', value: g?.resolvedConversations ?? 0, icon: 'checkmark-circle-outline', color: theme.success },
    { label: 'Customers', value: g?.totalCustomers ?? 0, icon: 'people-outline', color: theme.primary },
    { label: 'AI Managed', value: ai?.aiOwnedConversations ?? 0, icon: 'sparkles-outline', color: theme.ai },
    { label: 'Human Owned', value: data?.human?.humanOwnedConversations ?? 0, icon: 'person-outline', color: theme.warning },
    { label: 'AI Escalations', value: ai?.aiEscalations ?? 0, icon: 'warning-outline', color: theme.danger },
    { label: 'Avg AI Latency', value: `${ai?.avgLatencyMs ?? 0}ms`, icon: 'speedometer-outline', color: theme.ai },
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
      <View style={[styles.header, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <Text style={[styles.title, { color: theme.text }]}>Dashboard & Reports</Text>
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>Live workspace performance</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
      >
        <View style={styles.grid}>
          {kpis.map((k) => (
            <View
              key={k.label}
              style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <View style={styles.cardTop}>
                <Text style={[styles.cardLabel, { color: theme.textMuted }]}>{k.label}</Text>
                <Ionicons name={k.icon} size={18} color={k.color} />
              </View>
              <Text style={[styles.cardValue, { color: theme.text }]}>{k.value}</Text>
            </View>
          ))}
        </View>

        <View style={[styles.sectionCard, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Channel Breakdown</Text>
          {(data?.channels || []).length === 0 ? (
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>No channel activity yet.</Text>
          ) : (
            data?.channels.map((ch) => (
              <View key={ch.channel} style={[styles.channelRow, { borderBottomColor: theme.border }]}>
                <Text style={[styles.channelName, { color: theme.text }]}>{ch.channel}</Text>
                <Text style={[styles.channelCount, { color: theme.primary }]}>{ch.conversations}</Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 20, fontWeight: '700' },
  subtitle: { fontSize: 12, marginTop: 2 },
  content: { padding: 14, gap: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    width: '48.5%',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardLabel: { fontSize: 12, fontWeight: '600' },
  cardValue: { fontSize: 22, fontWeight: '700' },
  sectionCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  emptyText: { fontSize: 13 },
  channelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  channelName: { fontSize: 14, fontWeight: '600' },
  channelCount: { fontSize: 14, fontWeight: '700' },
});
