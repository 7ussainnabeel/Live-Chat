import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, MessageSquare, Users, Cpu, Radio, CheckCircle } from 'lucide-react';
import { apiFetch } from '../store/appStore';

interface OverviewResponse {
  general: {
    totalConversations: number;
    activeConversations: number;
    unassignedConversations: number;
    resolvedConversations: number;
    unreadConversations: number;
    totalCustomers: number;
    connectedChannels: number;
    onlineAgents: number;
  };
  ai: {
    aiOwnedConversations: number;
    aiEscalations: number;
    totalAiRequests: number;
    totalTokens: number;
    estimatedCostUsd: number;
    avgLatencyMs: number;
  };
  human: {
    humanOwnedConversations: number;
  };
  channels: Array<{ channel: string; conversations: number }>;
}

export const DashboardView: React.FC = () => {
  const { data } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/analytics/overview'),
  });

  const g = data?.general;
  const ai = data?.ai;

  const cards = [
    { label: 'Total Conversations', value: g?.totalConversations ?? 0, icon: MessageSquare },
    { label: 'Active Conversations', value: g?.activeConversations ?? 0, icon: Radio },
    { label: 'Resolved', value: g?.resolvedConversations ?? 0, icon: CheckCircle },
    { label: 'Total Customers', value: g?.totalCustomers ?? 0, icon: Users },
    { label: 'AI-Managed', value: ai?.aiOwnedConversations ?? 0, icon: Bot },
    { label: 'AI Tokens Used', value: ai?.totalTokens ?? 0, icon: Cpu },
  ];

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div>
        <h1 className="text-2xl font-bold">Analytics & Overview</h1>
        <p className="text-sm text-muted-foreground">
          Real-time metrics across channels, human agents, and AI orchestration
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="p-4 rounded-xl border border-border bg-card flex items-center justify-between">
              <div>
                <div className="text-xs text-muted-foreground">{c.label}</div>
                <div className="text-2xl font-bold mt-1">{c.value.toLocaleString()}</div>
              </div>
              <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-border bg-card space-y-3">
          <h2 className="font-semibold text-sm">AI Performance & Cost</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-lg bg-muted">
              <div className="text-xs text-muted-foreground">AI Requests</div>
              <div className="font-semibold text-lg">{ai?.totalAiRequests ?? 0}</div>
            </div>
            <div className="p-3 rounded-lg bg-muted">
              <div className="text-xs text-muted-foreground">Escalations to Human</div>
              <div className="font-semibold text-lg">{ai?.aiEscalations ?? 0}</div>
            </div>
            <div className="p-3 rounded-lg bg-muted">
              <div className="text-xs text-muted-foreground">Estimated AI Cost</div>
              <div className="font-semibold text-lg">${ai?.estimatedCostUsd ?? 0}</div>
            </div>
            <div className="p-3 rounded-lg bg-muted">
              <div className="text-xs text-muted-foreground">Avg Latency</div>
              <div className="font-semibold text-lg">{ai?.avgLatencyMs ?? 0} ms</div>
            </div>
          </div>
        </div>

        <div className="p-5 rounded-xl border border-border bg-card space-y-3">
          <h2 className="font-semibold text-sm">Channel Distribution</h2>
          <div className="space-y-2">
            {(data?.channels || []).length === 0 ? (
              <div className="text-xs text-muted-foreground">No channel conversations yet</div>
            ) : (
              data?.channels.map((ch) => (
                <div key={ch.channel} className="flex items-center justify-between p-2.5 rounded-lg bg-muted text-sm">
                  <span className="font-medium">{ch.channel}</span>
                  <span className="font-bold">{ch.conversations}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
