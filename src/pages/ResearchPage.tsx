import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookmarkPlus, ExternalLink, Globe, Loader2, Search, Trash2 } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createResearchSource, deleteResearchSource } from '../lib/firestoreExtended';
import { isSafeHttpUrl } from '../utils/validation';

export const ResearchPage: React.FC = () => {
  const { user, researchSources, setResearchSources, notify } = useApp();
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState('General');
  const [searching, setSearching] = useState(false);
  const [synthesis, setSynthesis] = useState('');
  const [webSources, setWebSources] = useState<Array<{ url: string; title?: string }>>([]);

  // Manual source form
  const [mTitle, setMTitle] = useState('');
  const [mUrl, setMUrl] = useState('');
  const [mExcerpt, setMExcerpt] = useState('');
  const [activeCollection, setActiveCollection] = useState('All');

  const collections = useMemo(() => {
    const set = new Set(['All', ...researchSources.map((s) => s.collection)]);
    return Array.from(set);
  }, [researchSources]);

  const filtered = useMemo(
    () => (activeCollection === 'All' ? researchSources : researchSources.filter((s) => s.collection === activeCollection)),
    [researchSources, activeCollection]
  );

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || searching) return;
    setSearching(true);
    setSynthesis('');
    setWebSources([]);
    try {
      const authHeaders = await getAuthHeaders();
      const savedNotes = researchSources
        .filter((s) => s.collection === collection)
        .slice(0, 5)
        .map((s) => `- ${s.title}: ${s.excerpt}`)
        .join('\n');
      const res = await fetch('/api/ai/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ query: query.trim(), collection, savedNotes: savedNotes || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Research synthesis failed.');
      setSynthesis(String(json.synthesis || ''));
      setWebSources(Array.isArray(json.sources) ? json.sources.filter((s: { url?: string }) => isSafeHttpUrl(s.url)) : []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Research failed.', 'error');
    } finally {
      setSearching(false);
    }
  };

  const saveSource = async (title: string, url?: string, excerpt = '') => {
    if (!user) return;
    const safeUrl = url && isSafeHttpUrl(url) ? url : undefined;
    try {
      const id = await createResearchSource(user.uid, {
        title: title.slice(0, 240),
        url: safeUrl,
        collection: collection.trim() || 'General',
        excerpt: excerpt.slice(0, 1800),
        notes: '',
        tags: [],
      });
      setResearchSources((prev) => [{ id, title, url: safeUrl, collection: collection.trim() || 'General', excerpt, notes: '', tags: [] }, ...prev]);
      notify('Source saved to collection.', 'success');
    } catch {
      notify('Could not save source.', 'error');
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim()) return;
    if (mUrl.trim() && !isSafeHttpUrl(mUrl.trim())) {
      notify('Enter a valid http:// or https:// URL.', 'error');
      return;
    }
    await saveSource(mTitle.trim(), mUrl.trim() || undefined, mExcerpt.trim());
    setMTitle('');
    setMUrl('');
    setMExcerpt('');
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    const snap = researchSources;
    setResearchSources((prev) => prev.filter((s) => s.id !== id));
    await deleteResearchSource(user.uid, id).catch(() => setResearchSources(snap));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Research Workspace"
        subtitle="Run live web-grounded research briefings, organize cited sources into collections, and synthesize findings."
      />

      <section className="os-card p-5 space-y-4">
        <form onSubmit={handleResearch} className="space-y-3">
          <div className="grid sm:grid-cols-12 gap-2.5">
            <input type="text" value={collection} onChange={(e) => setCollection(e.target.value)} placeholder="Collection (e.g., AI Papers)" aria-label="Research collection" className="sm:col-span-3 os-input px-3.5 py-2.5 rounded-xl text-sm" />
            <div className="sm:col-span-9 os-chat-input-shell">
              <div className="os-chat-input-inner flex items-center gap-2 p-1.5">
                <Search className="w-4 h-4 text-cyan-400 ml-2 shrink-0" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ask a research question (uses live Google Search citations)..."
                  aria-label="Research query"
                  className="flex-1 bg-transparent px-2 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                <button type="submit" disabled={searching || !query.trim()} className="os-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap">
                  {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  {searching ? 'Researching...' : 'Synthesize'}
                </button>
              </div>
            </div>
          </div>
        </form>

        {synthesis && (
          <div className="pt-4 border-t os-divider space-y-3">
            <div className="os-prose text-sm">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{synthesis}</ReactMarkdown>
            </div>
            {webSources.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-cyan-600 dark:text-cyan-300">Grounded Web Sources</div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {webSources.map((s, idx) => (
                    <div key={idx} className="p-3 rounded-xl os-subpanel flex items-center justify-between gap-2 text-xs">
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="truncate text-violet-600 dark:text-cyan-300 hover:underline inline-flex items-center gap-1.5 min-w-0">
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{s.title || s.url}</span>
                      </a>
                      <button type="button" onClick={() => saveSource(s.title || s.url, s.url, `Saved from research query: ${query}`)} className="os-btn-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1">
                        <BookmarkPlus className="w-3 h-3" /> Save
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <form onSubmit={handleManualAdd} className="lg:col-span-4 os-card p-5 space-y-3">
          <h2 className="font-display text-base font-semibold">Add Source Manually</h2>
          <input type="text" value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="Source title" className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm" required />
          <input type="url" value={mUrl} onChange={(e) => setMUrl(e.target.value)} placeholder="https://..." className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm" />
          <textarea value={mExcerpt} onChange={(e) => setMExcerpt(e.target.value)} placeholder="Key quote, excerpt, or summary..." rows={4} className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none" />
          <button type="submit" className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold cursor-pointer">Save Source</button>
        </form>

        <section className="lg:col-span-8 os-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold">Saved Library ({filtered.length})</h2>
            <div className="flex flex-wrap gap-1.5">
              {collections.map((c) => (
                <button key={c} type="button" onClick={() => setActiveCollection(c)} className={`px-3 py-1 rounded-xl text-xs cursor-pointer ${activeCollection === c ? 'os-nav-active' : 'os-subpanel text-secondary'}`}>
                  {c}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyGlassState icon={Globe} title="No saved sources yet" description="Run a grounded search above and save citations, or add a source manually." />
          ) : (
            <div className="space-y-3">
              {filtered.map((s) => (
                <article key={s.id} className="p-4 rounded-2xl os-subpanel flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <GlassIconBadge icon={Globe} tone="blue" size="sm" />
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold truncate">{s.title}</div>
                      <div className="text-[11px] text-muted">{s.collection}</div>
                      {s.excerpt && <p className="text-xs text-secondary line-clamp-2">{s.excerpt}</p>}
                      {s.url && isSafeHttpUrl(s.url) && (
                        <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-xs text-cyan-500 dark:text-cyan-300 hover:underline inline-flex items-center gap-1">
                          Open source <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  <button type="button" onClick={() => handleDelete(s.id)} aria-label={`Delete '${s.title}'`} className="p-1.5 text-muted hover:text-rose-400 cursor-pointer shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
