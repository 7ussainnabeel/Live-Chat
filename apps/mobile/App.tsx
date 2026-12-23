import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useColorScheme,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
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
import { getTheme } from './src/theme';
import { ConversationRow, InternalNoteRow, MessageRow } from './src/types';
import { LoginScreen } from './src/screens/LoginScreen';
import { QrScannerScreen } from './src/screens/QrScannerScreen';
import { InboxScreen } from './src/screens/InboxScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { CustomersScreen } from './src/screens/CustomersScreen';
import { AiScreen } from './src/screens/AiScreen';
import { MoreScreen } from './src/screens/MoreScreen';

type MainTab = 'INBOX' | 'DASHBOARD' | 'CRM' | 'AI' | 'MORE';

export default function App() {
  const scheme = useColorScheme();
  const theme = getTheme(scheme);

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
  const [refreshing, setRefreshing] = useState(false);
  const [selectedConvo, setSelectedConvo] = useState<ConversationRow | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [notes, setNotes] = useState<InternalNoteRow[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('INBOX');
  const [draft, setDraft] = useState('');
  const [copilotText, setCopilotText] = useState<string | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  const selectedConvoRef = useRef<ConversationRow | null>(null);
  selectedConvoRef.current = selectedConvo;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showScanner) {
        setShowScanner(false);
        return true;
      }
      if (selectedConvoRef.current) {
        setSelectedConvo(null);
        setMessages([]);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [showScanner]);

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

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadInbox();
    } finally {
      setRefreshing(false);
    }
  }, [loadInbox]);

  const loadConversation = useCallback(async (conv: ConversationRow) => {
    setSelectedConvo(conv);
    setCopilotText(null);
    const savedDraft = await AsyncStorage.getItem(`draft_${conv.id}`);
    setDraft(savedDraft || '');
    try {
      const data = await mobileFetch<{ messages: MessageRow[]; internalNotes?: InternalNoteRow[] }>(
        `/inbox/conversations/${conv.id}`,
      );
      setMessages(data.messages);
      setNotes(data.internalNotes || []);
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
    if (!token) {
      setIsConnected(false);
      return;
    }
    loadInbox();

    let activeSocket: Socket | null = null;
    (async () => {
      const baseUrl = await getApiBaseUrl();
      activeSocket = io(`${baseUrl}/ws`, {
        auth: { token },
        transports: ['websocket', 'polling'],
      });
      activeSocket.on('connect', () => setIsConnected(true));
      activeSocket.on('disconnect', () => setIsConnected(false));
      activeSocket.on('message:created', () => {
        loadInbox();
        if (selectedConvoRef.current) loadConversation(selectedConvoRef.current);
      });
      activeSocket.on('message:updated', () => {
        if (selectedConvoRef.current) loadConversation(selectedConvoRef.current);
      });
      activeSocket.on('conversation:created', () => loadInbox());
      activeSocket.on('conversation:updated', () => loadInbox());
      activeSocket.on('ai:copilot_suggestion', (d: { conversationId: string; suggestedText: string }) => {
        if (selectedConvoRef.current?.id === d.conversationId) {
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
  }, [token, loadInbox, loadConversation]);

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
      const nowIso = new Date().toISOString();
      await enqueueOfflineMessage({
        conversationId: selectedConvo.id,
        content: text,
        clientTempId,
        createdAt: nowIso,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: clientTempId,
          senderType: 'AGENT',
          content: text,
          isAiGenerated: false,
          createdAt: nowIso,
          pending: true,
        },
      ]);
    }
  };

  const takeOverFromAi = async () => {
    if (!selectedConvo) return;
    await mobileFetch(`/inbox/conversations/${selectedConvo.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ ownership: 'HUMAN', requiresHumanAttention: false }),
    });
    const updated = { ...selectedConvo, ownership: 'HUMAN' };
    await loadConversation(updated);
  };

  const returnToAi = async () => {
    if (!selectedConvo) return;
    await mobileFetch(`/inbox/conversations/${selectedConvo.id}/return-to-ai`, {
      method: 'POST',
      body: JSON.stringify({ continueChat: true }),
    });
    const updated = { ...selectedConvo, ownership: 'AI', requiresHumanAttention: false };
    await loadConversation(updated);
    await loadInbox();
  };

  const resolveConversation = async () => {
    if (!selectedConvo) return;
    await mobileFetch(`/inbox/conversations/${selectedConvo.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'RESOLVED' }),
    });
    setSelectedConvo({ ...selectedConvo, status: 'RESOLVED' });
    await loadInbox();
  };

  const addInternalNote = async (content: string) => {
    if (!selectedConvo) return;
    await mobileFetch(`/inbox/conversations/${selectedConvo.id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    await loadConversation(selectedConvo);
  };

  const handleLogout = async () => {
    socket?.disconnect();
    await clearTokens();
    setSelectedConvo(null);
    setToken(null);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <StatusBar
        barStyle={showScanner ? 'light-content' : theme.isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.surface}
      />

      {loading ? (
        <SafeAreaView style={[styles.splashCenter, { backgroundColor: theme.bg }]}>
          <Image source={require('./assets/icon.png')} style={styles.splashLogo} />
          <ActivityIndicator size="small" color={theme.primary} style={{ marginTop: 18 }} />
        </SafeAreaView>
      ) : showScanner ? (
        <QrScannerScreen
          theme={theme}
          hasPermission={Boolean(permission?.granted)}
          onRequestPermission={requestPermission}
          onScanned={handleQrScanned}
          onClose={() => setShowScanner(false)}
        />
      ) : !token ? (
        <LoginScreen
          theme={theme}
          serverUrl={serverUrl}
          onChangeServerUrl={setServerUrl}
          email={email}
          onChangeEmail={setEmail}
          password={password}
          onChangePassword={setPassword}
          scannedToken={scannedToken}
          pairingPassword={pairingPassword}
          onChangePairingPassword={setPairingPassword}
          onLogin={handleLogin}
          onConfirmPairing={confirmQrPairing}
          onCancelPairing={() => {
            setScannedToken(null);
            setPairingPassword('');
          }}
          onOpenScanner={() => setShowScanner(true)}
        />
      ) : selectedConvo ? (
        <ChatScreen
          theme={theme}
          conversation={selectedConvo}
          messages={messages}
          notes={notes}
          draft={draft}
          copilotText={copilotText}
          onChangeDraft={(txt) => {
            setDraft(txt);
            AsyncStorage.setItem(`draft_${selectedConvo.id}`, txt);
          }}
          onSend={sendMessage}
          onBack={() => {
            setSelectedConvo(null);
            setMessages([]);
            setNotes([]);
            loadInbox();
          }}
          onTakeOver={takeOverFromAi}
          onReturnToAi={returnToAi}
          onResolve={resolveConversation}
          onAddNote={addInternalNote}
          onUseCopilot={(text) => {
            setDraft(text);
            setCopilotText(null);
          }}
          onDismissCopilot={() => setCopilotText(null)}
        />
      ) : (
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1 }}>
            {activeTab === 'INBOX' && (
              <InboxScreen
                theme={theme}
                conversations={conversations}
                refreshing={refreshing}
                isConnected={isConnected}
                onRefresh={handleRefresh}
                onSelectConversation={loadConversation}
                onLogout={handleLogout}
              />
            )}
            {activeTab === 'DASHBOARD' && <DashboardScreen theme={theme} />}
            {activeTab === 'CRM' && <CustomersScreen theme={theme} />}
            {activeTab === 'AI' && <AiScreen theme={theme} />}
            {activeTab === 'MORE' && <MoreScreen theme={theme} onLogout={handleLogout} />}
          </View>

          <SafeAreaView style={{ backgroundColor: theme.surface }}>
            <View style={[styles.bottomBar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
              {(
                [
                  { key: 'INBOX', label: 'Inbox', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles' },
                  { key: 'DASHBOARD', label: 'Reports', icon: 'stats-chart-outline', activeIcon: 'stats-chart' },
                  { key: 'CRM', label: 'CRM', icon: 'people-outline', activeIcon: 'people' },
                  { key: 'AI', label: 'AI', icon: 'sparkles-outline', activeIcon: 'sparkles' },
                  { key: 'MORE', label: 'More', icon: 'grid-outline', activeIcon: 'grid' },
                ] as const
              ).map((t) => {
                const isActive = activeTab === t.key;
                const unreadTotal =
                  t.key === 'INBOX' ? conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0) : 0;
                return (
                  <TouchableOpacity
                    key={t.key}
                    onPress={() => setActiveTab(t.key)}
                    style={styles.bottomTab}
                    activeOpacity={0.75}
                  >
                    <View>
                      <Ionicons
                        name={isActive ? t.activeIcon : t.icon}
                        size={21}
                        color={isActive ? theme.primary : theme.textMuted}
                      />
                      {unreadTotal > 0 && (
                        <View style={[styles.badge, { backgroundColor: theme.danger }]}>
                          <Text style={styles.badgeText}>{unreadTotal > 9 ? '9+' : unreadTotal}</Text>
                        </View>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.bottomTabLabel,
                        { color: isActive ? theme.primary : theme.textMuted },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </SafeAreaView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  splashCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogo: {
    width: 84,
    height: 84,
    borderRadius: 24,
  },
  bottomBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    paddingBottom: Platform.OS === 'ios' ? 4 : 8,
  },
  bottomTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  bottomTabLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
});
