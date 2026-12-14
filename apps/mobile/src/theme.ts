import { Platform } from 'react-native';

export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  primarySoft: string;
  primaryText: string;
  accentAi: string;
  accentAiSoft: string;
  success: string;
  warning: string;
  danger: string;
  dangerSoft: string;
  customerBubble: string;
  agentBubble: string;
  aiBubble: string;
  isDark: boolean;
}

export const lightTheme: ThemeColors = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  border: '#E2E8F0',
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#94A3B8',
  primary: '#2563EB',
  primarySoft: '#EFF6FF',
  primaryText: '#FFFFFF',
  accentAi: '#7C3AED',
  accentAiSoft: '#F3E8FF',
  success: '#16A34A',
  warning: '#D97706',
  danger: '#EF4444',
  dangerSoft: '#FEF2F2',
  customerBubble: '#FFFFFF',
  agentBubble: '#2563EB',
  aiBubble: '#4F46E5',
  isDark: false,
};

export const darkTheme: ThemeColors = {
  bg: '#090D16',
  surface: '#111827',
  surfaceElevated: '#1E293B',
  surfaceMuted: '#1F2937',
  border: '#1F2937',
  text: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#64748B',
  primary: '#3B82F6',
  primarySoft: '#1E3A8A',
  primaryText: '#FFFFFF',
  accentAi: '#A78BFA',
  accentAiSoft: '#2E1065',
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#F87171',
  dangerSoft: '#450A0A',
  customerBubble: '#1E293B',
  agentBubble: '#2563EB',
  aiBubble: '#4F46E5',
  isDark: true,
};

export function getTheme(scheme: 'light' | 'dark' | null | undefined): ThemeColors {
  return scheme === 'dark' ? darkTheme : lightTheme;
}

export const cardShadow = Platform.select({
  ios: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  android: {
    elevation: 2,
  },
  default: {},
});
