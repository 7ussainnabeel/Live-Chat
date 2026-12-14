import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, Smartphone, Trash2, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../store/appStore';

export const SettingsView: React.FC = () => {
  const qc = useQueryClient();
  const [pairingQr, setPairingQr] = useState<{ qrDataUrl: string; expiresAt: string } | null>(null);

  const { data: settings } = useQuery({
    queryKey: ['org-settings'],
    queryFn: () =>
      apiFetch<{ companyName: string; emergencyAiShutdown: boolean; timezone: string }>('/org/settings'),
  });

  const { data: devices = [] } = useQuery({
    queryKey: ['devices'],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; deviceType: string; lastActiveAt: string; isRevoked: boolean }>>('/devices'),
  });

  const generatePairingQr = async () => {
    const res = await apiFetch<{ qrDataUrl: string; expiresAt: string }>('/devices/pairing/create', {
      method: 'POST',
    });
    setPairingQr(res);
  };

  const revokeDevice = async (id: string) => {
    await apiFetch(`/devices/${id}`, { method: 'DELETE' });
    qc.invalidateQueries({ queryKey: ['devices'] });
  };

  const toggleEmergencyShutdown = async () => {
    await apiFetch('/org/settings', {
      method: 'PATCH',
      body: JSON.stringify({ emergencyAiShutdown: !settings?.emergencyAiShutdown }),
    });
    qc.invalidateQueries({ queryKey: ['org-settings'] });
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <h1 className="text-2xl font-bold">Settings, Security & Device Pairing</h1>

      {/* Emergency AI Shutdown */}
      <div className="p-5 rounded-xl border border-red-200 dark:border-red-900 bg-card flex items-center justify-between max-w-2xl">
        <div>
          <div className="font-semibold text-sm flex items-center gap-2 text-red-600">
            <ShieldAlert className="w-4 h-4" /> Emergency AI Shutdown Switch
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Immediately pauses all automatic AI responses across the entire organization.
          </p>
        </div>
        <button
          onClick={toggleEmergencyShutdown}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${
            settings?.emergencyAiShutdown ? 'bg-red-600 text-white' : 'border border-border hover:bg-muted'
          }`}
        >
          {settings?.emergencyAiShutdown ? 'AI SHUTDOWN ACTIVE (Resume)' : 'Activate Shutdown'}
        </button>
      </div>

      {/* QR Code Device Pairing */}
      <div className="p-5 rounded-xl border border-border bg-card space-y-4 max-w-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <QrCode className="w-4 h-4 text-primary" /> Connect Mobile Device via QR Code
            </h2>
            <p className="text-xs text-muted-foreground">
              Generates a single-use, 5-minute pairing token. Scan with the iOS/Android app.
            </p>
          </div>
          <button
            onClick={generatePairingQr}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
          >
            Generate Pairing QR
          </button>
        </div>
        {pairingQr && (
          <div className="flex items-center gap-4 pt-2">
            <img src={pairingQr.qrDataUrl} alt="Device Pairing QR" className="w-44 h-44 rounded-xl border border-border" />
            <div className="text-xs text-muted-foreground space-y-1">
              <div className="font-medium text-foreground">Ready to scan</div>
              <div>Expires: {new Date(pairingQr.expiresAt).toLocaleTimeString()}</div>
            </div>
          </div>
        )}
      </div>

      {/* Connected Devices */}
      <div className="p-5 rounded-xl border border-border bg-card space-y-3 max-w-2xl">
        <h2 className="font-semibold text-sm flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-primary" /> Connected Devices
        </h2>
        <div className="space-y-2">
          {devices.map((d) => (
            <div key={d.id} className="flex items-center justify-between p-3 rounded-lg bg-muted text-xs">
              <div>
                <div className="font-semibold">{d.name}</div>
                <div className="text-muted-foreground">
                  {d.deviceType} • Last active: {new Date(d.lastActiveAt).toLocaleString()}
                </div>
              </div>
              {d.isRevoked ? (
                <span className="text-red-500 font-medium">Revoked</span>
              ) : (
                <button
                  onClick={() => revokeDevice(d.id)}
                  className="px-2.5 py-1 rounded border border-red-300 text-red-600 hover:bg-red-50 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
