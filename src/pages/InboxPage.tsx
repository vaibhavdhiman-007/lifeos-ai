import React, { useMemo, useState } from 'react';
import {
  Archive,
  BrainCircuit,
  CalendarPlus,
  CheckSquare,
  Inbox,
  Loader2,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassStatCard, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createEvent, createMemory, createTask } from '../lib/firestore';
import { createInboxItem, createNote, deleteInboxItem, updateInboxItem } from '../lib/firestoreExtended';
import { todayIsoDate } from '../utils/validation';
import type { InboxItem, TaskPriority } from '../types/lifeos';

export const InboxPage: React.FC = () => {
  const {
    user,
    inboxItems,
    setInboxItems,
    setTasks,
    setNotes,
    setMemories,
    setEvents,
    notify,
  } = useApp();

  const [content, setContent] = useState('');
  const [source, setSource] = useState<InboxItem['source']>('manual');
  const [filter, setFilter] = useState<'all' | 'unprocessed' | 'triaged' | 'archived'>('unprocessed');
  const [saving, setSaving] = useState(false);
  const [triagingId, setTriagingId] = useState<string | null>(null);

  const stats = useMemo(
    () => ({
      unprocessed: inboxItems.filter((i) => i.status === 'unprocessed').length,
      triaged: inboxItems.filter((i) => i.status === 'triaged').length,
      archived: inboxItems.filter((i) => i.status === 'archived').length,
    }),
    [inboxItems]
  );

  const visible = useMemo(
    () => (filter === 'all' ? inboxItems : inboxItems.filter((i) => i.status === filter)),
    [inboxItems, filter]
  );

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !content.trim()) return;
    setSaving(true);
    try {
      const obj: Omit<InboxItem, 'id' | 'createdAt' | 'updatedAt'> = {
        content: content.trim(),
        source,
        status: 'unprocessed',
      };
      const id = await createInboxItem(user.uid, obj);
      setInboxItems((prev) => [{ id, ...obj }, ...prev]);
      setContent('');
      notify('Captured to Smart Inbox.', 'success');
    } catch {
      notify('Could not capture item.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAiTriage = async (item: InboxItem) => {
    if (!user) return;
    setTriagingId(item.id);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/triage-inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ content: item.content, source: item.source }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Triage failed.');
      const patch = {
        summary: String(data.summary || '').slice(0, 600),
        suggestedCategory: String(data.suggestedCategory || 'General').slice(0, 64),
        suggestedPriority: (data.suggestedPriority === 'high' || data.suggestedPriority === 'low'
          ? data.suggestedPriority
          : 'medium') as TaskPriority,
        suggestedAction: (['task', 'note', 'memory', 'event', 'archive'].includes(data.suggestedAction)
          ? data.suggestedAction
          : 'task') as InboxItem['suggestedAction'],
      };
      await updateInboxItem(user.uid, item.id, patch);
      setInboxItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));
      notify('AI triage suggestion ready.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Triage failed.', 'error');
    } finally {
      setTriagingId(null);
    }
  };

  const handleRouteItem = async (
    item: InboxItem,
    dest: 'task' | 'note' | 'memory' | 'event' | 'archive'
  ) => {
    if (!user) return;
    const today = todayIsoDate();
    try {
      if (dest === 'task') {
        const obj = {
          title: (item.summary || item.content).slice(0, 140),
          description: item.content,
          status: 'todo' as const,
          priority: item.suggestedPriority || 'medium',
          category: item.suggestedCategory || 'Inbox',
          source: 'smart_inbox',
        };
        const id = await createTask(user.uid, obj);
        setTasks((prev) => [{ id, ...obj }, ...prev]);
      } else if (dest === 'note') {
        const obj = {
          title: (item.summary || item.content).slice(0, 100),
          content: item.content,
          tags: item.suggestedCategory ? [item.suggestedCategory.toLowerCase()] : ['inbox'],
          pinned: false,
        };
        const id = await createNote(user.uid, obj);
        setNotes((prev) => [{ id, ...obj }, ...prev]);
      } else if (dest === 'memory') {
        const obj = {
          content: item.content.slice(0, 900),
          category: 'fact' as const,
          importance: 3,
          source: 'smart_inbox',
          active: true,
        };
        const id = await createMemory(user.uid, obj);
        setMemories((prev) => [{ id, ...obj }, ...prev]);
      } else if (dest === 'event') {
        const obj = {
          title: (item.summary || item.content).slice(0, 120),
          description: item.content,
          date: today,
          startTime: '10:00',
          endTime: '11:00',
          color: 'blue' as const,
        };
        const id = await createEvent(user.uid, obj);
        setEvents((prev) => [...prev, { id, ...obj }]);
      }

      const nextStatus = dest === 'archive' ? 'archived' : 'triaged';
      await updateInboxItem(user.uid, item.id, { status: nextStatus, suggestedAction: dest });
      setInboxItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status: nextStatus, suggestedAction: dest } : i))
      );
      notify(dest === 'archive' ? 'Archived.' : `Converted to ${dest}.`, 'success');
    } catch {
      notify('Could not process inbox item.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setInboxItems((prev) => prev.filter((i) => i.id !== id));
    try {
      await deleteInboxItem(user.uid, id);
      notify('Item deleted.', 'info');
    } catch {
      notify('Could not delete item.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Inbox"
        subtitle="Capture raw thoughts, emails, clips, or snippets. Let AI categorize and route them with one click."
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassStatCard label="Unprocessed" value={stats.unprocessed} icon={Inbox} tone="cyan" />
        <GlassStatCard label="Triaged" value={stats.triaged} icon={Sparkles} tone="violet" />
        <GlassStatCard label="Archived" value={stats.archived} icon={Archive} tone="emerald" />
      </div>

      {/* Capture Form */}
      <form onSubmit={handleCapture} className="os-card p-5 space-y-3">
        <textarea
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Dump an idea, email excerpt, link note, or reminder to triage later..."
          className="os-input w-full px-4 py-3 rounded-2xl text-sm resize-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="inbox-src" className="text-xs text-muted">Source:</label>
            <select
              id="inbox-src"
              value={source}
              onChange={(e) => setSource(e.target.value as InboxItem['source'])}
              className="os-input px-3 py-1.5 rounded-xl text-xs"
            >
              <option value="manual">Manual Note</option>
              <option value="email">Email Snippet</option>
              <option value="voice">Voice Capture</option>
              <option value="clip">Web Clip</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={saving || !content.trim()}
            className="os-btn-primary px-5 py-2 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            Capture Item
          </button>
        </div>
      </form>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(['unprocessed', 'triaged', 'archived', 'all'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer border transition-colors ${
              filter === f
                ? 'os-nav-active'
                : 'os-subpanel text-secondary hover:text-[var(--text-primary)]'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Items List */}
      <div className="os-card divide-y divide-[var(--border-hairline)]">
        {visible.length === 0 ? (
          <EmptyGlassState
            icon={Inbox}
            title="Inbox clear"
            description="No items match this filter. Capture anything above to keep your mind clear."
          />
        ) : (
          visible.map((item) => (
            <div key={item.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-muted uppercase">
                    <span>{item.source}</span>
                    {item.suggestedCategory && (
                      <span className="text-cyan-400">· {item.suggestedCategory}</span>
                    )}
                    {item.suggestedPriority && (
                      <span
                        className={
                          item.suggestedPriority === 'high'
                            ? 'text-rose-400'
                            : item.suggestedPriority === 'medium'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }
                      >
                        · {item.suggestedPriority}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                    {item.content}
                  </p>
                  {item.summary && (
                    <div className="p-2.5 rounded-xl os-subpanel text-xs text-secondary">
                      <span className="font-semibold text-cyan-400">AI Summary:</span> {item.summary}
                      {item.suggestedAction && (
                        <span className="ml-2 font-mono text-muted">
                          (Suggested: {item.suggestedAction})
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  aria-label="Delete inbox item"
                  className="p-2 rounded-xl text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={triagingId === item.id}
                  onClick={() => handleAiTriage(item)}
                  className="os-btn-primary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {triagingId === item.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  AI Triage
                </button>
                <button
                  type="button"
                  onClick={() => handleRouteItem(item, 'task')}
                  className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-cyan-400" /> To Task
                </button>
                <button
                  type="button"
                  onClick={() => handleRouteItem(item, 'note')}
                  className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <StickyNote className="w-3.5 h-3.5 text-amber-400" /> To Note
                </button>
                <button
                  type="button"
                  onClick={() => handleRouteItem(item, 'memory')}
                  className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BrainCircuit className="w-3.5 h-3.5 text-violet-400" /> To Memory
                </button>
                <button
                  type="button"
                  onClick={() => handleRouteItem(item, 'event')}
                  className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CalendarPlus className="w-3.5 h-3.5 text-blue-400" /> To Event
                </button>
                {item.status !== 'archived' && (
                  <button
                    type="button"
                    onClick={() => handleRouteItem(item, 'archive')}
                    className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5 text-muted" /> Archive
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
