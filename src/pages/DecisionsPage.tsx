import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CheckCircle2, Loader2, Plus, Scale, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createDecision, deleteDecision, updateDecision } from '../lib/firestoreExtended';
import type { DecisionEntry } from '../types/lifeos';

export const DecisionsPage: React.FC = () => {
  const { user, decisions, setDecisions, notify } = useApp();

  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [optionsText, setOptionsText] = useState('');
  const [chosenOption, setChosenOption] = useState('');
  const [expectedOutcome, setExpectedOutcome] = useState('');
  const [confidence, setConfidence] = useState(70);
  const [reviewDate, setReviewDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [outcomeDrafts, setOutcomeDrafts] = useState<Record<string, string>>({});

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim() || !context.trim()) return;
    setSaving(true);
    try {
      const options = optionsText
        .split('\n')
        .map((o) => o.trim())
        .filter(Boolean)
        .slice(0, 10);
      const obj: Omit<DecisionEntry, 'id' | 'createdAt' | 'updatedAt'> = {
        title: title.trim(),
        context: context.trim(),
        options,
        chosenOption: chosenOption.trim() || options[0] || 'Pending choice',
        expectedOutcome: expectedOutcome.trim() || 'To be evaluated at review date.',
        confidence,
        status: 'open',
        reviewDate: reviewDate || undefined,
      };
      const id = await createDecision(user.uid, obj);
      setDecisions((prev) => [{ id, ...obj }, ...prev]);
      setTitle('');
      setContext('');
      setOptionsText('');
      setChosenOption('');
      setExpectedOutcome('');
      setConfidence(70);
      setReviewDate('');
      notify('Decision logged.', 'success');
    } catch {
      notify('Could not save decision.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAudit = async (entry: DecisionEntry) => {
    if (!user) return;
    setAnalyzingId(entry.id);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/decision-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: entry.title,
          context: entry.context,
          options: entry.options,
          chosenOption: entry.chosenOption,
          expectedOutcome: entry.expectedOutcome,
          confidence: entry.confidence,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      const aiAnalysis = String(data.analysis || '').slice(0, 4000);
      await updateDecision(user.uid, entry.id, { aiAnalysis });
      setDecisions((prev) => prev.map((d) => (d.id === entry.id ? { ...d, aiAnalysis } : d)));
      notify('Bias & blind-spot audit complete.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Audit failed.', 'error');
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleMarkReviewed = async (entry: DecisionEntry) => {
    if (!user) return;
    const actualOutcome = (outcomeDrafts[entry.id] || '').trim();
    if (!actualOutcome) return;
    await updateDecision(user.uid, entry.id, { status: 'reviewed', actualOutcome });
    setDecisions((prev) =>
      prev.map((d) => (d.id === entry.id ? { ...d, status: 'reviewed', actualOutcome } : d))
    );
    notify('Decision outcome recorded.', 'success');
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setDecisions((prev) => prev.filter((d) => d.id !== id));
    try {
      await deleteDecision(user.uid, id);
    } catch {
      notify('Could not delete decision.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Decision Journal"
        subtitle="Document high-stakes choices, rate your confidence, run devil's-advocate bias audits, and review outcomes."
      />

      <form onSubmit={handleCreate} className="os-card p-6 space-y-4">
        <h2 className="font-display text-base font-semibold">Log a Decision</h2>
        <div className="grid md:grid-cols-2 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Decision title (e.g. Switch architecture to microservices?)"
            className="os-input px-3.5 py-2.5 rounded-xl text-sm"
          />
          <input
            type="text"
            value={chosenOption}
            onChange={(e) => setChosenOption(e.target.value)}
            placeholder="Chosen option"
            className="os-input px-3.5 py-2.5 rounded-xl text-sm"
          />
        </div>
        <textarea
          rows={2}
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="Context, constraints, and why this decision matters..."
          className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
        />
        <div className="grid md:grid-cols-2 gap-3">
          <textarea
            rows={2}
            value={optionsText}
            onChange={(e) => setOptionsText(e.target.value)}
            placeholder="Options considered (one per line)"
            className="os-input px-3.5 py-2.5 rounded-xl text-sm resize-none"
          />
          <textarea
            rows={2}
            value={expectedOutcome}
            onChange={(e) => setExpectedOutcome(e.target.value)}
            placeholder="Expected outcome & success metric"
            className="os-input px-3.5 py-2.5 rounded-xl text-sm resize-none"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 text-secondary">
              Confidence: <span className="font-mono font-semibold text-cyan-400">{confidence}%</span>
              <input
                type="range"
                min={1}
                max={100}
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value))}
                className="accent-cyan-400"
              />
            </label>
            <label className="flex items-center gap-2 text-secondary">
              Review Date:
              <input
                type="date"
                value={reviewDate}
                onChange={(e) => setReviewDate(e.target.value)}
                className="os-input px-2.5 py-1.5 rounded-lg text-xs"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving || !title.trim() || !context.trim()}
            className="os-btn-primary px-5 py-2 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Log Decision
          </button>
        </div>
      </form>

      {decisions.length === 0 ? (
        <div className="os-card">
          <EmptyGlassState
            icon={Scale}
            title="No decisions logged yet"
            description="Recording key decisions lets you calibrate judgment and spot blind spots before acting."
          />
        </div>
      ) : (
        <div className="space-y-4">
          {decisions.map((d) => (
            <article key={d.id} className="os-card p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-lg font-bold">{d.title}</h3>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/8 text-cyan-300">
                      {d.confidence}% confident
                    </span>
                    <span className="text-[11px] font-mono uppercase text-muted">{d.status}</span>
                  </div>
                  <p className="text-sm text-secondary">{d.context}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={analyzingId === d.id}
                    onClick={() => handleAudit(d)}
                    className="os-btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {analyzingId === d.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Devil's Advocate
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(d.id)}
                    aria-label="Delete decision"
                    className="p-2 rounded-xl text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl os-subpanel">
                  <div className="text-muted mb-1">Chosen Option</div>
                  <div className="font-semibold text-[var(--text-primary)]">{d.chosenOption}</div>
                </div>
                <div className="p-3 rounded-xl os-subpanel">
                  <div className="text-muted mb-1">Expected Outcome</div>
                  <div className="text-[var(--text-primary)]">{d.expectedOutcome}</div>
                </div>
              </div>

              {d.aiAnalysis && (
                <div className="p-4 rounded-2xl os-subpanel border border-violet-400/25 space-y-2">
                  <div className="text-xs font-semibold text-violet-300">AI Bias &amp; Blind-Spot Audit</div>
                  <div className="os-prose text-sm">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.aiAnalysis}</ReactMarkdown>
                  </div>
                </div>
              )}

              {d.status === 'reviewed' && d.actualOutcome ? (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-emerald-300">Actual Outcome:</span> {d.actualOutcome}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={outcomeDrafts[d.id] || ''}
                    onChange={(e) => setOutcomeDrafts((prev) => ({ ...prev, [d.id]: e.target.value }))}
                    placeholder="Record actual outcome when ready..."
                    className="os-input flex-1 px-3 py-2 rounded-xl text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleMarkReviewed(d)}
                    disabled={!(outcomeDrafts[d.id] || '').trim()}
                    className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Mark Reviewed
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
