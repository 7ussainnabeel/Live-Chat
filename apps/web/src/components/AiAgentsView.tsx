import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Plus, Cpu, Trash2, Building2, Pencil, X, Check } from 'lucide-react';
import { apiFetch } from '../store/appStore';
import { AIProviderType, AIOperatingMode } from '@livechat/shared';

const PROVIDER_MODELS: Record<string, string[]> = {
  [AIProviderType.OPENAI]: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
  [AIProviderType.GEMINI]: [
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
    'gemini-1.5-pro',
  ],
  [AIProviderType.ANTHROPIC]: [
    'claude-sonnet-4-20250514',
    'claude-3-7-sonnet-latest',
    'claude-3-5-haiku-latest',
    'claude-3-5-sonnet-latest',
  ],
  [AIProviderType.OPENROUTER]: [
    'openai/gpt-4o-mini',
    'anthropic/claude-3.5-sonnet',
    'google/gemini-2.5-flash',
    'meta-llama/llama-3.3-70b-instruct',
  ],
  [AIProviderType.OLLAMA]: ['llama3.2', 'llama3.1', 'qwen2.5', 'mistral', 'gemma2'],
  [AIProviderType.CUSTOM_OPENAI]: ['gpt-4o-mini', 'llama3.1'],
};

export const AiAgentsView: React.FC = () => {
  const qc = useQueryClient();
  const { data: providers = [] } = useQuery({
    queryKey: ['ai-providers'],
    queryFn: () => apiFetch<Array<{ id: string; name: string; providerType: string; baseUrl?: string | null; isDefault: boolean; isFallback: boolean; models: Array<{ id: string; modelName: string; displayName: string }> }>>('/ai/providers'),
  });
  const { data: agents = [] } = useQuery({
    queryKey: ['ai-agents'],
    queryFn: () => apiFetch<Array<{ id: string; name: string; description?: string; systemInstructions: string; listingsWebsiteUrl?: string | null; operatingMode: string; providerId: string; modelId: string; provider: { id: string; name: string }; model: { id: string; displayName: string } }>>('/ai/agents'),
  });
  const { data: properties = [] } = useQuery({
    queryKey: ['ai-properties'],
    queryFn: () =>
      apiFetch<Array<{ id: string; title: string; propertyType: string; purpose: string; location: string; price: number; currency: string; bedrooms?: number | null; url?: string | null; status: string }>>(
        '/ai/properties',
      ),
  });
  const { data: importStatus } = useQuery({
    queryKey: ['ai-properties-import-status'],
    queryFn: () =>
      apiFetch<{ status: string; totalDiscovered: number; importedCount: number; error?: string }>(
        '/ai/properties/import-status',
      ),
    refetchInterval: (query) => (query.state.data?.status === 'RUNNING' ? 3000 : false),
  });

  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<string>(AIProviderType.OPENAI);
  const [pKey, setPKey] = useState('');
  const [pUrl, setPUrl] = useState('');
  const [mName, setMName] = useState(PROVIDER_MODELS[AIProviderType.OPENAI][0]);
  const [useCustomModel, setUseCustomModel] = useState(false);

  const [aName, setAName] = useState('');
  const [aPrompt, setAPrompt] = useState('You are a helpful customer support assistant.');
  const [aProviderId, setAProviderId] = useState('');
  const [aModelId, setAModelId] = useState('');
  const [aListingsUrl, setAListingsUrl] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; text: string }>>({});

  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [epName, setEpName] = useState('');
  const [epType, setEpType] = useState<string>(AIProviderType.OPENAI);
  const [epModel, setEpModel] = useState('');
  const [epKey, setEpKey] = useState('');
  const [epUrl, setEpUrl] = useState('');

  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [eaName, setEaName] = useState('');
  const [eaProviderId, setEaProviderId] = useState('');
  const [eaMode, setEaMode] = useState<string>(AIOperatingMode.FULLY_AUTOMATIC);
  const [eaPrompt, setEaPrompt] = useState('');
  const [eaListingsUrl, setEaListingsUrl] = useState('');

  const [propTitle, setPropTitle] = useState('');
  const [propType, setPropType] = useState('APARTMENT');
  const [propPurpose, setPropPurpose] = useState('SALE');
  const [propLocation, setPropLocation] = useState('');
  const [propPrice, setPropPrice] = useState('');
  const [propBedrooms, setPropBedrooms] = useState('');
  const [propUrl, setPropUrl] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importEmail, setImportEmail] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const addProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await apiFetch<{ id: string }>('/ai/providers', {
      method: 'POST',
      body: JSON.stringify({
        name: pName,
        providerType: pType,
        apiKey: pKey,
        baseUrl: pUrl || undefined,
        isDefault: providers.length === 0,
      }),
    });
    await apiFetch('/ai/models', {
      method: 'POST',
      body: JSON.stringify({
        providerId: created.id,
        modelName: mName,
        displayName: mName,
        isDefault: true,
      }),
    });
    setPName('');
    setPKey('');
    qc.invalidateQueries({ queryKey: ['ai-providers'] });
  };

  const addAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const prov = providers.find((p) => p.id === aProviderId) || providers[0];
    const mod = prov?.models.find((m) => m.id === aModelId) || prov?.models[0];
    if (!prov || !mod) return;
    await apiFetch('/ai/agents', {
      method: 'POST',
      body: JSON.stringify({
        name: aName,
        providerId: prov.id,
        modelId: mod.id,
        systemInstructions: aPrompt,
        listingsWebsiteUrl: aListingsUrl.trim() || undefined,
        operatingMode: AIOperatingMode.FULLY_AUTOMATIC,
      }),
    });
    setAName('');
    setAListingsUrl('');
    qc.invalidateQueries({ queryKey: ['ai-agents'] });
  };

  const deleteProvider = async (id: string, providerName: string) => {
    if (!window.confirm(`Delete AI Provider "${providerName}"? Any AI agents using this provider will also be deleted.`)) {
      return;
    }
    setDeletingId(id);
    try {
      await apiFetch(`/ai/providers/${id}`, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: ['ai-providers'] });
      qc.invalidateQueries({ queryKey: ['ai-agents'] });
    } finally {
      setDeletingId(null);
    }
  };

  const deleteAgent = async (id: string, agentName: string) => {
    if (!window.confirm(`Delete AI Agent "${agentName}"?`)) {
      return;
    }
    setDeletingId(id);
    try {
      await apiFetch(`/ai/agents/${id}`, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: ['ai-agents'] });
    } finally {
      setDeletingId(null);
    }
  };

  const testProvider = async (id: string) => {
    setTestResults((prev) => ({ ...prev, [id]: { ok: true, text: 'Testing...' } }));
    try {
      const res = await apiFetch<{ ok: boolean; latencyMs?: number; error?: string }>(`/ai/providers/${id}/test`, {
        method: 'POST',
      });
      setTestResults((prev) => ({
        ...prev,
        [id]: res.ok
          ? { ok: true, text: `Connected (${res.latencyMs}ms)` }
          : { ok: false, text: res.error || 'Failed' },
      }));
    } catch (err) {
      setTestResults((prev) => ({ ...prev, [id]: { ok: false, text: (err as Error).message } }));
    }
  };

  const addProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/ai/properties', {
      method: 'POST',
      body: JSON.stringify({
        title: propTitle,
        propertyType: propType,
        purpose: propPurpose,
        location: propLocation,
        price: Number(propPrice),
        bedrooms: propBedrooms ? Number(propBedrooms) : undefined,
        url: propUrl || undefined,
      }),
    });
    setPropTitle('');
    setPropLocation('');
    setPropPrice('');
    setPropBedrooms('');
    setPropUrl('');
    qc.invalidateQueries({ queryKey: ['ai-properties'] });
  };

  const deleteProperty = async (id: string) => {
    await apiFetch(`/ai/properties/${id}`, { method: 'DELETE' });
    qc.invalidateQueries({ queryKey: ['ai-properties'] });
  };

  const handleImportFromWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim()) return;
    setImporting(true);
    setImportMsg(null);
    try {
      await apiFetch('/ai/properties/import-url', {
        method: 'POST',
        body: JSON.stringify({
          url: importUrl.trim(),
          email: importEmail.trim() || undefined,
          password: importPassword || undefined,
        }),
      });
      setImportMsg('Full-website property sync started in the background...');
      qc.invalidateQueries({ queryKey: ['ai-properties-import-status'] });
      qc.invalidateQueries({ queryKey: ['ai-properties'] });
    } catch (err) {
      setImportMsg(`Import failed: ${(err as Error).message}`);
    } finally {
      setImporting(false);
    }
  };

  const startEditProvider = (p: (typeof providers)[number]) => {
    setEditingProviderId(p.id);
    setEpName(p.name);
    setEpType(p.providerType);
    setEpModel(p.models[0]?.modelName || PROVIDER_MODELS[p.providerType]?.[0] || '');
    setEpKey('');
    setEpUrl(p.baseUrl || '');
  };

  const saveEditProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProviderId) return;
    await apiFetch(`/ai/providers/${editingProviderId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: epName,
        providerType: epType,
        modelName: epModel,
        ...(epKey ? { apiKey: epKey } : {}),
        baseUrl: epUrl || null,
      }),
    });
    setEditingProviderId(null);
    qc.invalidateQueries({ queryKey: ['ai-providers'] });
    qc.invalidateQueries({ queryKey: ['ai-agents'] });
  };

  const startEditAgent = (a: (typeof agents)[number]) => {
    setEditingAgentId(a.id);
    setEaName(a.name);
    setEaProviderId(a.providerId || a.provider.id);
    setEaMode(a.operatingMode);
    setEaPrompt(a.systemInstructions || '');
    setEaListingsUrl(a.listingsWebsiteUrl || '');
  };

  const saveEditAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgentId) return;
    const prov = providers.find((p) => p.id === eaProviderId) || providers[0];
    const mod = prov?.models[0];
    await apiFetch(`/ai/agents/${editingAgentId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: eaName,
        operatingMode: eaMode,
        systemInstructions: eaPrompt,
        listingsWebsiteUrl: eaListingsUrl.trim() || null,
        ...(prov ? { providerId: prov.id } : {}),
        ...(mod ? { modelId: mod.id } : {}),
      }),
    });
    setEditingAgentId(null);
    qc.invalidateQueries({ queryKey: ['ai-agents'] });
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <h1 className="text-2xl font-bold">AI Providers & Agents</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Add Provider */}
        <form onSubmit={addProvider} className="p-5 rounded-xl border border-border bg-card space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Cpu className="w-4 h-4 text-primary" /> Configure AI Provider
          </h2>
          <input
            required
            value={pName}
            onChange={(e) => setPName(e.target.value)}
            placeholder="Provider Label (e.g. Primary OpenAI)"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={pType}
              onChange={(e) => {
                const nextType = e.target.value;
                setPType(nextType);
                setUseCustomModel(false);
                setMName(PROVIDER_MODELS[nextType]?.[0] || '');
              }}
              className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
            >
              {Object.values(AIProviderType).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={useCustomModel ? '__custom__' : mName}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setUseCustomModel(true);
                  setMName('');
                } else {
                  setUseCustomModel(false);
                  setMName(e.target.value);
                }
              }}
              className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
            >
              {(PROVIDER_MODELS[pType] || []).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value="__custom__">Custom model...</option>
            </select>
          </div>
          {useCustomModel && (
            <input
              required
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Enter custom model name (e.g. gemini-2.5-flash)"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
          )}
          <input
            type="password"
            value={pKey}
            onChange={(e) => setPKey(e.target.value)}
            placeholder="API Key (stored AES-256 encrypted on backend)"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <input
            value={pUrl}
            onChange={(e) => setPUrl(e.target.value)}
            placeholder="Optional Custom Base URL (e.g. http://ollama:11434)"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1"
          >
            <Plus className="w-4 h-4" /> Save Provider & Model
          </button>
        </form>

        {/* Create AI Agent */}
        <form onSubmit={addAgent} className="p-5 rounded-xl border border-border bg-card space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Bot className="w-4 h-4 text-violet-500" /> Create AI Agent
          </h2>
          <input
            required
            value={aName}
            onChange={(e) => setAName(e.target.value)}
            placeholder="Agent Name (e.g. General Customer Support)"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <select
            value={aProviderId}
            onChange={(e) => {
              setAProviderId(e.target.value);
              const p = providers.find((x) => x.id === e.target.value);
              setAModelId(p?.models[0]?.id || '');
            }}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          >
            <option value="">Select Provider (uses default if empty)</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.providerType})
              </option>
            ))}
          </select>
          <input
            value={aListingsUrl}
            onChange={(e) => setAListingsUrl(e.target.value)}
            placeholder="Public Listings Website URL (e.g. https://yoursite.com/properties)"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <textarea
            required
            rows={3}
            value={aPrompt}
            onChange={(e) => setAPrompt(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <button
            type="submit"
            disabled={providers.length === 0}
            className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium inline-flex items-center gap-1 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Create AI Agent
          </button>
        </form>
      </div>

      {providers.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold text-sm text-muted-foreground">Configured AI Providers</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {providers.map((p) => (
              <div key={p.id} className="p-4 rounded-xl border border-border bg-card space-y-2">
                {editingProviderId === p.id ? (
                  <form onSubmit={saveEditProvider} className="space-y-2">
                    <input
                      required
                      value={epName}
                      onChange={(e) => setEpName(e.target.value)}
                      placeholder="Provider Label"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={epType}
                        onChange={(e) => {
                          setEpType(e.target.value);
                          setEpModel(PROVIDER_MODELS[e.target.value]?.[0] || '');
                        }}
                        className="px-2 py-1.5 rounded-lg border border-border bg-background text-xs"
                      >
                        {Object.values(AIProviderType).map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      <input
                        required
                        value={epModel}
                        onChange={(e) => setEpModel(e.target.value)}
                        list={`models-${p.id}`}
                        placeholder="Model"
                        className="px-2 py-1.5 rounded-lg border border-border bg-background text-xs"
                      />
                      <datalist id={`models-${p.id}`}>
                        {(PROVIDER_MODELS[epType] || []).map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                    </div>
                    <input
                      type="password"
                      value={epKey}
                      onChange={(e) => setEpKey(e.target.value)}
                      placeholder="New API Key (leave blank to keep)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
                    />
                    <input
                      value={epUrl}
                      onChange={(e) => setEpUrl(e.target.value)}
                      placeholder="Optional Custom Base URL"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
                    />
                    <div className="flex items-center gap-2 pt-1">
                      <button type="submit" className="px-2.5 py-1 rounded-md bg-primary text-primary-foreground text-xs inline-flex items-center gap-1">
                        <Check className="w-3 h-3" /> Save
                      </button>
                      <button type="button" onClick={() => setEditingProviderId(null)} className="px-2.5 py-1 rounded-md border border-border text-xs inline-flex items-center gap-1">
                        <X className="w-3 h-3" /> Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">{p.name}</span>
                      <div className="flex items-center gap-1.5">
                        {p.isDefault && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-primary/10 text-primary font-medium">
                            Default
                          </span>
                        )}
                        <button
                          onClick={() => startEditProvider(p)}
                          className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Edit AI Provider"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteProvider(p.id, p.name)}
                          disabled={deletingId === p.id}
                          className="p-1 rounded-md text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                          title="Delete AI Provider"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {p.providerType} • {p.models.map((m) => m.displayName).join(', ') || 'No models'}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        onClick={() => testProvider(p.id)}
                        className="px-2.5 py-1 rounded-md border border-border text-xs hover:bg-muted"
                      >
                        Test Provider
                      </button>
                      {testResults[p.id] && (
                        <span className={`text-[11px] truncate ${testResults[p.id].ok ? 'text-emerald-500' : 'text-red-400'}`}>
                          {testResults[p.id].text}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {agents.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold text-sm text-muted-foreground">AI Agents</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {agents.map((a) => (
              <div key={a.id} className="p-4 rounded-xl border border-border bg-card space-y-2">
                {editingAgentId === a.id ? (
                  <form onSubmit={saveEditAgent} className="space-y-2">
                    <input
                      required
                      value={eaName}
                      onChange={(e) => setEaName(e.target.value)}
                      placeholder="Agent Name"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={eaProviderId}
                        onChange={(e) => setEaProviderId(e.target.value)}
                        className="px-2 py-1.5 rounded-lg border border-border bg-background text-xs"
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                      <select
                        value={eaMode}
                        onChange={(e) => setEaMode(e.target.value)}
                        className="px-2 py-1.5 rounded-lg border border-border bg-background text-xs"
                      >
                        {Object.values(AIOperatingMode).map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    </div>
                    <input
                      value={eaListingsUrl}
                      onChange={(e) => setEaListingsUrl(e.target.value)}
                      placeholder="Public Listings Website URL (optional)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
                    />
                    <textarea
                      required
                      rows={3}
                      value={eaPrompt}
                      onChange={(e) => setEaPrompt(e.target.value)}
                      placeholder="System instructions..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs"
                    />
                    <div className="flex items-center gap-2 pt-1">
                      <button type="submit" className="px-2.5 py-1 rounded-md bg-violet-600 text-white text-xs inline-flex items-center gap-1">
                        <Check className="w-3 h-3" /> Save
                      </button>
                      <button type="button" onClick={() => setEditingAgentId(null)} className="px-2.5 py-1 rounded-md border border-border text-xs inline-flex items-center gap-1">
                        <X className="w-3 h-3" /> Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">{a.name}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300">
                          {a.operatingMode}
                        </span>
                        <button
                          onClick={() => startEditAgent(a)}
                          className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Edit AI Agent"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteAgent(a.id, a.name)}
                          disabled={deletingId === a.id}
                          className="p-1 rounded-md text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                          title="Delete AI Agent"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {a.provider.name} • {a.model.displayName}
                    </div>
                    {a.listingsWebsiteUrl && (
                      <div className="text-[11px] text-primary truncate">
                        Listings URL: {a.listingsWebsiteUrl}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Property Listings Database for AI Search */}
      <div className="space-y-4 pt-2">
        <h2 className="font-semibold text-sm text-muted-foreground flex items-center gap-2">
          <Building2 className="w-4 h-4 text-primary" /> Live Property Listings ({properties.length}) — AI Property Search & Location Tools
        </h2>

        <form onSubmit={handleImportFromWebsite} className="p-4 rounded-xl border border-border bg-card flex flex-col gap-3">
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <input
              required
              type="url"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              placeholder="Paste Public Listings Website URL (e.g. https://yoursite.com/properties)"
              className="flex-1 px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
            <button
              type="submit"
              disabled={importing || importStatus?.status === 'RUNNING'}
              className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium inline-flex items-center justify-center gap-1 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />{' '}
              {importStatus?.status === 'RUNNING'
                ? `Syncing (${importStatus.importedCount}/${importStatus.totalDiscovered || '...'})`
                : importing
                ? 'Starting...'
                : 'Collect All Website Listings'}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="email"
              value={importEmail}
              onChange={(e) => setImportEmail(e.target.value)}
              placeholder="Website Login Email (optional — for protected sites)"
              className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
            <input
              type="password"
              value={importPassword}
              onChange={(e) => setImportPassword(e.target.value)}
              placeholder="Website Login Password (optional — for protected sites)"
              className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
          </div>
          {(importMsg || (importStatus && importStatus.status !== 'IDLE')) && (
            <span className="text-xs text-muted-foreground">
              {importStatus?.status === 'RUNNING'
                ? `Syncing website: ${importStatus.importedCount} / ${importStatus.totalDiscovered || '?'} collected...`
                : importStatus?.status === 'COMPLETED'
                ? `Synced ${importStatus.importedCount} / ${importStatus.totalDiscovered} properties`
                : importStatus?.status === 'FAILED'
                ? `Sync failed: ${importStatus.error}`
                : importMsg}
            </span>
          )}
        </form>

        <form onSubmit={addProperty} className="p-4 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            required
            value={propTitle}
            onChange={(e) => setPropTitle(e.target.value)}
            placeholder="Title (e.g. Seef 2BR Sea View)"
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <select value={propType} onChange={(e) => setPropType(e.target.value)} className="px-3 py-2 rounded-lg border border-border bg-background text-sm">
            <option value="APARTMENT">Apartment</option>
            <option value="VILLA">Villa</option>
            <option value="LAND">Land</option>
            <option value="OFFICE">Office</option>
            <option value="COMMERCIAL">Commercial</option>
          </select>
          <select value={propPurpose} onChange={(e) => setPropPurpose(e.target.value)} className="px-3 py-2 rounded-lg border border-border bg-background text-sm">
            <option value="SALE">For Sale</option>
            <option value="RENT">For Rent</option>
          </select>
          <input
            required
            value={propLocation}
            onChange={(e) => setPropLocation(e.target.value)}
            placeholder="Area / Location (e.g. Manama, Seef)"
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <input
            required
            type="number"
            value={propPrice}
            onChange={(e) => setPropPrice(e.target.value)}
            placeholder="Price (BHD)"
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <input
            type="number"
            value={propBedrooms}
            onChange={(e) => setPropBedrooms(e.target.value)}
            placeholder="Bedrooms (optional)"
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <input
            value={propUrl}
            onChange={(e) => setPropUrl(e.target.value)}
            placeholder="Listing URL (optional)"
            className="px-3 py-2 rounded-lg border border-border bg-background text-sm"
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-1">
            <Plus className="w-4 h-4" /> Add Listing
          </button>
        </form>

        {properties.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {properties.map((prop) => (
              <div key={prop.id} className="p-4 rounded-xl border border-border bg-card space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm truncate">{prop.title}</span>
                  <button
                    onClick={() => deleteProperty(prop.id)}
                    className="p-1 rounded-md text-red-500 hover:bg-red-500/10"
                    title="Delete Listing"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-xs text-muted-foreground">
                  {prop.propertyType} • {prop.purpose} • {prop.location}
                </div>
                <div className="text-xs font-medium">
                  {prop.price > 0 ? `${prop.price.toLocaleString()} ${prop.currency}` : 'Price on website'}
                  {prop.bedrooms ? ` • ${prop.bedrooms} BR` : ''}
                </div>
                {prop.url && (
                  <a
                    href={prop.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-primary hover:underline block truncate"
                  >
                    {prop.url}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
