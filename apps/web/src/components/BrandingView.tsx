import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Palette, Upload, Check, Globe, Trash2 } from 'lucide-react';
import { apiFetch } from '../store/appStore';

interface OrgSettings {
  companyName: string;
  logoUrl?: string | null;
  primaryColor?: string;
  accentColor?: string;
}

export const BrandingView: React.FC = () => {
  const qc = useQueryClient();
  const { data: settings } = useQuery({
    queryKey: ['org-settings'],
    queryFn: () => apiFetch<OrgSettings>('/org/settings'),
  });

  const [companyName, setCompanyName] = useState('OmniChat AI');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#2563EB');
  const [accentColor, setAccentColor] = useState('#7C3AED');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setCompanyName(settings.companyName || 'OmniChat AI');
    setLogoUrl(settings.logoUrl || '');
    setPrimaryColor(settings.primaryColor || '#2563EB');
    setAccentColor(settings.accentColor || '#7C3AED');
  }, [settings]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(false);
    try {
      await apiFetch('/org/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          companyName: companyName.trim() || 'OmniChat AI',
          logoUrl: logoUrl.trim() || null,
          primaryColor,
          accentColor,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['org-settings'] });
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Palette className="w-6 h-6 text-primary" /> Branding, Logo & Favicon
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Customize your workspace name, logo, and brand colors. Your uploaded logo is automatically used as the browser favicon.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
        <form onSubmit={handleSave} className="p-5 rounded-xl border border-border bg-card space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold">Workspace / Brand Name</label>
            <input
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="OmniChat AI"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold block">Logo & Favicon Image</label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="px-3 py-2 rounded-lg border border-border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-muted cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Upload Logo
                <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
              </label>
              {logoUrl && (
                <button
                  type="button"
                  onClick={() => setLogoUrl('')}
                  className="px-3 py-2 rounded-lg border border-red-200 text-red-500 text-xs inline-flex items-center gap-1 hover:bg-red-500/10"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Logo
                </button>
              )}
            </div>
            <input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="Or paste an image URL (https://...)"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Primary Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-12 rounded border border-border bg-background cursor-pointer"
                />
                <input
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Accent Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-9 w-12 rounded border border-border bg-background cursor-pointer"
                />
                <input
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Branding'}
            </button>
            {savedMsg && <span className="text-xs text-emerald-500 font-medium">Saved & favicon updated!</span>}
          </div>
        </form>

        {/* Live Preview */}
        <div className="p-5 rounded-xl border border-border bg-card space-y-5">
          <h2 className="font-semibold text-sm">Live Preview</h2>

          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Sidebar Header</div>
            <div className="h-14 px-4 rounded-lg border border-border bg-background flex items-center gap-2.5 font-bold text-base">
              {logoUrl ? (
                <img src={logoUrl} alt={companyName} className="h-7 w-7 rounded-lg object-cover" />
              ) : (
                <span
                  className="h-7 w-7 rounded-lg text-white flex items-center justify-center text-xs"
                  style={{ backgroundColor: primaryColor }}
                >
                  {companyName.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="truncate">{companyName || 'OmniChat AI'}</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-muted-foreground">Browser Tab & Favicon</div>
            <div className="px-3 py-2 rounded-t-lg border border-border bg-muted/60 inline-flex items-center gap-2 max-w-full">
              {logoUrl ? (
                <img src={logoUrl} alt="Favicon" className="w-4 h-4 rounded-sm object-cover shrink-0" />
              ) : (
                <Globe className="w-4 h-4 text-muted-foreground shrink-0" />
              )}
              <span className="text-xs font-medium truncate">{companyName || 'OmniChat AI'} — Live Chat</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
