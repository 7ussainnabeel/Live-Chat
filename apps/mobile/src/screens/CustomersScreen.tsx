import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Platform,
  RefreshControl,
  SafeAreaView,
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
import { CustomerRow } from '../types';

export function CustomersScreen({ theme }: { theme: ThemeColors }) {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await mobileFetch<{ items: CustomerRow[] }>(
        `/customers?search=${encodeURIComponent(search.trim())}`,
      );
      setCustomers(res.items || []);
    } catch {
      // ignore offline
    }
  }, [search]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const handleAdd = async () => {
    if (!name.trim()) return;
    try {
      await mobileFetch('/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
        }),
      });
      setName('');
      setPhone('');
      setEmail('');
      setShowAdd(false);
      load();
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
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
        <Text style={[styles.title, { color: theme.text }]}>Customer CRM</Text>
        <TouchableOpacity
          onPress={() => setShowAdd((v) => !v)}
          style={[styles.addBtn, { backgroundColor: theme.primary }]}
        >
          <Ionicons name={showAdd ? 'close' : 'person-add-outline'} size={16} color="#FFFFFF" />
          <Text style={styles.addBtnText}>{showAdd ? 'Close' : 'Add'}</Text>
        </TouchableOpacity>
      </View>

      {showAdd && (
        <View style={[styles.formCard, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Customer Name *"
            placeholderTextColor={theme.textMuted}
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
          />
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="Phone (+973...)"
            placeholderTextColor={theme.textMuted}
            keyboardType="phone-pad"
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
          />
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="Email (optional)"
            placeholderTextColor={theme.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.text }]}
          />
          <TouchableOpacity onPress={handleAdd} style={[styles.submitBtn, { backgroundColor: theme.primary }]}>
            <Text style={styles.submitText}>Save Customer</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={[styles.searchWrap, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.searchBox, { backgroundColor: theme.surfaceMuted }]}>
          <Ionicons name="search-outline" size={16} color={theme.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, phone, email..."
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
          />
        </View>
      </View>

      <FlatList
        data={customers}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
        ListEmptyComponent={
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>No customers found.</Text>
        }
        renderItem={({ item }) => (
          <View style={[styles.rowCard, cardShadow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.rowTop}>
              <Text style={[styles.rowName, { color: theme.text }]}>{item.name}</Text>
              <Text style={[styles.convBadge, { color: theme.primary }]}>
                {item._count?.conversations ?? 0} chats
              </Text>
            </View>
            {item.phone && <Text style={[styles.rowMeta, { color: theme.textMuted }]}>{item.phone}</Text>}
            {item.email && <Text style={[styles.rowMeta, { color: theme.textMuted }]}>{item.email}</Text>}
            {item.tags?.length > 0 && (
              <View style={styles.tagsRow}>
                {item.tags.map((t) => (
                  <View key={t} style={[styles.tagPill, { backgroundColor: theme.primarySoft }]}>
                    <Text style={[styles.tagText, { color: theme.primary }]}>{t}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      />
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
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  formCard: {
    padding: 14,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  submitBtn: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  submitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  searchWrap: { padding: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontSize: 14 },
  list: { padding: 14, gap: 10 },
  emptyText: { textAlign: 'center', marginTop: 40, fontSize: 14 },
  rowCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 4,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowName: { fontSize: 15, fontWeight: '700' },
  convBadge: { fontSize: 12, fontWeight: '700' },
  rowMeta: { fontSize: 13 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  tagPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  tagText: { fontSize: 11, fontWeight: '600' },
});
