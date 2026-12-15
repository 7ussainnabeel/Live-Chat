import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';
import { SOCKET_EVENTS } from '@livechat/shared';

export interface AuthUserState {
  id: string;
  organizationId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
}

interface AppStore {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUserState | null;
  darkMode: boolean;
  isOnline: boolean;
  socket: Socket | null;
  activeNav:
    | 'dashboard'
    | 'inbox'
    | 'ai-agents'
    | 'knowledge'
    | 'customers'
    | 'teams'
    | 'reports'
    | 'integrations'
    | 'branding'
    | 'settings';
  setAuth: (data: { accessToken: string; refreshToken: string; user: AuthUserState }) => void;
  logout: () => void;
  toggleDarkMode: () => void;
  setActiveNav: (nav: AppStore['activeNav']) => void;
  setOnline: (online: boolean) => void;
  connectSocket: () => void;
  disconnectSocket: () => void;
}

const API_BASE =
  (typeof window !== 'undefined' && (window as unknown as { __API_URL__?: string }).__API_URL__) ||
  import.meta.env.VITE_API_URL ||
  '';

export const useAppStore = create<AppStore>((set, get) => ({
  accessToken: localStorage.getItem('lc_access_token'),
  refreshToken: localStorage.getItem('lc_refresh_token'),
  user: JSON.parse(localStorage.getItem('lc_user') || 'null'),
  darkMode: localStorage.getItem('lc_dark') === 'true',
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  socket: null,
  activeNav: 'inbox',

  setAuth: ({ accessToken, refreshToken, user }) => {
    localStorage.setItem('lc_access_token', accessToken);
    localStorage.setItem('lc_refresh_token', refreshToken);
    localStorage.setItem('lc_user', JSON.stringify(user));
    set({ accessToken, refreshToken, user });
    get().connectSocket();
  },

  logout: () => {
    get().disconnectSocket();
    localStorage.removeItem('lc_access_token');
    localStorage.removeItem('lc_refresh_token');
    localStorage.removeItem('lc_user');
    set({ accessToken: null, refreshToken: null, user: null });
  },

  toggleDarkMode: () => {
    const next = !get().darkMode;
    localStorage.setItem('lc_dark', String(next));
    document.documentElement.classList.toggle('dark', next);
    set({ darkMode: next });
  },

  setActiveNav: (activeNav) => set({ activeNav }),
  setOnline: (isOnline) => set({ isOnline }),

  connectSocket: () => {
    const token = get().accessToken;
    if (!token || get().socket) return;
    const socket = io(`${API_BASE}/ws`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
    });
    socket.on('connect', () => {
      socket.emit(SOCKET_EVENTS.CLIENT_SYNC_REQUEST, { sinceSequence: 0 });
    });
    set({ socket });
  },

  disconnectSocket: () => {
    const sock = get().socket;
    if (sock) {
      sock.disconnect();
      set({ socket: null });
    }
  },
}));

export async function apiFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const token = useAppStore.getState().accessToken;
  const headers = new Headers(init?.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}/api${path}`, { ...init, headers });
  if (res.status === 401) {
    useAppStore.getState().logout();
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `HTTP ${res.status}`);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}
