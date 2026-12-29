import React, { useMemo, useState } from 'react';
import { BrainCircuit, Clock, LayoutGrid, Plus, Search, Trash2 } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { createMemory, deleteMemory, updateMemory } from '../lib/firestore';
import { memorySchema } from '../utils/validation';
import type { MemoryCategory, MemoryItem } from '../types/lifeos';

const CATEGORIES: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'goal', label: 'Goals' },
  { id: 'preference', label: 'Preferences' },
  { id: 'fact', label: 'Facts' },
  { id: 'workflow', label: 'Workflows' },
];

export const MemoryPage: React.FC = () => {
  const { user, memories, setMemories, notify } = useApp();
  const [filter, setFilter] = useState<'all' | MemoryCategory>('all');
  const [search, setSearch] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [importance, setImportance] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'timeline'>('grid');

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (filter !== 'all' && m.category !== filter) return false;
      if (q && !m.content.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [memories, filter, search]);

  const timelineGroups = useMemo(() => {
    const groups = new Map<string, MemoryItem[]>();
    visible.forEach((m) => {
      let label = 'Recent Memories';
      const ts = m.createdAt as { seconds?: number; toDate?: () => Date } | string | undefined;
      if (ts && typeof ts === 'object' && typeof ts.toDate === 'function') {
        label = ts.toDate().toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      } else if (ts && typeof ts === 'object' && typeof ts.seconds === 'number') {
        label = new Date(ts.seconds * 1000).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      } else if (typeof ts === 'string' && ts.length >= 7) {
        label = ts.slice(0, 7);
      }
      const list = groups.get(label) || [];
      list.push(m);
      groups.set(label, list);
    });
    return Array.from(groups.entries());
  }, [visible]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    const parsed = memorySchema.safeParse({
      content,
      category,
      importance,
      source: 'Manual entry',
      active: true,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Enter a valid memory.');
      return;
    }
    setSaving(true);
    try {
      const id = await createMemory(user.uid, parsed.data);
      setMemories((prev) => [{ id, ...parsed.data }, ...prev]);
      setContent('');
      notify('Memory saved for future AI context.', 'success');
    } catch {
      setError('Could not save memory.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (item: MemoryItem) => {
    if (!user) return;
    const prevActive = item.active;
    const next = !prevActive;
    setMemories((prev) => prev.map((m) => (m.id === item.id ? { ...m, active: next } : m)));
    try {
      await updateMemory(user.uid, item.id, { active: next });
    } catch {
      setMemories((prev) => prev.map((m) => (m.id === item.id ? { ...m, active: prevActive } : m)));
      notify('Failed to update memory.', 'error');
    }
  };

  const handleDelete = async (item: MemoryItem) => {
    if (!user) return;
    setMemories((prev) => prev.filter((m) => m.id !== item.id));
    try {
      await deleteMemory(user.uid, item.id);
      notify('Memory deleted.', 'info');
    } catch {
      setMemories((prev) => [item, ...prev]);
      notify('Could not delete memory.', 'error');
    }
  };

  const toneByCat: Record<MemoryCategory, 'violet' | 'blue' | 'cyan' | 'emerald'> = {
    goal: 'cyan',
    preference: 'violet',
    fact: 'blue',
    workflow: 'emerald',
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Memory"
        subtitle="Curate what LifeOS AI remembers about your goals, habits, and preferences across chats and agents."
      />

      <form onSubmit={handleAdd} className="os-card p-6 space-y-4">
        <h2 className="font-display text-base font-semibold">Add a Memory</h2>
        {error && <p className="text-xs text-rose-500 dark:text-rose-300">{error}</p>}
        <textarea
          rows={2}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Example: I prefer deep-work study blocks between 8 AM and 11 AM and concise bulleted explanations."
          aria-label="Memory content"
          className="os-input w-full px-4 py-3 rounded-2xl text-sm resize-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryCategory)}
              aria-label="Memory category"
              className="os-input px-3.5 py-2 rounded-xl text-sm"
            >
              <option value="preference">Preference</option>
              <option value="goal">Goal</option>
              <option value="fact">Fact</option>
              <option value="workflow">Workflow</option>
            </select>
            <label className="text-xs text-muted flex items-center gap-2">
              Importance
              <input
                type="range"
                min={1}
                max={5}
                value={importance}
                onChange={(e) => setImportance(Number(e.target.value))}
                className="accent-violet-500"
              />
              <span className="font-mono tabular-nums text-[var(--text-primary)]">{importance}/5</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving || !content.trim()}
            className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Memory'}</span>
          </button>
        </div>
      </form>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass w-fit flex-wrap">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilter(c.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                filter === c.id ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'grid' ? 'os-nav-active' : 'text-muted'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'timeline' ? 'os-nav-active' : 'text-muted'
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Timeline
            </button>
          </div>

          <div className="relative sm:w-64">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search memories..."
              aria-label="Search memories"
              className="os-input w-full pl-9 pr-3.5 py-2 rounded-2xl text-sm"
            />
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="os-card">
          <EmptyGlassState
            icon={BrainCircuit}
            title="No memories found"
            description="Save preferences above so your assistant adapts to your goals and style automatically."
          />
        </div>
      ) : viewMode === 'timeline' ? (
        <div className="space-y-6">
          {timelineGroups.map(([groupLabel, items]) => (
            <div key={groupLabel} className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-cyan-400 font-mono">
                {groupLabel} ({items.length})
              </div>
              <div className="border-l border-cyan-400/30 pl-5 space-y-3 ml-2">
                {items.map((m) => (
                  <article key={m.id} className="relative os-card p-4 space-y-2">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full bg-cyan-400 absolute -left-[26px] top-5 ring-4 ring-[#080b16]"
                    />
                    <div className="flex items-start justify-between gap-3">
                      <p className={`text-sm leading-relaxed flex-1 ${m.active ? '' : 'opacity-50'}`}>{m.content}</p>
                      <button
                        type="button"
                        onClick={() => handleDelete(m)}
                        aria-label="Delete memory"
                        className="p-1 text-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted">
                      <span className="capitalize font-medium text-cyan-300">{m.category}</span>
                      <span>·</span>
                      <span className="font-mono">P{m.importance}</span>
                      <span>·</span>
                      <span>{m.source}</span>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {visible.map((m) => (
            <article key={m.id} className="os-card-interactive p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <GlassIconBadge icon={BrainCircuit} tone={toneByCat[m.category]} size="sm" />
                <p className={`text-sm leading-relaxed flex-1 ${m.active ? '' : 'opacity-50'}`}>{m.content}</p>
              </div>
              <div className="flex items-center justify-between gap-3 pt-3 border-t os-divider">
                <div className="text-xs text-muted flex items-center gap-2 flex-wrap">
                  <span className="capitalize font-medium text-violet-600 dark:text-cyan-300">{m.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">P{m.importance}</span>
                  <span aria-hidden="true">·</span>
                  <span>{m.source}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleActive(m)}
                    className={`text-xs font-medium px-3 py-1 rounded-xl border cursor-pointer transition-colors ${
                      m.active
                        ? 'border-cyan-400/40 text-cyan-600 dark:text-cyan-300 bg-cyan-400/12'
                        : 'border-[var(--border-hairline)] text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m.active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(m)}
                    aria-label="Delete memory"
                    className="p-1.5 rounded-lg text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
