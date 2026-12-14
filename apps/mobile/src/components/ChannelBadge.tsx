import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface ChannelMeta {
  label: string;
  color: string;
  bg: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const CHANNEL_MAP: Record<string, ChannelMeta> = {
  WAHA: {
    label: 'WhatsApp',
    color: '#16A34A',
    bg: '#DCFCE7',
    icon: 'logo-whatsapp',
  },
  WHATSAPP_CLOUD: {
    label: 'WhatsApp',
    color: '#15803D',
    bg: '#DCFCE7',
    icon: 'logo-whatsapp',
  },
  INSTAGRAM: {
    label: 'Instagram',
    color: '#E1306C',
    bg: '#FCE7F3',
    icon: 'logo-instagram',
  },
  MESSENGER: {
    label: 'Messenger',
    color: '#0084FF',
    bg: '#E0F2FE',
    icon: 'chatbubble-ellipses',
  },
  TIKTOK: {
    label: 'TikTok',
    color: '#0F172A',
    bg: '#E2E8F0',
    icon: 'logo-tiktok',
  },
  WEBCHAT: {
    label: 'Web Chat',
    color: '#4F46E5',
    bg: '#E0E7FF',
    icon: 'globe-outline',
  },
};

export function getChannelMeta(channelType: string): ChannelMeta {
  return (
    CHANNEL_MAP[channelType] || {
      label: channelType || 'Chat',
      color: '#2563EB',
      bg: '#DBEAFE',
      icon: 'chatbubbles-outline',
    }
  );
}

export function ChannelBadge({ channelType, compact = false }: { channelType: string; compact?: boolean }) {
  const meta = getChannelMeta(channelType);

  if (compact) {
    return (
      <View style={[styles.dotBadge, { backgroundColor: meta.color }]}>
        <Ionicons name={meta.icon} size={10} color="#FFFFFF" />
      </View>
    );
  }

  return (
    <View style={[styles.pill, { backgroundColor: meta.bg }]}>
      <Ionicons name={meta.icon} size={12} color={meta.color} />
      <Text style={[styles.pillText, { color: meta.color }]}>{meta.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  dotBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
