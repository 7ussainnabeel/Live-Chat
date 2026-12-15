import React, { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Inbox,
  Bot,
  BookOpen,
  Users,
  UserCog,
  BarChart3,
  Plug,
  Palette,
  Settings,
  Sun,
  Moon,
  LogOut,
  WifiOff,
} from 'lucide-react';
import { apiFetch, useAppStore } from './store/appStore';
import { AuthPage } from './components/AuthPage';
import { InboxView } from './components/InboxView';
import { DashboardView } from './components/DashboardView';
import { AiAgentsView } from './components/AiAgentsView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { CustomersView } from './components/CustomersView';
import { TeamsView } from './components/TeamsView';
import { IntegrationsView } from './components/IntegrationsView';
import { BrandingView } from './components/BrandingView';
import { SettingsView } from './components/SettingsView';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'ai-agents', label: 'AI Agents', icon: Bot },
  { id: 'knowledge', label: 'AI Knowledge Base', icon: BookOpen },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'teams', label: 'Teams', icon: UserCog },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'branding', label: 'Branding', icon: Palette },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const;

export function App() {
  const {
    user,
    darkMode,
    isOnline,
    activeNav,
    setActiveNav,
    toggleDarkMode,
    logout,
    connectSocket,
    setOnline,
  } = useAppStore();

  const { data: orgSettings } = useQuery({
    queryKey: ['org-settings'],
    enabled: Boolean(user),
    queryFn: () =>
      apiFetch<{ companyName?: string; logoUrl?: string | null; primaryColor?: string }>('/org/settings'),
  });

  useEffect(() => {
    const brandName = orgSettings?.companyName?.trim();
    if (brandName) {
      document.title = `${brandName} — Live Chat`;
    }
    if (orgSettings?.logoUrl) {
      let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = orgSettings.logoUrl;
    }
  }, [orgSettings]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    if (user) connectSocket();
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user, darkMode, connectSocket, setOnline]);

  if (!user) {
    return <AuthPage />;
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-background text-foreground">
      {/* Main Sidebar */}
      <aside className="w-60 border-r border-border bg-card flex flex-col justify-between shrink-0">
        <div>
          <div className="h-14 px-4 border-b border-border flex items-center gap-2 font-bold text-base">
            {orgSettings?.logoUrl ? (
              <img
                src={orgSettings.logoUrl}
                alt={orgSettings.companyName || 'Logo'}
                className="h-7 w-7 rounded-lg object-cover shrink-0"
              />
            ) : (
              <span className="h-7 w-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center text-xs shrink-0">
                {(orgSettings?.companyName || 'OC').slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="truncate">{orgSettings?.companyName || 'OmniChat AI'}</span>
          </div>
          <nav className="p-2 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveNav(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-border space-y-2">
          {!isOnline && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-xs flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" /> Offline Mode
            </div>
          )}
          <div className="flex items-center justify-between px-2">
            <div className="text-xs truncate">
              <div className="font-semibold">{user.firstName} {user.lastName}</div>
              <div className="text-muted-foreground">{user.role}</div>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={toggleDarkMode} className="p-1.5 rounded-lg hover:bg-muted" title="Toggle theme">
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button onClick={logout} className="p-1.5 rounded-lg hover:bg-muted text-red-500" title="Sign out">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 h-full overflow-hidden">
        {(activeNav === 'dashboard' || activeNav === 'reports') && <DashboardView />}
        {activeNav === 'inbox' && <InboxView />}
        {activeNav === 'ai-agents' && <AiAgentsView />}
        {activeNav === 'knowledge' && <KnowledgeBaseView />}
        {activeNav === 'customers' && <CustomersView />}
        {activeNav === 'teams' && <TeamsView />}
        {activeNav === 'integrations' && <IntegrationsView />}
        {activeNav === 'branding' && <BrandingView />}
        {activeNav === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

export default App;
