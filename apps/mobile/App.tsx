import React, { useEffect, useState, useCallback } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io, Socket } from 'socket.io-client';
import {
  clearTokens,
  enqueueOfflineMessage,
  flushOfflineQueue,
  getAccessToken,
  getApiBaseUrl,
  mobileFetch,
  saveTokens,
  setApiBaseUrl,
} from './src/services/api';

interface ConversationRow {
  id: string;
  channelType: string;
  ownership: string;
  lastMessagePreview?: string;
  unreadCount: number;
  customer: { name: string };
}

interface MessageRow {
  id: string;
  senderType: string;
  content: string;
  isAiGenerated: boolean;
  createdAt: string;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverUrl, setServerUrl] = useState('http://localhost:3001');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // QR Pairing state
  const [showScanner, setShowScanner] = useState(false);
  const [scannedToken, setScannedToken] = useState<string | null>(null);
  const [pairingPassword, setPairingPassword] = useState('');
  const [permission, requestPermission] = useCameraPermissions();

  // Inbox & Chat state
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [selectedConvo, setSelectedConvo] = useState<ConversationRow | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [draft, setDraft] = useState('');
  const [copilotText, setCopilotText] = useState<string | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);

  const loadInbox = useCallback(async () => {
    try {
      const res = await mobileFetch<{ items: ConversationRow[] }>('/inbox/conversations');
      setConversations(res.items);
      await AsyncStorage.setItem('cached_inbox', JSON.stringify(res.items));
      await flushOfflineQueue();
    } catch {
      const cached = await AsyncStorage.getItem('cached_inbox');
      if (cached) setConversations(JSON.parse(cached));
    }
  }, []);

  const loadConversation = useCallback(async (conv: ConversationRow) => {
    setSelectedConvo(conv);
    setCopilotText(null);
    const savedDraft = await AsyncStorage.getItem(`draft_${conv.id}`);
    setDraft(savedDraft || '');
    try {
      const data = await mobileFetch<{ messages: MessageRow[] }>(`/inbox/conversations/${conv.id}`);
      setMessages(data.messages);
      await mobileFetch(`/inbox/conversations/${conv.id}/read`, { method: 'POST' });
    } catch {
      // Offline fallback keeps currently loaded messages
    }
  }, []);

  useEffect(() => {
    (async () => {
      const url = await getApiBaseUrl();
      setServerUrl(url);
      const existing = await getAccessToken();
      if (existing) {
        const hasBio = await LocalAuthentication.hasHardwareAsync();
        if (hasBio) {
          const auth = await LocalAuthentication.authenticateAsync({
            promptMessage: 'Unlock OmniChat AI',
          });
          if (auth.success) {
            setToken(existing);
          }
        } else {
          setToken(existing);
        }
      }
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    if (!token) return;
    loadInbox();

    let activeSocket: Socket | null = null;
    (async () => {
      const baseUrl = await getApiBaseUrl();
      activeSocket = io(`${baseUrl}/ws`, {
        auth: { token },
        transports: ['websocket', 'polling'],
      });
      activeSocket.on('message:created', () => {
        loadInbox();
        if (selectedConvo) loadConversation(selectedConvo);
      });
      activeSocket.on('conversation:updated', () => loadInbox());
      activeSocket.on('ai:copilot_suggestion', (d: { conversationId: string; suggestedText: string }) => {
        if (selectedConvo?.id === d.conversationId) {
          setCopilotText(d.suggestedText);
        }
      });
      setSocket(activeSocket);

      // Register push token
      try {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status === 'granted') {
          const pushData = await Notifications.getExpoPushTokenAsync();
          const devices = await mobileFetch<Array<{ id: string }>>('/devices');
          if (devices[0]) {
            await mobileFetch(`/devices/${devices[0].id}/push-token`, {
              method: 'POST',
              body: JSON.stringify({ pushToken: pushData.data }),
            });
          }
        }
      } catch {
        // Push token optional in simulator
      }
    })();

    return () => {
      activeSocket?.disconnect();
    };
  }, [token, loadInbox, loadConversation, selectedConvo]);

  const handleLogin = async () => {
    try {
      await setApiBaseUrl(serverUrl);
      const res = await mobileFetch<{ accessToken: string; refreshToken: string; deviceId: string }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            deviceName: `${Platform.OS.toUpperCase()} Mobile`,
            deviceType: Platform.OS === 'ios' ? 'MOBILE_IOS' : 'MOBILE_ANDROID',
          }),
        },
      );
      await saveTokens(res.accessToken, res.refreshToken, res.deviceId);
      setToken(res.accessToken);
    } catch (err) {
      Alert.alert('Login Failed', (err as Error).message);
    }
  };

  const handleQrScanned = ({ data }: { data: string }) => {
    try {
      const parsed = JSON.parse(data) as { type?: string; token?: string };
      if (parsed.type === 'LIVECHAT_DEVICE_PAIRING' && parsed.token) {
        setScannedToken(parsed.token);
        setShowScanner(false);
      }
    } catch {
      Alert.alert('Invalid QR', 'Please scan a valid OmniChat pairing QR code.');
    }
  };

  const confirmQrPairing = async () => {
    if (!scannedToken || !pairingPassword) return;
    try {
      await setApiBaseUrl(serverUrl);
      const res = await mobileFetch<{ accessToken: string; refreshToken: string; deviceId: string }>(
        '/devices/pairing/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            token: scannedToken,
            password: pairingPassword,
            deviceName: `${Platform.OS.toUpperCase()} Paired Device`,
            deviceType: Platform.OS === 'ios' ? 'MOBILE_IOS' : 'MOBILE_ANDROID',
          }),
        },
      );
      await saveTokens(res.accessToken, res.refreshToken, res.deviceId);
      setScannedToken(null);
      setPairingPassword('');
      setToken(res.accessToken);
    } catch (err) {
      Alert.alert('Pairing Failed', (err as Error).message);
    }
  };

  const sendMessage = async () => {
    if (!selectedConvo || !draft.trim()) return;
    const text = draft.trim();
    const clientTempId = `mob_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    setDraft('');
    await AsyncStorage.removeItem(`draft_${selectedConvo.id}`);

    try {
      await mobileFetch(`/inbox/conversations/${selectedConvo.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text, clientTempId }),
      });
      await loadConversation(selectedConvo);
    } catch {
      await enqueueOfflineMessage({
        conversationId: selectedConvo.id,
        content: text,
        clientTempId,
        createdAt: new Date().toISOString(),
      });
      Alert.alert('Offline', 'Message queued and will sync automatically when online.');
    }
  };

  const takeOverFromAi = async () => {
    if (!selectedConvo) return;
    await mobileFetch(`/inbox/conversations/${selectedConvo.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ownership: 'HUMAN', requiresHumanAttention: false }),
    });
    await loadConversation(selectedConvo);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color="#2563EB" />
      </SafeAreaView>
    );
  }

  if (showScanner) {
    if (!permission?.granted) {
      return (
        <SafeAreaView style={styles.center}>
          <Text style={styles.title}>Camera Permission Required</Text>
          <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission}>
            <Text style={styles.btnText}>Grant Camera Access</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setShowScanner(false)} style={{ marginTop: 12 }}>
            <Text style={styles.link}>Cancel</Text>
          </TouchableOpacity>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleQrScanned}
        />
        <TouchableOpacity style={styles.cancelScanBtn} onPress={() => setShowScanner(false)}>
          <Text style={styles.btnText}>Cancel</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (!token) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.title}>OmniChat AI Mobile</Text>
        <TextInput
          style={styles.input}
          value={serverUrl}
          onChangeText={setServerUrl}
          placeholder="Backend URL (https://...)"
          autoCapitalize="none"
        />

        {scannedToken ? (
          <View style={styles.card}>
            <Text style={styles.subtitle}>Confirm Device Pairing</Text>
            <TextInput
              style={styles.input}
              secureTextEntry
              value={pairingPassword}
              onChangeText={setPairingPassword}
              placeholder="Enter your account password"
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={confirmQrPairing}>
              <Text style={styles.btnText}>Approve & Link Device</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              autoCapitalize="none"
            />
            <TextInput
              style={styles.input}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleLogin}>
              <Text style={styles.btnText}>Sign In</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => setShowScanner(true)}>
              <Text style={styles.secondaryBtnText}>Link Existing Device (Scan QR)</Text>
            </TouchableOpacity>
          </>
        )}
      </SafeAreaView>
    );
  }

  if (selectedConvo) {
    return (
      <SafeAreaView style={styles.flex}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setSelectedConvo(null)}>
            <Text style={styles.link}>← Inbox</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{selectedConvo.customer.name}</Text>
          {selectedConvo.ownership !== 'HUMAN' && (
            <TouchableOpacity onPress={takeOverFromAi} style={styles.takeoverBtn}>
              <Text style={{ color: '#fff', fontSize: 11, fontWeight: '600' }}>Take Over</Text>
            </TouchableOpacity>
          )}
        </View>

        <FlatList
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 12 }}
          renderItem={({ item }) => (
            <View
              style={[
                styles.msgBubble,
                item.senderType === 'CUSTOMER' ? styles.customerBubble : styles.agentBubble,
              ]}
            >
              {item.isAiGenerated && <Text style={styles.aiTag}>AI Assistant</Text>}
              <Text style={item.senderType === 'CUSTOMER' ? { color: '#0f172a' } : { color: '#fff' }}>
                {item.content}
              </Text>
            </View>
          )}
        />

        {copilotText && (
          <View style={styles.copilotBox}>
            <Text style={{ fontSize: 12, fontWeight: '600', marginBottom: 4 }}>AI Copilot Suggestion</Text>
            <Text style={{ fontSize: 12 }}>{copilotText}</Text>
            <TouchableOpacity
              onPress={() => {
                setDraft(copilotText);
                setCopilotText(null);
              }}
              style={{ marginTop: 6 }}
            >
              <Text style={styles.link}>Use Suggestion</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.composer}>
          <TextInput
            style={styles.composerInput}
            value={draft}
            onChangeText={(txt) => {
              setDraft(txt);
              AsyncStorage.setItem(`draft_${selectedConvo.id}`, txt);
            }}
            placeholder="Reply..."
          />
          <TouchableOpacity style={styles.sendBtn} onPress={sendMessage}>
            <Text style={styles.btnText}>Send</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.flex}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Unified Inbox</Text>
        <TouchableOpacity
          onPress={async () => {
            socket?.disconnect();
            await clearTokens();
            setToken(null);
          }}
        >
          <Text style={{ color: '#ef4444', fontWeight: '600' }}>Logout</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={conversations}
        keyExtractor={(c) => c.id}
        onRefresh={loadInbox}
        refreshing={false}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.convoRow} onPress={() => loadConversation(item)}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', fontSize: 15 }}>{item.customer.name}</Text>
              <Text style={{ fontSize: 11, color: '#2563EB' }}>{item.channelType}</Text>
            </View>
            <Text numberOfLines={1} style={{ color: '#64748b', marginTop: 4 }}>
              {item.lastMessagePreview || 'No messages yet'}
            </Text>
            <Text style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
              Owner: {item.ownership} {item.unreadCount > 0 ? `• ${item.unreadCount} unread` : ''}
            </Text>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#f8fafc' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#f8fafc' },
  title: { fontSize: 24, fontWeight: '800', marginBottom: 20, color: '#0f172a' },
  subtitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  card: { backgroundColor: '#fff', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  primaryBtn: { backgroundColor: '#2563EB', padding: 14, borderRadius: 10, alignItems: 'center', marginBottom: 10 },
  secondaryBtn: { borderWidth: 1, borderColor: '#2563EB', padding: 14, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700' },
  secondaryBtnText: { color: '#2563EB', fontWeight: '700' },
  link: { color: '#2563EB', fontWeight: '600' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 14,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  convoRow: { padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  msgBubble: { padding: 10, borderRadius: 12, marginBottom: 8, maxWidth: '80%' },
  customerBubble: { alignSelf: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  agentBubble: { alignSelf: 'flex-end', backgroundColor: '#2563EB' },
  aiTag: { fontSize: 10, color: '#e0e7ff', marginBottom: 2 },
  composer: { flexDirection: 'row', padding: 10, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0' },
  composerInput: { flex: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, marginRight: 8 },
  sendBtn: { backgroundColor: '#2563EB', paddingHorizontal: 16, justifyContent: 'center', borderRadius: 8 },
  takeoverBtn: { backgroundColor: '#f59e0b', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  copilotBox: { margin: 10, padding: 10, backgroundColor: '#ede9fe', borderRadius: 10 },
  cancelScanBtn: { position: 'absolute', bottom: 40, alignSelf: 'center', backgroundColor: '#0f172a', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 99 },
});
