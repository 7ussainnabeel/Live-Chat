import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'omnichat_access_token';
const REFRESH_KEY = 'omnichat_refresh_token';
const DEVICE_KEY = 'omnichat_device_id';
const API_URL_KEY = 'omnichat_api_url';
const OFFLINE_QUEUE_KEY = 'omnichat_offline_queue';

export interface QueuedOutboundMessage {
  conversationId: string;
  content: string;
  clientTempId: string;
  createdAt: string;
}

export async function getApiBaseUrl(): Promise<string> {
  return (await AsyncStorage.getItem(API_URL_KEY)) || 'http://localhost:3001';
}

export async function setApiBaseUrl(url: string) {
  await AsyncStorage.setItem(API_URL_KEY, url.replace(/\/$/, ''));
}

export async function saveTokens(accessToken: string, refreshToken: string, deviceId?: string) {
  await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
  await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
  if (deviceId) await SecureStore.setItemAsync(DEVICE_KEY, deviceId);
}

export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function clearTokens() {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_KEY);
  await SecureStore.deleteItemAsync(DEVICE_KEY);
}

export async function mobileFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}/api${path}`, { ...init, headers });
  if (!res.ok) {
    throw new Error((await res.text()) || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function enqueueOfflineMessage(item: QueuedOutboundMessage) {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  const queue: QueuedOutboundMessage[] = raw ? JSON.parse(raw) : [];
  queue.push(item);
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export async function flushOfflineQueue(): Promise<number> {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  const queue: QueuedOutboundMessage[] = raw ? JSON.parse(raw) : [];
  if (queue.length === 0) return 0;

  const remaining: QueuedOutboundMessage[] = [];
  let sentCount = 0;

  for (const item of queue) {
    try {
      await mobileFetch(`/inbox/conversations/${item.conversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: item.content,
          clientTempId: item.clientTempId,
        }),
      });
      sentCount++;
    } catch {
      remaining.push(item);
    }
  }

  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  return sentCount;
}
