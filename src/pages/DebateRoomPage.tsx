import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  Play,
  Scale,
  StickyNote,
  Swords,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createDecision, createNote } from '../lib/firestoreExtended';
import { createDebate, deleteDebate } from '../lib/firestoreInnovation';
import type { DebateRecord, DebateRound, DebateSynthesis } from '../types/lifeos';

interface PersonaPreset {
  id: string;
  label: string;
  aName: string;
  aStance: string;
  bName: string;
  bStance: string;
}

const PRESETS: PersonaPreset[] = [
  {
    id: 'balanced',
    label: 'Advocate vs Critic',
    aName: 'Advocate',
    aStance: 'Argue in favor using upside potential, momentum, and practical examples.',
    bName: 'Critic',
    bStance: 'Stress-test assumptions, surface blind spots, hidden costs, and downside risks.',
  },
  {
    id: 'founder_cfo',
    label: 'Founder vs CFO',
    aName: 'Growth Founder',
    aStance: 'Prioritize speed, bold bets, user acquisition, and long-term market share.',
    bName: 'Disciplined CFO',
    bStance: 'Prioritize capital efficiency, runway protection, ROI, and measurable risk control.',
  },
  {
    id: 'architect_pm',
    label: 'Architect vs PM',
    aName: 'Systems Architect',
    aStance: 'Advocate for maintainability, scalability, reliability, and clean abstractions.',
    bName: 'Product Manager',
    bStance: 'Advocate for shipping fast, validating user demand, and avoiding premature engineering.',
  },
  {
    id: 'stoic_ambition',
    label: 'Minimalist vs Maximizer',
    aName: 'Minimalist',
    aStance: 'Argue for focus, subtraction, simplicity, and sustainable energy.',
    bName: 'Maximizer',
    bStance: 'Argue for ambition, optionality, expanding capacity, and capturing opportunities.',
  },
];

interface DraftDebate {
  topic: string;
  context: string;
  agentAName: string;
  agentAStance: string;
  agentBName: string;
  agentBStance: string;
  rounds: DebateRound[];
  synthesis: DebateSynthesis;
}

export const DebateRoomPage: React.FC = () => {
  const { user, debates, setDebates, setDecisions, setNotes, notify } = useApp();

  const [topic, setTopic] = useState('');
  const [context, setContext] = useState('');
  const [presetId, setPresetId] = useState('balanced');
  const [agentAName, setAgentAName] = useState(PRESETS[0].aName);
  const [agentAStance, setAgentAStance] = useState(PRESETS[0].aStance);
  const [agentBName, setAgentBName] = useState(PRESETS[0].bName);
  const [agentBStance, setAgentBStance] = useState(PRESETS[0].bStance);
  const [rounds, setRounds] = useState<1 | 2 | 3>(2);

  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<DraftDebate | DebateRecord | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const applyPreset = (id: string) => {
    setPresetId(id);
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setAgentAName(p.aName);
    setAgentAStance(p.aStance);
    setAgentBName(p.bName);
    setAgentBStance(p.bStance);
  };

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setSpeaking(false);
  };

  const speakVerdict = async (text: string) => {
    stopAudio();
    if (!text.trim()) return;
    setSpeaking(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ text: text.slice(0, 1400), voiceName: 'Charon' }),
      });
      if (!res.ok) throw new Error('Audio playback unavailable.');
      const json = await res.json();
      const audio = new Audio(`data:${json.mimeType || 'audio/mp3'};base64,${json.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => setSpeaking(false);
      await audio.play();
    } catch {
      setSpeaking(false);
      notify('Could not play spoken summary.', 'error');
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (topic.trim().length < 4 || running) {
      notify('Enter a clear topic (at least 4 characters).', 'error');
      return;
    }
    setRunning(true);
    setError(null);
    stopAudio();
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/debate-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          topic: topic.trim(),
          context: context.trim(),
          agentAName: agentAName.trim() || 'Advocate',
          agentAStance: agentAStance.trim(),
          agentBName: agentBName.trim() || 'Critic',
          agentBStance: agentBStance.trim(),
          rounds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Debate failed.');
      setActive(json as DraftDebate);
      notify('Debate completed with balanced synthesis.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to run debate.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setRunning(false);
    }
  };

  const isSaved = active && 'id' in active;

  const handleSave = async () => {
    if (!user || !active || isSaved || saving) return;
    setSaving(true);
    try {
      const id = await createDebate(user.uid, active);
      const saved: DebateRecord = { id, ...active };
      setDebates((prev) => [saved, ...prev]);
      setActive(saved);
      notify('Debate saved to history (+40 XP in Game Mode).', 'success');
    } catch {
      notify('Could not save debate.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendToDecision = async () => {
    if (!user || !active) return;
    try {
      const payload = {
        title: active.topic,
        context: active.context || `AI Debate: ${active.agentAName} vs ${active.agentBName}`,
        options: [active.agentAName, active.agentBName, 'Balanced Hybrid'],
        chosenOption: 'Balanced Hybrid',
        expectedOutcome: active.synthesis.recommendation,
        confidence: active.synthesis.confidence,
        status: 'open' as const,
        aiAnalysis: `**Verdict:** ${active.synthesis.verdict}\n\n**Recommendation:** ${active.synthesis.recommendation}`,
      };
      const id = await createDecision(user.uid, payload);
      setDecisions((prev) => [{ id, ...payload }, ...prev]);
      notify('Sent synthesis to Decision Journal.', 'success');
    } catch {
      notify('Failed to create decision entry.', 'error');
    }
  };

  const handleSaveAsNote = async () => {
    if (!user || !active) return;
    try {
      const md = [
        `# Debate: ${active.topic}`,
        active.context ? `\n> ${active.context}\n` : '',
        ...active.rounds.map(
          (r) =>
            `\n## Round ${r.round}\n**${active.agentAName}:** ${r.agentAArgument}\n\n**${active.agentBName}:** ${r.agentBArgument}`
        ),
        `\n## Balanced Conclusion (${active.synthesis.confidence}% confidence)\n${active.synthesis.verdict}\n\n**Recommendation:** ${active.synthesis.recommendation}`,
      ].join('\n');
      const id = await createNote(user.uid, {
        title: `Debate: ${active.topic.slice(0, 120)}`,
        content: md,
        summary: active.synthesis.verdict.slice(0, 400),
        tags: ['debate', 'strategy'],
        pinned: false,
      });
      setNotes((prev) => [
        {
          id,
          title: `Debate: ${active.topic.slice(0, 120)}`,
          content: md,
          summary: active.synthesis.verdict.slice(0, 400),
          tags: ['debate', 'strategy'],
          pinned: false,
        },
        ...prev,
      ]);
      notify('Saved full transcript to Smart Notes.', 'success');
    } catch {
      notify('Could not save note.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    const snap = debates;
    setDebates((prev) => prev.filter((d) => d.id !== id));
    if (active && 'id' in active && active.id === id) setActive(null);
    try {
      await deleteDebate(user.uid, id);
    } catch {
      setDebates(snap);
      notify('Failed to delete debate.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Debate Room"
        subtitle="Pit two AI agents with opposing perspectives against each other across multiple rounds, then synthesize a balanced verdict."
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Setup & Saved History */}
        <section className="lg:col-span-4 space-y-5">
          <form onSubmit={handleRun} className="os-card p-5 space-y-4">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Swords className="w-4 h-4 text-violet-300" /> Configure Debate
            </h2>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted">Topic / Question</label>
              <textarea
                rows={2}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., Should I leave my full-time role to bootstrap my SaaS full-time?"
                className="os-input w-full px-3 py-2 rounded-xl text-sm resize-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted">Context (optional)</label>
              <textarea
                rows={2}
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="Savings runway, constraints, timeline..."
                className="os-input w-full px-3 py-2 rounded-xl text-xs resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted">Persona Matchup</label>
              <div className="grid grid-cols-2 gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                      presetId === p.id
                        ? 'os-nav-active border-violet-400/50'
                        : 'border-white/10 text-muted hover:border-white/25'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-violet-300">Agent A Name</label>
                <input
                  type="text"
                  value={agentAName}
                  onChange={(e) => setAgentAName(e.target.value)}
                  className="os-input w-full px-2.5 py-1.5 rounded-lg text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-cyan-300">Agent B Name</label>
                <input
                  type="text"
                  value={agentBName}
                  onChange={(e) => setAgentBName(e.target.value)}
                  className="os-input w-full px-2.5 py-1.5 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-muted">Debate Rounds</label>
              <div className="inline-flex gap-1 p-1 rounded-lg os-glass">
                {([1, 2, 3] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRounds(r)}
                    className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer ${
                      rounds === r ? 'os-nav-active' : 'text-muted'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={running || topic.trim().length < 4}
              className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Debating ({rounds} rounds)...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" /> Start Debate
                </>
              )}
            </button>
          </form>

          {/* Saved Debate History */}
          <div className="os-card p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold">Saved Debates ({debates.length})</h3>
            {debates.length === 0 ? (
              <p className="text-xs text-muted">Saved debates appear here for future reference.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {debates.map((d) => (
                  <div
                    key={d.id}
                    className={`p-3 rounded-xl border flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                      active && 'id' in active && active.id === d.id
                        ? 'bg-violet-500/15 border-violet-400/40'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/25'
                    }`}
                    onClick={() => setActive(d)}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{d.topic}</p>
                      <p className="text-[11px] text-muted mt-0.5">
                        {d.agentAName} vs {d.agentBName} · {d.synthesis.confidence}% conf
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(d.id);
                      }}
                      aria-label="Delete saved debate"
                      className="p-1 text-muted hover:text-rose-400 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Debate Stage & Synthesis */}
        <section className="lg:col-span-8 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {!active ? (
            <div className="os-card p-10">
              <EmptyGlassState
                icon={Scale}
                title="No debate active"
                description="Enter a tough question on the left and launch a structured multi-round debate between two opposing AI perspectives."
              />
            </div>
          ) : (
            <div className="space-y-5">
              {/* Active Header & Actions */}
              <div className="os-card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-bold">{active.topic}</h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-violet-300 font-semibold">{active.agentAName}</span>
                      <span className="text-muted">vs</span>
                      <span className="text-cyan-300 font-semibold">{active.agentBName}</span>
                      <span className="text-muted">· {active.rounds.length} round(s)</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        speaking
                          ? stopAudio()
                          : void speakVerdict(
                              `${active.synthesis.verdict} Recommendation: ${active.synthesis.recommendation}`
                            )
                      }
                      className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {speaking ? 'Stop' : 'Listen'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAsNote}
                      className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <StickyNote className="w-3.5 h-3.5" /> Note
                    </button>
                    <button
                      type="button"
                      onClick={handleSendToDecision}
                      className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Scale className="w-3.5 h-3.5" /> Decision
                    </button>
                    {!isSaved && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleSave}
                        className="os-btn-primary px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <BookmarkCheck className="w-3.5 h-3.5" />
                        {saving ? 'Saving...' : 'Save'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Rounds */}
              <div className="space-y-4">
                {active.rounds.map((r) => (
                  <div key={r.round} className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-muted">
                        Round {r.round}
                      </span>
                      <div className="h-px flex-1 bg-white/10" />
                    </div>
                    <div className="grid md:grid-cols-2 gap-3">
                      <article className="os-card p-4 border-violet-400/30 bg-violet-500/[0.06] space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-violet-400 shadow-[0_0_10px_rgba(139,92,246,0.7)]" />
                          <h3 className="font-display text-xs font-bold uppercase tracking-wide text-violet-300">
                            {active.agentAName}
                          </h3>
                        </div>
                        <p className="text-sm leading-relaxed text-[var(--text-primary)]">{r.agentAArgument}</p>
                      </article>
                      <article className="os-card p-4 border-cyan-400/30 bg-cyan-500/[0.06] space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.7)]" />
                          <h3 className="font-display text-xs font-bold uppercase tracking-wide text-cyan-300">
                            {active.agentBName}
                          </h3>
                        </div>
                        <p className="text-sm leading-relaxed text-[var(--text-primary)]">{r.agentBArgument}</p>
                      </article>
                    </div>
                  </div>
                ))}
              </div>

              {/* Moderator Balanced Synthesis */}
              <div className="os-card p-5 border-emerald-400/35 bg-gradient-to-br from-emerald-500/10 via-violet-500/5 to-cyan-500/10 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <GlassIconBadge icon={Scale} tone="emerald" size="sm" />
                    <div>
                      <h3 className="font-display text-base font-bold">Balanced Conclusion</h3>
                      <p className="text-[11px] text-muted">Synthesized moderator verdict</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-1 rounded-lg">
                    {active.synthesis.confidence}% confidence
                  </span>
                </div>

                <p className="text-sm font-medium leading-relaxed">{active.synthesis.verdict}</p>

                <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/15 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                    Recommended Path
                  </div>
                  <p className="text-sm">{active.synthesis.recommendation}</p>
                </div>

                <div className="grid md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                    <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Consensus
                    </div>
                    <ul className="space-y-1 text-muted list-disc list-inside">
                      {active.synthesis.consensus.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                    <div className="font-semibold text-violet-300 flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5" /> Trade-offs
                    </div>
                    <ul className="space-y-1 text-muted list-disc list-inside">
                      {active.synthesis.tradeoffs.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                    <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> Watch Risks
                    </div>
                    <ul className="space-y-1 text-muted list-disc list-inside">
                      {active.synthesis.risks.map((rk, i) => (
                        <li key={i}>{rk}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
