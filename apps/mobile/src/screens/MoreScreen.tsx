import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileFetch } from '../services/api';
import { ThemeColors, cardShadow } from '../theme';
import { ChannelConnectionRow, DeviceRow, OrgSettingsRow } from '../types';

type MoreTab = 'CHANNELS' | 'TEAMS' | 'SETTINGS';

interface StaffRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role?: { name: string };
}

export function MoreScreen({
  theme,
  onLogout,
}: {
  theme: ThemeColors;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<MoreTab>('CHANNELS');
  const [refreshing, setRefreshing] = useState(false);

  const [connections, setConnections] = useState<ChannelConnectionRow[]>([]);
  const [wahaQr, setWahaQr] = useState<string | null>(null);
  const [wahaMsg, setWahaMsg] = useState<string | null>(null);

  const [cType, setCType] = useState('WAHA');
  const [cName, setCName] = useState('');
  const [cServerUrl, setCServerUrl] = useState('http://waha:3000');
  const [cSession, setCSession] = useState('default');
  const [cApiKey, setCApiKey] = useState('');

  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [settings, setSettings] = useState<OrgSettingsRow | null>(null);
  const [brandName, setBrandName] = useState('');

  const load = useCallback(async () => {
    try {
      const [conns, users, devs, org] = await Promise.all([
        mobileFetch<ChannelConnectionRow[]>('/channels/connections'),
        mobileFetch<StaffRow[]>('/org/users'),
        mobileFetch<DeviceRow[]>('/devices'),
        mobileFetch<OrgSettingsRow>('/org/settings'),
      ]);
      setConnections(conns || []);
      setStaff(users || []);
      setDevices(devs || []);
      setSettings(org);
      setBrandName(org?.companyName || 'OmniChat AI');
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

  const addChannel = async () => {
    if (!cName.trim()) return;
    try {
      const conn = await mobileFetch<{ id: string }>('/channels/connections', {
        method: 'POST',
        body: JSON.stringify({
          channelType: cType,
          name: cName.trim(),
          credentials: { serverUrl: cServerUrl.trim(), apiKey: cApiKey.trim(), accessToken: cApiKey.trim() },
          config: { sessionName: cSession.trim() || 'default' },
        }),
      });
      if (cType === 'WEB_WIDGET') {
        await mobileFetch('/channels/widgets', {
          method: 'POST',
          body: JSON.stringify({ channelConnectionId: conn.id, name: cName.trim() }),
        });
      }
      setCName('');
      setCApiKey('');
      load();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  };

  const fetchWahaQr = async (id: string) => {
    setWahaMsg(null);
    try {
      const res = await mobileFetch<{ qrBase64?: string; status: string; message?: string }>(
        `/channels/waha/${id}/qr`,
      );
      setWahaQr(res.qrBase64 || null);
      if (!res.qrBase64) setWahaMsg(res.message || `Status: ${res.status}`);
    } catch (err) {
      setWahaQr(null);
      setWahaMsg((err as Error).message);
    }
  };

  const deleteChannel = (id: string, name: string) => {
    Alert.alert('Delete Channel', `Delete "${name}" and its conversations?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await mobileFetch(`/channels/connections/${id}`, { method: 'DELETE' });
          load();
        },
      },
    ]);
  };

  const toggleShutdown = async (next: boolean) => {
    await mobileFetch('/org/settings', {
      method: 'PATCH',
      body: JSON.stringify({ emergencyAiShutdown: next }),
    });
    load();
  };

  const saveBranding = async () => {
    await mobileFetch('/org/settings', {
      method: 'PATCH',
      body: JSON.stringify({ companyName: brandName.trim() || 'OmniChat AI' }),
    });
    Alert.alert('Saved', 'Workspace branding updated.');
    load();
  };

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
        <Text style={[styles.title, { color: theme.text }]}>Workspace</Text>
        <TouchableOpacity
          onPress={onLogout}
          style={[styles.logoutBtn, { backgroundColor: theme.dangerSoft }]}
        >
          <Ionicons name="log-out-outline" size={17} color={theme.danger} />
          <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.tabBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        {(
          [
            { key: 'CHANNELS', label: `Channels (${connections.length})` },
            { key: 'TEAMS', label: `Team (${staff.length})` },
            { key: 'SETTINGS', label: 'Settings' },
          ] as const
        ).map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[
                styles.tabPill,
                { backgroundColor: active ? theme.primary : theme.surfaceMuted },
              ]}
            >
              <Text style={[styles.tabText, { color: active ? '#FFFFFF' : theme.text }]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
      >
        {tab === 'CHANNELS' && (
          <>
            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Add Channel Connection</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {['WAHA', 'WHATSAPP_CLOUD', 'INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'WEB_WIDGET'].map((t) => (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setCType(t)}
                    style={[
                      styles.chip,
                      { backgroundColor: cType === t ? theme.primary : theme.surfaceMuted },
                    ]}
                  >
                    <Text style={{ color: cType === t ? '#FFFFFF' : theme.text, fontSize: 11, fontWeight: '600' }}>
                      {t}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TextInput
                value={cName}
                onChangeText={setCName}
                placeholder="Connection Name"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              {cType === 'WAHA' && (
                <>
                  <TextInput
                    value={cServerUrl}
                    onChangeText={setCServerUrl}
                    placeholder="WAHA URL (http://waha:3000)"
                    placeholderTextColor={theme.textMuted}
                    autoCapitalize="none"
                    style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
                  />
                  <TextInput
                    value={cSession}
                    onChangeText={setCSession}
                    placeholder="Session (default)"
                    placeholderTextColor={theme.textMuted}
                    autoCapitalize="none"
                    style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
                  />
                </>
              )}
              {cType !== 'WEB_WIDGET' && (
                <TextInput
                  value={cApiKey}
                  onChangeText={setCApiKey}
                  placeholder="API Key / Access Token"
                  placeholderTextColor={theme.textMuted}
                  secureTextEntry
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
                />
              )}
              <TouchableOpacity onPress={addChannel} style={[styles.btn, { backgroundColor: theme.primary }]}>
                <Text style={styles.btnText}>Connect Channel</Text>
              </TouchableOpacity>
            </View>

            {(wahaQr || wahaMsg) && (
              <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>WAHA WhatsApp QR</Text>
                {wahaQr ? (
                  <Image source={{ uri: wahaQr }} style={{ width: 200, height: 200, borderRadius: 12, backgroundColor: '#FFF' }} />
                ) : (
                  <Text style={{ color: theme.textMuted, fontSize: 13 }}>{wahaMsg}</Text>
                )}
                <TouchableOpacity onPress={() => { setWahaQr(null); setWahaMsg(null); }}>
                  <Text style={{ color: theme.primary, fontSize: 13, fontWeight: '600' }}>Close</Text>
                </TouchableOpacity>
              </View>
            )}

            {connections.map((c) => (
              <View key={c.id} style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.itemName, { color: theme.text }]}>{c.name}</Text>
                    <Text style={[styles.itemSub, { color: theme.textMuted }]}>{c.channelType} • {c.status}</Text>
                  </View>
                  <TouchableOpacity onPress={() => deleteChannel(c.id, c.name)}>
                    <Ionicons name="trash-outline" size={18} color={theme.danger} />
                  </TouchableOpacity>
                </View>
                {c.lastError && c.status === 'ERROR' && (
                  <Text style={{ color: theme.danger, fontSize: 11 }}>{c.lastError}</Text>
                )}
                <View style={styles.chipRow}>
                  <TouchableOpacity
                    onPress={async () => {
                      await mobileFetch(`/channels/connections/${c.id}/test`, { method: 'POST' });
                      load();
                    }}
                    style={[styles.smallBtn, { borderColor: theme.border }]}
                  >
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>Test</Text>
                  </TouchableOpacity>
                  {c.channelType === 'WAHA' && (
                    <TouchableOpacity
                      onPress={() => fetchWahaQr(c.id)}
                      style={[styles.smallBtn, { borderColor: theme.border }]}
                    >
                      <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>Show QR</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ))}
          </>
        )}

        {tab === 'TEAMS' && (
          <>
            {staff.map((u) => (
              <View key={u.id} style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text style={[styles.itemName, { color: theme.text }]}>
                  {u.firstName} {u.lastName}
                </Text>
                <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                  {u.email} • {u.role?.name || 'AGENT'}
                </Text>
              </View>
            ))}
          </>
        )}

        {tab === 'SETTINGS' && (
          <>
            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.itemName, { color: theme.danger }]}>Emergency AI Shutdown</Text>
                  <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                    Pause all automatic AI responses across the workspace.
                  </Text>
                </View>
                <Switch
                  value={Boolean(settings?.emergencyAiShutdown)}
                  onValueChange={toggleShutdown}
                  trackColor={{ true: theme.danger, false: theme.border }}
                />
              </View>
            </View>

            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Workspace Branding</Text>
              <TextInput
                value={brandName}
                onChangeText={setBrandName}
                placeholder="Company / Brand Name"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity onPress={saveBranding} style={[styles.btn, { backgroundColor: theme.primary }]}>
                <Text style={styles.btnText}>Save Brand Name</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Paired Devices ({devices.length})</Text>
              {devices.map((d) => (
                <View key={d.id} style={[styles.rowBetween, { paddingVertical: 6 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>{d.name}</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>{d.deviceType}</Text>
                  </View>
                  {d.isRevoked ? (
                    <Text style={{ color: theme.danger, fontSize: 12 }}>Revoked</Text>
                  ) : (
                    <TouchableOpacity
                      onPress={async () => {
                        await mobileFetch(`/devices/${d.id}`, { method: 'DELETE' });
                        load();
                      }}
                    >
                      <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>Revoke</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 20, fontWeight: '700' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabPill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18 },
  tabText: { fontSize: 13, fontWeight: '600' },
  content: { padding: 14, gap: 12 },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  input: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  btn: { borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemName: { fontSize: 15, fontWeight: '700' },
  itemSub: { fontSize: 12 },
  smallBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
});
