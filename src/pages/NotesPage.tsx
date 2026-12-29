import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CheckSquare, Loader2, Pin, Plus, Sparkles, StickyNote, Trash2 } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createTask } from '../lib/firestore';
import { createNote, deleteNote, updateNote } from '../lib/firestoreExtended';
import { todayIsoDate } from '../utils/validation';

export const NotesPage: React.FC = () => {
  const { user, notes, setNotes, setTasks, notify } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [extractedActions, setExtractedActions] = useState<string[]>([]);

  const selectedNote = useMemo(() => notes.find((n) => n.id === selectedId) || null, [notes, selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...notes]
      .filter((n) =>
        !q ||
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      )
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [notes, search]);

  const startNew = () => {
    setSelectedId(null);
    setTitle('');
    setContent('');
    setTagsInput('');
    setExtractedActions([]);
    setPreviewMode(false);
  };

  const selectNote = (n: (typeof notes)[number]) => {
    setSelectedId(n.id);
    setTitle(n.title);
    setContent(n.content);
    setTagsInput(n.tags.join(', '));
    setExtractedActions([]);
    setPreviewMode(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim()) return;
    setSaving(true);
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12);
    try {
      if (selectedNote) {
        await updateNote(user.uid, selectedNote.id, { title: title.trim(), content, tags });
        setNotes((prev) =>
          prev.map((n) => (n.id === selectedNote.id ? { ...n, title: title.trim(), content, tags } : n))
        );
        notify('Note updated.', 'success');
      } else {
        const id = await createNote(user.uid, {
          title: title.trim(),
          content,
          tags,
          pinned: false,
        });
        setNotes((prev) => [{ id, title: title.trim(), content, tags, pinned: false }, ...prev]);
        setSelectedId(id);
        notify('Note saved.', 'success');
      }
    } catch {
      notify('Could not save note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSummarize = async () => {
    if (!user || !title.trim() || content.trim().length < 10) {
      notify('Write a title and at least 10 characters first.', 'error');
      return;
    }
    setSummarizing(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/summarize-note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ title: title.trim(), content }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not summarize note.');
      const summary = String(json.summary || '').trim();
      const aiTags = Array.isArray(json.tags) ? json.tags.map(String).slice(0, 8) : [];
      const mergedTags = Array.from(
        new Set([...tagsInput.split(',').map((t) => t.trim()).filter(Boolean), ...aiTags])
      ).slice(0, 12);
      setTagsInput(mergedTags.join(', '));
      setExtractedActions(Array.isArray(json.actionItems) ? json.actionItems.map(String).slice(0, 6) : []);

      if (selectedNote) {
        await updateNote(user.uid, selectedNote.id, { summary, tags: mergedTags });
        setNotes((prev) =>
          prev.map((n) => (n.id === selectedNote.id ? { ...n, summary, tags: mergedTags } : n))
        );
      } else {
        const id = await createNote(user.uid, {
          title: title.trim(),
          content,
          summary,
          tags: mergedTags,
          pinned: false,
        });
        setNotes((prev) => [{ id, title: title.trim(), content, summary, tags: mergedTags, pinned: false }, ...prev]);
        setSelectedId(id);
      }
      notify('AI summary and action items generated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Summarization failed.', 'error');
    } finally {
      setSummarizing(false);
    }
  };

  const handleTogglePin = async (note: (typeof notes)[number]) => {
    if (!user) return;
    const next = !note.pinned;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, pinned: next } : n)));
    try {
      await updateNote(user.uid, note.id, { pinned: next });
    } catch {
      setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, pinned: note.pinned } : n)));
    }
  };

  const handleDelete = async (noteId: string) => {
    if (!user) return;
    const snapshot = notes;
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (selectedId === noteId) startNew();
    try {
      await deleteNote(user.uid, noteId);
      notify('Note deleted.', 'info');
    } catch {
      setNotes(snapshot);
      notify('Failed to delete note.', 'error');
    }
  };

  const handlePushTask = async (actionText: string) => {
    if (!user) return;
    try {
      const id = await createTask(user.uid, {
        title: actionText.slice(0, 180),
        description: `Extracted from note: ${title}`,
        status: 'todo',
        priority: 'medium',
        category: 'Notes',
        dueDate: todayIsoDate(),
        source: 'smart_notes',
      });
      setTasks((prev) => [
        {
          id,
          title: actionText.slice(0, 180),
          description: `Extracted from note: ${title}`,
          status: 'todo',
          priority: 'medium',
          category: 'Notes',
          dueDate: todayIsoDate(),
        },
        ...prev,
      ]);
      setExtractedActions((prev) => prev.filter((a) => a !== actionText));
      notify('Action item added to Tasks.', 'success');
    } catch {
      notify('Could not create task.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Smart Notes"
        subtitle="Capture ideas in Markdown, organize with tags, and run one-click AI summarization and action-item extraction."
        actions={
          <button
            type="button"
            onClick={startNew}
            className="os-btn-primary px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Note
          </button>
        }
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-4 os-card p-4 space-y-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes or tags..."
            aria-label="Search notes"
            className="os-input w-full px-3.5 py-2 rounded-xl text-sm"
          />
          {filtered.length === 0 ? (
            <EmptyGlassState
              icon={StickyNote}
              title="No notes yet"
              description="Write your first smart note on the right to start organizing ideas."
            />
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filtered.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-2xl border transition-all ${
                    selectedId === n.id ? 'os-nav-active' : 'os-subpanel hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => selectNote(n)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-sm font-semibold truncate">{n.title}</div>
                      <p className={`text-xs line-clamp-2 mt-0.5 ${selectedId === n.id ? 'text-white/80' : 'text-muted'}`}>
                        {n.summary || n.content || 'Empty note'}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(n)}
                        aria-label={n.pinned ? 'Unpin note' : 'Pin note'}
                        className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
                      >
                        <Pin className={`w-3.5 h-3.5 ${n.pinned ? 'text-cyan-300 fill-cyan-300' : 'text-muted'}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(n.id)}
                        aria-label={`Delete '${n.title}'`}
                        className="p-1 rounded-lg hover:bg-rose-500/20 text-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>

        <form onSubmit={handleSave} className="lg:col-span-8 os-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Note title..."
              aria-label="Note title"
              className="os-input flex-1 min-w-[200px] px-4 py-2.5 rounded-xl font-display text-lg font-semibold"
              required
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewMode((p) => !p)}
                className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {previewMode ? 'Edit' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={handleSummarize}
                disabled={summarizing}
                className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {summarizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-cyan-400" />}
                AI Summarize
              </button>
            </div>
          </div>

          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="Tags (comma-separated, e.g., machine-learning, research, exam)"
            aria-label="Note tags"
            className="os-input w-full px-3.5 py-2 rounded-xl text-xs"
          />

          {selectedNote?.summary && (
            <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-400/30 space-y-1">
              <div className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-300 uppercase tracking-wider">
                AI Summary
              </div>
              <p className="text-xs leading-relaxed text-secondary">{selectedNote.summary}</p>
            </div>
          )}

          {extractedActions.length > 0 && (
            <div className="p-4 rounded-2xl os-subpanel space-y-2">
              <div className="text-xs font-semibold text-violet-600 dark:text-cyan-300">
                Extracted Action Items
              </div>
              <div className="space-y-1.5">
                {extractedActions.map((act, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate">{act}</span>
                    <button
                      type="button"
                      onClick={() => handlePushTask(act)}
                      className="os-btn-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <CheckSquare className="w-3 h-3" /> Add Task
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {previewMode ? (
            <div className="min-h-[260px] p-4 rounded-2xl os-subpanel os-prose text-sm">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{content || '*Nothing to preview yet.*'}</ReactMarkdown>
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write your note in Markdown..."
              aria-label="Note content"
              rows={11}
              className="os-input w-full p-4 rounded-2xl text-sm leading-relaxed resize-y"
            />
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="os-btn-primary px-6 py-2.5 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : selectedNote ? 'Save Changes' : 'Create Note'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
