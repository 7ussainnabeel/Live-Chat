import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileFetch } from '../services/api';
import { ThemeColors, cardShadow } from '../theme';
import { AiAgentRow, AiProviderRow, KnowledgeBaseRow, PropertyRow } from '../types';

type AiTab = 'AGENTS' | 'PROVIDERS' | 'PROPERTIES' | 'KB';

const PROVIDER_TYPES = ['OPENAI', 'GEMINI', 'ANTHROPIC', 'OPENROUTER', 'OLLAMA'] as const;
const PROVIDER_MODELS: Record<string, string[]> = {
  OPENAI: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  GEMINI: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  ANTHROPIC: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'],
  OPENROUTER: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet', 'google/gemini-2.5-flash'],
  OLLAMA: ['llama3.2', 'llama3.1', 'qwen2.5'],
};

const DEFAULT_MODELS: Record<string, string> = {
  OPENAI: 'gpt-4o-mini',
  GEMINI: 'gemini-2.5-flash',
  ANTHROPIC: 'claude-sonnet-4-20250514',
  OPENROUTER: 'openai/gpt-4o-mini',
  OLLAMA: 'llama3.2',
};

export function AiScreen({ theme }: { theme: ThemeColors }) {
  const [tab, setTab] = useState<AiTab>('AGENTS');
  const [refreshing, setRefreshing] = useState(false);

  const [providers, setProviders] = useState<AiProviderRow[]>([]);
  const [agents, setAgents] = useState<AiAgentRow[]>([]);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [kbs, setKbs] = useState<KnowledgeBaseRow[]>([]);
  const [testResults, setTestResults] = useState<Record<string, string>>({});

  // Provider form
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<string>('GEMINI');
  const [pModel, setPModel] = useState('gemini-2.5-flash');
  const [pKey, setPKey] = useState('');

  // Agent form
  const [aName, setAName] = useState('');
  const [aListingsUrl, setAListingsUrl] = useState('');
  const [aPrompt, setAPrompt] = useState('You are a helpful customer support assistant.');

  // Property form
  const [propTitle, setPropTitle] = useState('');
  const [propLocation, setPropLocation] = useState('');
  const [propPrice, setPropPrice] = useState('');
  const [propPurpose, setPropPurpose] = useState<'SALE' | 'RENT'>('SALE');
  const [importUrl, setImportUrl] = useState('');
  const [importEmail, setImportEmail] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [importing, setImporting] = useState(false);
  const [importStatusText, setImportStatusText] = useState<string | null>(null);

  // KB form
  const [kbName, setKbName] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [docTitle, setDocTitle] = useState('');

  const load = useCallback(async () => {
    try {
      const [provs, ags, props, kbList] = await Promise.all([
        mobileFetch<AiProviderRow[]>('/ai/providers'),
        mobileFetch<AiAgentRow[]>('/ai/agents'),
        mobileFetch<PropertyRow[]>('/ai/properties'),
        mobileFetch<KnowledgeBaseRow[]>('/ai/knowledge-bases'),
      ]);
      setProviders(provs || []);
      setAgents(ags || []);
      setProperties(props || []);
      setKbs(kbList || []);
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

  const addProvider = async () => {
    if (!pName.trim() || !pModel.trim()) return;
    try {
      const created = await mobileFetch<{ id: string }>('/ai/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: pName.trim(),
          providerType: pType,
          apiKey: pKey.trim(),
          isDefault: providers.length === 0,
        }),
      });
      await mobileFetch('/ai/models', {
        method: 'POST',
        body: JSON.stringify({
          providerId: created.id,
          modelName: pModel.trim(),
          displayName: pModel.trim(),
          isDefault: true,
        }),
      });
      setPName('');
      setPKey('');
      load();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  };

  const testProvider = async (id: string) => {
    setTestResults((p) => ({ ...p, [id]: 'Testing...' }));
    try {
      const res = await mobileFetch<{ ok: boolean; latencyMs?: number; error?: string }>(
        `/ai/providers/${id}/test`,
        { method: 'POST' },
      );
      setTestResults((p) => ({
        ...p,
        [id]: res.ok ? `Connected (${res.latencyMs}ms)` : res.error || 'Failed',
      }));
    } catch (err) {
      setTestResults((p) => ({ ...p, [id]: (err as Error).message }));
    }
  };

  const deleteProvider = (id: string, name: string) => {
    Alert.alert('Delete Provider', `Delete "${name}" and its agents?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await mobileFetch(`/ai/providers/${id}`, { method: 'DELETE' });
          load();
        },
      },
    ]);
  };

  const addAgent = async () => {
    const prov = providers[0];
    const mod = prov?.models?.[0];
    if (!aName.trim() || !prov || !mod) {
      Alert.alert('Missing Provider', 'Add an AI Provider first.');
      return;
    }
    try {
      await mobileFetch('/ai/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: aName.trim(),
          providerId: prov.id,
          modelId: mod.id,
          systemInstructions: aPrompt.trim(),
          listingsWebsiteUrl: aListingsUrl.trim() || undefined,
          operatingMode: 'FULLY_AUTOMATIC',
        }),
      });
      setAName('');
      setAListingsUrl('');
      load();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  };

  const deleteAgent = (id: string, name: string) => {
    Alert.alert('Delete Agent', `Delete "${name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await mobileFetch(`/ai/agents/${id}`, { method: 'DELETE' });
          load();
        },
      },
    ]);
  };

  const addProperty = async () => {
    if (!propTitle.trim() || !propLocation.trim() || !propPrice.trim()) return;
    try {
      await mobileFetch('/ai/properties', {
        method: 'POST',
        body: JSON.stringify({
          title: propTitle.trim(),
          propertyType: 'APARTMENT',
          purpose: propPurpose,
          location: propLocation.trim(),
          price: Number(propPrice),
        }),
      });
      setPropTitle('');
      setPropLocation('');
      setPropPrice('');
      load();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  };

  const syncWebsiteListings = async () => {
    if (!importUrl.trim()) return;
    setImporting(true);
    setImportStatusText('Starting sync...');
    try {
      await mobileFetch('/ai/properties/import-url', {
        method: 'POST',
        body: JSON.stringify({
          url: importUrl.trim(),
          email: importEmail.trim() || undefined,
          password: importPassword || undefined,
        }),
      });
      setImportStatusText('Syncing listings in background...');
      setTimeout(async () => {
        try {
          const st = await mobileFetch<{
            status: string;
            importedCount: number;
            totalDiscovered: number;
            error?: string;
          }>('/ai/properties/import-status');
          setImportStatusText(
            st.status === 'FAILED'
              ? `Failed: ${st.error || 'Unknown error'}`
              : `${st.status}: ${st.importedCount}/${st.totalDiscovered || '?'} listings`,
          );
          load();
        } catch {
          // ignore status poll error
        }
      }, 3000);
    } catch (err) {
      setImportStatusText(`Failed: ${(err as Error).message}`);
    } finally {
      setImporting(false);
    }
  };

  const createKb = async () => {
    if (!kbName.trim()) return;
    await mobileFetch('/ai/knowledge-bases', {
      method: 'POST',
      body: JSON.stringify({ name: kbName.trim() }),
    });
    setKbName('');
    load();
  };

  const ingestKbUrl = async () => {
    const kb = kbs[0];
    if (!kb || !docUrl.trim()) {
      Alert.alert('Missing KB', 'Create a Knowledge Base first and enter a URL.');
      return;
    }
    await mobileFetch(`/ai/knowledge-bases/${kb.id}/documents/url`, {
      method: 'POST',
      body: JSON.stringify({ title: docTitle.trim() || docUrl.trim(), url: docUrl.trim() }),
    });
    setDocUrl('');
    setDocTitle('');
    Alert.alert('Indexed', 'Website URL added to AI Knowledge Base.');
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
        <Text style={[styles.title, { color: theme.text }]}>AI Studio</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.tabBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}
        contentContainerStyle={styles.tabBarContent}
      >
        {(
          [
            { key: 'AGENTS', label: `Agents (${agents.length})` },
            { key: 'PROVIDERS', label: `Providers (${providers.length})` },
            { key: 'PROPERTIES', label: `Listings (${properties.length})` },
            { key: 'KB', label: `Knowledge (${kbs.length})` },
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
              <Text style={[styles.tabText, { color: active ? '#FFFFFF' : theme.text }]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
      >
        {tab === 'AGENTS' && (
          <>
            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Create AI Agent</Text>
              <TextInput
                value={aName}
                onChangeText={setAName}
                placeholder="Agent Name"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TextInput
                value={aListingsUrl}
                onChangeText={setAListingsUrl}
                placeholder="Public Listings Website URL (optional)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TextInput
                value={aPrompt}
                onChangeText={setAPrompt}
                placeholder="System Instructions"
                placeholderTextColor={theme.textMuted}
                multiline
                style={[styles.input, styles.textArea, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity onPress={addAgent} style={[styles.btn, { backgroundColor: theme.ai }]}>
                <Text style={styles.btnText}>Create AI Agent</Text>
              </TouchableOpacity>
            </View>

            {agents.map((a) => (
              <View key={a.id} style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.itemName, { color: theme.text }]}>{a.name}</Text>
                  <TouchableOpacity onPress={() => deleteAgent(a.id, a.name)}>
                    <Ionicons name="trash-outline" size={18} color={theme.danger} />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                  {a.provider.name} • {a.model.displayName} • {a.operatingMode}
                </Text>
                {a.listingsWebsiteUrl && (
                  <Text style={{ color: theme.primary, fontSize: 11 }} numberOfLines={1}>
                    {a.listingsWebsiteUrl}
                  </Text>
                )}
              </View>
            ))}
          </>
        )}

        {tab === 'PROVIDERS' && (
          <>
            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Add AI Provider</Text>
              <TextInput
                value={pName}
                onChangeText={setPName}
                placeholder="Provider Label"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {PROVIDER_TYPES.map((pt) => (
                  <TouchableOpacity
                    key={pt}
                    onPress={() => {
                      setPType(pt);
                      setPModel(DEFAULT_MODELS[pt] || '');
                    }}
                    style={[
                      styles.chip,
                      { backgroundColor: pType === pt ? theme.primary : theme.surfaceMuted },
                    ]}
                  >
                    <Text style={{ color: pType === pt ? '#FFFFFF' : theme.text, fontSize: 12, fontWeight: '600' }}>
                      {pt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                <View style={styles.chipRow}>
                  {(PROVIDER_MODELS[pType] || []).map((m) => (
                    <TouchableOpacity
                      key={m}
                      onPress={() => setPModel(m)}
                      style={[
                        styles.chip,
                        { backgroundColor: pModel === m ? theme.primary : theme.surfaceMuted },
                      ]}
                    >
                      <Text style={{ color: pModel === m ? '#FFFFFF' : theme.text, fontSize: 11, fontWeight: '600' }}>
                        {m}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
              <TextInput
                value={pModel}
                onChangeText={setPModel}
                placeholder="Model (e.g. gemini-2.5-flash)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TextInput
                value={pKey}
                onChangeText={setPKey}
                placeholder="API Key"
                placeholderTextColor={theme.textMuted}
                secureTextEntry
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity onPress={addProvider} style={[styles.btn, { backgroundColor: theme.primary }]}>
                <Text style={styles.btnText}>Save Provider & Model</Text>
              </TouchableOpacity>
            </View>

            {providers.map((p) => (
              <View key={p.id} style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.itemName, { color: theme.text }]}>{p.name}</Text>
                  <TouchableOpacity onPress={() => deleteProvider(p.id, p.name)}>
                    <Ionicons name="trash-outline" size={18} color={theme.danger} />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                  {p.providerType} • {p.models.map((m) => m.displayName).join(', ')}
                </Text>
                <View style={styles.rowBetween}>
                  <TouchableOpacity
                    onPress={() => testProvider(p.id)}
                    style={[styles.smallBtn, { borderColor: theme.border }]}
                  >
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>Test Provider</Text>
                  </TouchableOpacity>
                  {testResults[p.id] && (
                    <Text style={{ color: theme.primary, fontSize: 11, flex: 1, marginLeft: 8 }} numberOfLines={2}>
                      {testResults[p.id]}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </>
        )}

        {tab === 'PROPERTIES' && (
          <>
            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Sync Website Listings</Text>
              <TextInput
                value={importUrl}
                onChangeText={setImportUrl}
                placeholder="Listings Website URL (e.g. https://property.carltonand.com/properties)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TextInput
                value={importEmail}
                onChangeText={setImportEmail}
                placeholder="Website Login Email (optional)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                keyboardType="email-address"
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TextInput
                value={importPassword}
                onChangeText={setImportPassword}
                placeholder="Website Login Password (optional)"
                placeholderTextColor={theme.textMuted}
                secureTextEntry
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity
                onPress={syncWebsiteListings}
                disabled={importing}
                style={[styles.btn, { backgroundColor: theme.accentAi, opacity: importing ? 0.6 : 1 }]}
              >
                <Text style={styles.btnText}>{importing ? 'Syncing...' : 'Collect All Website Listings'}</Text>
              </TouchableOpacity>
              {importStatusText ? (
                <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 8 }}>{importStatusText}</Text>
              ) : null}
            </View>

            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Add Property Listing</Text>
              <TextInput
                value={propTitle}
                onChangeText={setPropTitle}
                placeholder="Title (e.g. Seef 2BR Sea View)"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TextInput
                value={propLocation}
                onChangeText={setPropLocation}
                placeholder="Area / Location (e.g. Manama)"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <View style={styles.chipRow}>
                {(['SALE', 'RENT'] as const).map((pur) => (
                  <TouchableOpacity
                    key={pur}
                    onPress={() => setPropPurpose(pur)}
                    style={[
                      styles.chip,
                      { backgroundColor: propPurpose === pur ? theme.primary : theme.surfaceMuted },
                    ]}
                  >
                    <Text style={{ color: propPurpose === pur ? '#FFFFFF' : theme.text, fontSize: 12, fontWeight: '600' }}>
                      {pur}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                value={propPrice}
                onChangeText={setPropPrice}
                placeholder="Price (BHD)"
                placeholderTextColor={theme.textMuted}
                keyboardType="numeric"
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity onPress={addProperty} style={[styles.btn, { backgroundColor: theme.primary }]}>
                <Text style={styles.btnText}>Add Listing</Text>
              </TouchableOpacity>
            </View>

            {properties.map((prop) => (
              <View key={prop.id} style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.itemName, { color: theme.text }]}>{prop.title}</Text>
                  <TouchableOpacity
                    onPress={async () => {
                      await mobileFetch(`/ai/properties/${prop.id}`, { method: 'DELETE' });
                      load();
                    }}
                  >
                    <Ionicons name="trash-outline" size={18} color={theme.danger} />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                  {prop.propertyType} • {prop.purpose} • {prop.location} • {prop.price} {prop.currency}
                </Text>
              </View>
            ))}
          </>
        )}

        {tab === 'KB' && (
          <>
            <View style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>Knowledge Base & Website Indexing</Text>
              <TextInput
                value={kbName}
                onChangeText={setKbName}
                placeholder="New Knowledge Base Name"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity onPress={createKb} style={[styles.btn, { backgroundColor: theme.primary }]}>
                <Text style={styles.btnText}>Create Knowledge Base</Text>
              </TouchableOpacity>

              <TextInput
                value={docTitle}
                onChangeText={setDocTitle}
                placeholder="Page Title (optional)"
                placeholderTextColor={theme.textMuted}
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text, marginTop: 8 }]}
              />
              <TextInput
                value={docUrl}
                onChangeText={setDocUrl}
                placeholder="Website URL (https://...)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
              />
              <TouchableOpacity onPress={ingestKbUrl} style={[styles.btn, { backgroundColor: theme.ai }]}>
                <Text style={styles.btnText}>Index Website URL</Text>
              </TouchableOpacity>
            </View>

            {kbs.map((kb) => (
              <View key={kb.id} style={[styles.card, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text style={[styles.itemName, { color: theme.text }]}>{kb.name}</Text>
                <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                  {kb._count?.documents ?? 0} documents indexed
                </Text>
              </View>
            ))}
          </>
        )}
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
  tabBar: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  tabBarContent: { paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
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
  textArea: { minHeight: 72, textAlignVertical: 'top' },
  btn: { borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  chipRow: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemName: { fontSize: 15, fontWeight: '700', flex: 1 },
  itemSub: { fontSize: 12 },
  smallBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
});
