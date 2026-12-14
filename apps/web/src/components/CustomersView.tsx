import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Download, Plus } from 'lucide-react';
import { apiFetch } from '../store/appStore';

export const CustomersView: React.FC = () => {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const { data } = useQuery({
    queryKey: ['customers', search],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          name: string;
          email?: string;
          phone?: string;
          country?: string;
          tags: string[];
          _count: { conversations: number };
        }>;
      }>(`/customers?search=${encodeURIComponent(search)}`),
  });

  const createCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await apiFetch('/customers', {
      method: 'POST',
      body: JSON.stringify({ name, email, phone }),
    });
    setName('');
    setEmail('');
    setPhone('');
    qc.invalidateQueries({ queryKey: ['customers'] });
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Customer CRM</h1>
        <a
          href="/api/customers/export/csv"
          className="px-3 py-2 rounded-lg border border-border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-muted"
        >
          <Download className="w-4 h-4" /> Export CSV
        </a>
      </div>

      <form onSubmit={createCustomer} className="p-4 rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-4 gap-3">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Customer Name"
          className="px-3 py-2 text-sm rounded-lg border border-border bg-background"
        />
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          className="px-3 py-2 text-sm rounded-lg border border-border bg-background"
        />
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Phone (+15551234567)"
          className="px-3 py-2 text-sm rounded-lg border border-border bg-background"
        />
        <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-1">
          <Plus className="w-4 h-4" /> Add Customer
        </button>
      </form>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customers..."
          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-card"
        />
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="text-left p-3">Name</th>
              <th className="text-left p-3">Email</th>
              <th className="text-left p-3">Phone</th>
              <th className="text-left p-3">Conversations</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(data?.items || []).map((c) => (
              <tr key={c.id} className="hover:bg-muted/40">
                <td className="p-3 font-medium">{c.name}</td>
                <td className="p-3 text-muted-foreground">{c.email || '—'}</td>
                <td className="p-3 text-muted-foreground">{c.phone || '—'}</td>
                <td className="p-3">{c._count.conversations}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
