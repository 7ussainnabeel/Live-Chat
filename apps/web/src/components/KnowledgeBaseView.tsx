import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Upload, Search } from 'lucide-react';
import { apiFetch } from '../store/appStore';

export const KnowledgeBaseView: React.FC = () => {
  const qc = useQueryClient();
  const [selectedKb, setSelectedKb] = useState<string>('');
  const [kbName, setKbName] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docText, setDocText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ documentTitle: string; content: string; score: number }>>([]);

  const { data: kbs = [] } = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: () => apiFetch<Array<{ id: string; name: string; _count: { documents: number } }>>('/ai/knowledge-bases'),
  });

  const activeKbId = selectedKb || kbs[0]?.id || '';

  const { data: docs = [] } = useQuery({
    queryKey: ['kb-docs', activeKbId],
    enabled: Boolean(activeKbId),
    queryFn: () =>
      apiFetch<Array<{ id: string; title: string; sourceType: string; status: string; chunkCount: number; isEnabled: boolean }>>(
        `/ai/knowledge-bases/${activeKbId}/documents`,
      ),
  });

  const createKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kbName.trim()) return;
    await apiFetch('/ai/knowledge-bases', {
      method: 'POST',
      body: JSON.stringify({ name: kbName.trim() }),
    });
    setKbName('');
    qc.invalidateQueries({ queryKey: ['knowledge-bases'] });
  };

  const addTextDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeKbId || !docTitle.trim() || !docText.trim()) return;
    await apiFetch(`/ai/knowledge-bases/${activeKbId}/documents/text`, {
      method: 'POST',
      body: JSON.stringify({ title: docTitle, content: docText }),
    });
    setDocTitle('');
    setDocText('');
    qc.invalidateQueries({ queryKey: ['kb-docs', activeKbId] });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeKbId) return;
    const form = new FormData();
    form.append('file', file);
    form.append('title', file.name);
    await apiFetch(`/ai/knowledge-bases/${activeKbId}/documents/upload`, {
      method: 'POST',
      body: form,
    });
    qc.invalidateQueries({ queryKey: ['kb-docs', activeKbId] });
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<Array<{ documentTitle: string; content: string; score: number }>>(
      `/ai/knowledge-bases/search?q=${encodeURIComponent(searchQuery)}`,
    );
    setSearchResults(res);
  };

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full">
      <h1 className="text-2xl font-bold">AI Knowledge Base & RAG</h1>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="p-4 rounded-xl border border-border bg-card space-y-4">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-primary" /> Knowledge Bases
          </h2>
          <form onSubmit={createKb} className="flex gap-2">
            <input
              value={kbName}
              onChange={(e) => setKbName(e.target.value)}
              placeholder="New KB name..."
              className="flex-1 px-2.5 py-1.5 text-sm rounded-lg border border-border bg-background"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm">
              <Plus className="w-4 h-4" />
            </button>
          </form>
          <div className="space-y-1">
            {kbs.map((kb) => (
              <button
                key={kb.id}
                onClick={() => setSelectedKb(kb.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center justify-between ${
                  activeKbId === kb.id ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-muted'
                }`}
              >
                <span>{kb.name}</span>
                <span className="text-xs text-muted-foreground">{kb._count.documents} docs</span>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {activeKbId && (
            <div className="p-4 rounded-xl border border-border bg-card space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-sm">Add Knowledge Document</h2>
                <label className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium cursor-pointer hover:bg-muted inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" /> Upload PDF/DOCX/XLSX/CSV/TXT
                  <input type="file" className="hidden" onChange={handleFileUpload} />
                </label>
              </div>
              <form onSubmit={addTextDoc} className="space-y-2">
                <input
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Document / FAQ Title"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background"
                />
                <textarea
                  rows={3}
                  value={docText}
                  onChange={(e) => setDocText(e.target.value)}
                  placeholder="Paste policy, product info, or FAQ content..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium">
                  Index Document
                </button>
              </form>
            </div>
          )}

          <div className="p-4 rounded-xl border border-border bg-card space-y-3">
            <h2 className="font-semibold text-sm">Indexed Documents</h2>
            {docs.map((d) => (
              <div key={d.id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted text-xs">
                <div>
                  <span className="font-medium">{d.title}</span>{' '}
                  <span className="text-muted-foreground">({d.sourceType} • {d.chunkCount} chunks)</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                  {d.status}
                </span>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl border border-border bg-card space-y-3">
            <form onSubmit={runSearch} className="flex gap-2">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Test semantic RAG retrieval..."
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-border bg-background"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm inline-flex items-center gap-1">
                <Search className="w-4 h-4" /> Search
              </button>
            </form>
            {searchResults.map((r, i) => (
              <div key={i} className="p-3 rounded-lg bg-muted text-xs space-y-1">
                <div className="font-semibold">{r.documentTitle}</div>
                <p className="text-muted-foreground">{r.content.slice(0, 240)}...</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
