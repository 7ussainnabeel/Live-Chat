import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, RefreshCw, Plus, Globe, Trash2 } from 'lucide-react';
import { apiFetch } from '../store/appStore';
import { CHANNEL_DISPLAY_NAMES, ChannelType } from '@livechat/shared';

export const IntegrationsView: React.FC = () => {
  const qc = useQueryClient();
  const { data: connections = [] } = useQuery({
    queryKey: ['channel-connections'],
    queryFn: () =>
      apiFetch<Array<{ id: string; channelType: ChannelType; name: string; status: string; lastError?: string | null; config: Record<string, string>; websiteWidgets?: Array<{ siteKey: string; name: string }> }>>(
        '/channels/connections',
      ),
  });

  const [channelType, setChannelType] = useState<ChannelType>(ChannelType.WAHA);
  const [name, setName] = useState('');
  const [serverUrl, setServerUrl] = useState('http://waha:3000');
  const [apiKey, setApiKey] = useState('');
  const [sessionName, setSessionName] = useState('default');
  const [wahaQr, setWahaQr] = useState<string | null>(null);
  const [wahaQrMessage, setWahaQrMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const createConn = async (e: React.FormEvent) => {
    e.preventDefault();
    const conn = await apiFetch<{ id: string }>('/channels/connections', {
      method: 'POST',
      body: JSON.stringify({
        channelType,
        name,
        credentials: { serverUrl, apiKey, accessToken: apiKey },
        config: { sessionName },
      }),
    });
    if (channelType === ChannelType.WEB_WIDGET) {
      await apiFetch('/channels/widgets', {
        method: 'POST',
        body: JSON.stringify({ channelConnectionId: conn.id, name }),
      });
    }
    setName('');
    setApiKey('');
    qc.invalidateQueries({ queryKey: ['channel-connections'] });
  };

  const testConn = async (id: string) => {
    await apiFetch(`/channels/connections/${id}/test`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['channel-connections'] });
  };

  const fetchWahaQr = async (id: string) => {
    setWahaQrMessage(null);
    try {
      const res = await apiFetch<{ qrBase64?: string; status: string; message?: string }>(`/channels/waha/${id}/qr`);
      setWahaQr(res.qrBase64 || null);
      if (!res.qrBase64) {
        setWahaQrMessage(res.message || `WAHA status: ${res.status}`);
      }
      qc.invalidateQueries({ queryKey: ['channel-connections'] });
    } catch (err) {
      setWahaQr(null);
      setWahaQrMessage((err as Error).message || 'Failed to load WAHA QR code');
    }
  };

  const deleteConn = async (id: string, connName: string) => {
    if (!window.confirm(`Delete channel "${connName}"? This will also remove its conversations and widgets.`)) {
      return;
    }
    setDeletingId(id);
    try {
      await apiFetch(`/channels/connections/${id}`, { method: 'DELETE' });
      setWahaQr(null);
      qc.invalidateQueries({ queryKey: ['channel-connections'] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <h1 className="text-2xl font-bold">Channel Integrations & Live-Chat Widgets</h1>

      <form onSubmit={createConn} className="p-5 rounded-xl border border-border bg-card space-y-3 max-w-2xl">
        <h2 className="font-semibold text-sm">Add Channel Connection</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <select
            value={channelType}
            onChange={(e) => setChannelType(e.target.value as ChannelType)}
            className="px-3 py-2 text-sm rounded-lg border border-border bg-background"
          >
            {Object.values(ChannelType).map((t) => (
              <option key={t} value={t}>{CHANNEL_DISPLAY_NAMES[t]}</option>
            ))}
          </select>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Connection Name (e.g. Support WhatsApp)"
            className="px-3 py-2 text-sm rounded-lg border border-border bg-background"
          />
        </div>
        {channelType !== ChannelType.WEB_WIDGET && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {channelType === ChannelType.WAHA && (
              <>
                <input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="WAHA Server URL" className="px-3 py-2 text-sm rounded-lg border border-border bg-background" />
                <input value={sessionName} onChange={(e) => setSessionName(e.target.value)} placeholder="Session Name" className="px-3 py-2 text-sm rounded-lg border border-border bg-background" />
              </>
            )}
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API Key / Access Token" className="px-3 py-2 text-sm rounded-lg border border-border bg-background" />
          </div>
        )}
        <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1">
          <Plus className="w-4 h-4" /> Connect Channel
        </button>
      </form>

      {(wahaQr || wahaQrMessage) && (
        <div className="p-4 rounded-xl border border-border bg-card inline-block space-y-2 max-w-md">
          <div className="flex items-center justify-between gap-4">
            <div className="text-xs font-semibold">WhatsApp QR Code (WAHA)</div>
            <button
              onClick={() => {
                setWahaQr(null);
                setWahaQrMessage(null);
              }}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Close
            </button>
          </div>
          {wahaQr ? (
            <img src={wahaQr} alt="WAHA QR" className="w-48 h-48 rounded-lg bg-white p-1" />
          ) : (
            <div className="text-xs text-muted-foreground">{wahaQrMessage}</div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {connections.map((c) => (
          <div key={c.id} className="p-4 rounded-xl border border-border bg-card space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-sm">{c.name}</div>
                <div className="text-xs text-muted-foreground">{CHANNEL_DISPLAY_NAMES[c.channelType]}</div>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded font-medium ${c.status === 'CONNECTED' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                {c.status}
              </span>
            </div>

            {c.status === 'ERROR' && c.lastError && (
              <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400 break-all">
                {c.lastError}
              </div>
            )}

            {c.websiteWidgets && c.websiteWidgets.length > 0 && (
              <div className="p-2.5 rounded-lg bg-muted text-xs space-y-1">
                <div className="font-medium flex items-center gap-1"><Globe className="w-3.5 h-3.5" /> Embed Snippet</div>
                <code className="block text-[11px] break-all">
                  {`<script src="https://YOUR_DOMAIN/widget.js" data-site-key="${c.websiteWidgets[0].siteKey}" async></script>`}
                </code>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button onClick={() => testConn(c.id)} className="px-3 py-1.5 rounded-lg border border-border text-xs inline-flex items-center gap-1 hover:bg-muted">
                <RefreshCw className="w-3 h-3" /> Test Connection
              </button>
              {c.channelType === ChannelType.WAHA && (
                <button onClick={() => fetchWahaQr(c.id)} className="px-3 py-1.5 rounded-lg border border-border text-xs inline-flex items-center gap-1 hover:bg-muted">
                  <QrCode className="w-3 h-3" /> Show WAHA QR
                </button>
              )}
              <button
                onClick={() => deleteConn(c.id, c.name)}
                disabled={deletingId === c.id}
                className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs inline-flex items-center gap-1 hover:bg-red-50 disabled:opacity-50 ml-auto"
              >
                <Trash2 className="w-3 h-3" /> {deletingId === c.id ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
