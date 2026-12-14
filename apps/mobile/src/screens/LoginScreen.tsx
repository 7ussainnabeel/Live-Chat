import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors, cardShadow } from '../theme';

interface LoginScreenProps {
  theme: ThemeColors;
  serverUrl: string;
  onChangeServerUrl: (url: string) => void;
  email: string;
  onChangeEmail: (val: string) => void;
  password: string;
  onChangePassword: (val: string) => void;
  scannedToken: string | null;
  pairingPassword: string;
  onChangePairingPassword: (val: string) => void;
  onLogin: () => Promise<void>;
  onConfirmPairing: () => Promise<void>;
  onCancelPairing: () => void;
  onOpenScanner: () => void;
}

export function LoginScreen({
  theme,
  serverUrl,
  onChangeServerUrl,
  email,
  onChangeEmail,
  password,
  onChangePassword,
  scannedToken,
  pairingPassword,
  onChangePairingPassword,
  onLogin,
  onConfirmPairing,
  onCancelPairing,
  onOpenScanner,
}: LoginScreenProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [showServerInput, setShowServerInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handlePrimaryPress = async () => {
    setSubmitting(true);
    try {
      if (scannedToken) {
        await onConfirmPairing();
      } else {
        await onLogin();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: theme.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandBlock}>
          <View style={[styles.logoFrame, cardShadow]}>
            <Image source={require('../../assets/icon.png')} style={styles.logoImage} />
          </View>
          <Text style={[styles.brandTitle, { color: theme.text }]}>OmniChat AI</Text>
          <Text style={[styles.brandSubtitle, { color: theme.textSecondary }]}>
            Unified omnichannel inbox for your support & AI team
          </Text>
        </View>

        <View
          style={[
            styles.card,
            cardShadow,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          {scannedToken ? (
            <>
              <View style={[styles.pairingBanner, { backgroundColor: theme.primarySoft }]}>
                <Ionicons name="qr-code-outline" size={20} color={theme.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pairingTitle, { color: theme.primary }]}>
                    Device Pairing Ready
                  </Text>
                  <Text style={[styles.pairingSub, { color: theme.textSecondary }]}>
                    Enter your account password to link this mobile device.
                  </Text>
                </View>
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Account Password</Text>
              <View
                style={[
                  styles.inputWrap,
                  { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                ]}
              >
                <Ionicons name="lock-closed-outline" size={18} color={theme.textMuted} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  secureTextEntry={!showPassword}
                  value={pairingPassword}
                  onChangeText={onChangePairingPassword}
                  placeholder="Enter password"
                  placeholderTextColor={theme.textMuted}
                  autoFocus
                />
                <TouchableOpacity onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={18}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
                onPress={handlePrimaryPress}
                disabled={submitting || !pairingPassword}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Approve & Link Device</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity style={styles.textBtn} onPress={onCancelPairing}>
                <Text style={[styles.textBtnLabel, { color: theme.textSecondary }]}>
                  Back to Sign In
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Work Email</Text>
              <View
                style={[
                  styles.inputWrap,
                  { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                ]}
              >
                <Ionicons name="mail-outline" size={18} color={theme.textMuted} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  value={email}
                  onChangeText={onChangeEmail}
                  placeholder="agent@company.com"
                  placeholderTextColor={theme.textMuted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoComplete="email"
                />
              </View>

              <Text style={[styles.label, { color: theme.textSecondary }]}>Password</Text>
              <View
                style={[
                  styles.inputWrap,
                  { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                ]}
              >
                <Ionicons name="lock-closed-outline" size={18} color={theme.textMuted} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={onChangePassword}
                  placeholder="••••••••"
                  placeholderTextColor={theme.textMuted}
                  autoComplete="password"
                />
                <TouchableOpacity onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={18}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  {
                    backgroundColor: theme.primary,
                    opacity: submitting || !email.trim() || !password ? 0.65 : 1,
                  },
                ]}
                onPress={handlePrimaryPress}
                disabled={submitting || !email.trim() || !password}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Sign In</Text>
                )}
              </TouchableOpacity>

              <View style={styles.dividerRow}>
                <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
                <Text style={[styles.dividerText, { color: theme.textMuted }]}>OR</Text>
                <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
              </View>

              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  { borderColor: theme.border, backgroundColor: theme.surfaceMuted },
                ]}
                onPress={onOpenScanner}
                activeOpacity={0.8}
              >
                <Ionicons name="qr-code-outline" size={18} color={theme.primary} />
                <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                  Pair Existing Device via QR
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        <TouchableOpacity
          style={styles.serverToggle}
          onPress={() => setShowServerInput((v) => !v)}
          activeOpacity={0.7}
        >
          <Ionicons name="server-outline" size={14} color={theme.textMuted} />
          <Text style={[styles.serverToggleText, { color: theme.textMuted }]} numberOfLines={1}>
            Server: {serverUrl}
          </Text>
          <Ionicons
            name={showServerInput ? 'chevron-up' : 'chevron-down'}
            size={14}
            color={theme.textMuted}
          />
        </TouchableOpacity>

        {showServerInput && (
          <View
            style={[
              styles.serverBox,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.label, { color: theme.textSecondary }]}>Backend Server URL</Text>
            <View
              style={[
                styles.inputWrap,
                { backgroundColor: theme.surfaceMuted, borderColor: theme.border, marginBottom: 0 },
              ]}
            >
              <Ionicons name="link-outline" size={18} color={theme.textMuted} />
              <TextInput
                style={[styles.input, { color: theme.text }]}
                value={serverUrl}
                onChangeText={onChangeServerUrl}
                placeholder="https://chat.yourdomain.com"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 32,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoFrame: {
    width: 78,
    height: 78,
    borderRadius: 22,
    overflow: 'hidden',
    marginBottom: 14,
  },
  logoImage: {
    width: 78,
    height: 78,
  },
  brandTitle: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  brandSubtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
    maxWidth: 280,
  },
  card: {
    borderRadius: 20,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 14,
  },
  input: {
    flex: 1,
    fontSize: 15,
    height: '100%',
  },
  primaryBtn: {
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  dividerText: {
    fontSize: 11,
    fontWeight: '700',
  },
  secondaryBtn: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  pairingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
  },
  pairingTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  pairingSub: {
    fontSize: 12,
    marginTop: 2,
  },
  textBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 4,
  },
  textBtnLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 18,
    paddingVertical: 6,
  },
  serverToggleText: {
    fontSize: 12,
    maxWidth: 250,
  },
  serverBox: {
    marginTop: 10,
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
