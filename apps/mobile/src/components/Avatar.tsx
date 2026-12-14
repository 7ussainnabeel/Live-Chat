import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ChannelBadge } from './ChannelBadge';

const AVATAR_PALETTE = [
  '#2563EB',
  '#7C3AED',
  '#0D9488',
  '#DB2777',
  '#EA580C',
  '#4F46E5',
  '#059669',
];

function pickColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({
  name,
  size = 46,
  channelType,
}: {
  name: string;
  size?: number;
  channelType?: string;
}) {
  const bg = pickColor(name || 'User');
  const initials = getInitials(name || 'User');

  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.circle,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: bg,
          },
        ]}
      >
        <Text style={[styles.initials, { fontSize: Math.round(size * 0.36) }]}>{initials}</Text>
      </View>
      {channelType ? (
        <View style={styles.channelCorner}>
          <ChannelBadge channelType={channelType} compact />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    color: '#FFFFFF',
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  channelCorner: {
    position: 'absolute',
    right: -2,
    bottom: -2,
  },
});
