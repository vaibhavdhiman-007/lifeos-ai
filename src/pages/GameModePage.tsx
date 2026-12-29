import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Clock,
  Crown,
  Flame,
  Plus,
  Rocket,
  Scale,
  Shield,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, GlassStatCard, PageHeader } from '../components/GlassUI';
import {
  createGameChallenge,
  deleteGameChallenge,
  updateGameChallenge,
} from '../lib/firestoreInnovation';
import { CHALLENGE_XP, computeGameProfile, type GameAchievement } from '../utils/gameEngine';
import { todayIsoDate } from '../utils/validation';
import type { GameChallenge } from '../types/lifeos';

const ACH_ICON: Record<GameAchievement['icon'], React.ComponentType<{ className?: string }>> = {
  trophy: Trophy,
  flame: Flame,
  zap: Zap,
  target: Target,
  book: BookOpen,
  scale: Scale,
  shield: Shield,
  rocket: Rocket,
  crown: Crown,
  clock: Clock,
};

const DIFF_TONE: Record<GameChallenge['difficulty'], string> = {
  easy: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30',
  medium: 'text-cyan-300 bg-cyan-500/15 border-cyan-400/30',
  hard: 'text-amber-300 bg-amber-500/15 border-amber-400/30',
  boss: 'text-rose-300 bg-rose-500/15 border-rose-400/35',
};

export const GameModePage: React.FC = () => {
  const {
    user,
    tasks,
    goals,
    habits,
    focusSessions,
    learningItems,
    weeklyReviews,
    timeLogs,
    projects,
    debates,
    gameChallenges,
    setGameChallenges,
    notify,
  } = useApp();

  const [tab, setTab] = useState<'quests' | 'achievements' | 'breakdown'>('quests');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<GameChallenge['category']>('execution');
  const [difficulty, setDifficulty] = useState<GameChallenge['difficulty']>('medium');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);

  const today = todayIsoDate();

  const game = useMemo(
    () =>
      computeGameProfile({
        todayIso: today,
        tasks,
        goals,
        habits,
        focusSessions,
        learningItems,
        weeklyReviews,
        timeLogs,
        projects,
        debates,
        challenges: gameChallenges,
      }),
    [today, tasks, goals, habits, focusSessions, learningItems, weeklyReviews, timeLogs, projects, debates, gameChallenges]
  );

  const unlockedCount = game.achievements.filter((a) => a.unlocked).length;
  const completedQuestsCount = game.quests.filter((q) => q.completed).length;

  const handleAddChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim() || saving) return;
    setSaving(true);
    try {
      const xpReward = CHALLENGE_XP[difficulty];
      const payload: Omit<GameChallenge, 'id' | 'createdAt' | 'updatedAt'> = {
        title: title.trim(),
        category,
        difficulty,
        xpReward,
        completed: false,
        ...(dueDate ? { dueDate } : {}),
      };
      const id = await createGameChallenge(user.uid, payload);
      setGameChallenges((prev) => [{ id, ...payload }, ...prev]);
      setTitle('');
      setDueDate('');
      notify(`Quest created (+${xpReward} XP reward).`, 'success');
    } catch {
      notify('Could not create quest.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleChallenge = async (ch: GameChallenge) => {
    if (!user) return;
    const nextDone = !ch.completed;
    const completedAt = nextDone ? new Date().toISOString() : undefined;
    setGameChallenges((prev) =>
      prev.map((c) => (c.id === ch.id ? { ...c, completed: nextDone, completedAt } : c))
    );
    try {
      await updateGameChallenge(user.uid, ch.id, {
        completed: nextDone,
        ...(completedAt ? { completedAt } : {}),
      });
      if (nextDone) notify(`Quest cleared! +${ch.xpReward} XP earned.`, 'success');
    } catch {
      setGameChallenges((prev) => prev.map((c) => (c.id === ch.id ? ch : c)));
      notify('Failed to update quest.', 'error');
    }
  };

  const handleDeleteChallenge = async (id: string) => {
    if (!user) return;
    const snap = gameChallenges;
    setGameChallenges((prev) => prev.filter((c) => c.id !== id));
    try {
      await deleteGameChallenge(user.uid, id);
    } catch {
      setGameChallenges(snap);
      notify('Could not delete quest.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="LifeOS Game Mode"
        subtitle="Turn real completed tasks, focus sprints, habits, goals, and debates into XP, ranks, quests, and badges."
      />

      {/* Level Banner */}
      <section className="os-card p-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-violet-500/20 blur-3xl"
        />
        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 border border-white/25 shadow-[0_0_32px_rgba(139,92,246,0.45)] flex flex-col items-center justify-center shrink-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-white/80">LVL</span>
              <span className="font-display text-2xl font-bold leading-none text-white">{game.level}</span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold">{game.rank}</h2>
                <span className="text-xs font-mono px-2 py-0.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                  {game.totalXp.toLocaleString()} XP
                </span>
              </div>
              <p className="text-xs text-muted mt-1">
                {game.xpIntoLevel.toLocaleString()} / {game.xpForNextLevel.toLocaleString()} XP to Level {game.level + 1}
              </p>
            </div>
          </div>

          <div className="w-full md:w-80 space-y-1.5">
            <div className="flex justify-between text-xs font-mono tabular-nums">
              <span className="text-muted">Level Progress</span>
              <span className="text-cyan-300 font-semibold">{game.levelProgressPct}%</span>
            </div>
            <div className="h-3 rounded-full bg-white/10 overflow-hidden border border-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 transition-all duration-500"
                style={{ width: `${game.levelProgressPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassStatCard label="Total XP" value={game.totalXp.toLocaleString()} icon={Sparkles} tone="violet" />
        <GlassStatCard label="Active Quests Done" value={`${completedQuestsCount}/${game.quests.length}`} icon={Target} tone="cyan" />
        <GlassStatCard label="Badges Unlocked" value={`${unlockedCount}/${game.achievements.length}`} icon={Trophy} tone="amber" />
        <GlassStatCard label="Best Habit Streak" value={`${game.bestHabitStreak}d`} icon={Flame} tone="emerald" />
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Tabs for Quests / Achievements / XP Breakdown */}
        <div className="lg:col-span-8 space-y-4">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl os-glass">
            {([
              ['quests', 'Daily & Weekly Quests'],
              ['achievements', `Achievements (${unlockedCount})`],
              ['breakdown', 'XP Sources'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  tab === key ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'quests' && (
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                {game.quests.map((q) => {
                  const pct = Math.min(100, Math.round((q.current / Math.max(1, q.target)) * 100));
                  return (
                    <div key={q.id} className="os-card p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                              {q.period}
                            </span>
                            {q.completed && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-300">
                                <Check className="w-3 h-3" /> Complete
                              </span>
                            )}
                          </div>
                          <h3 className="font-display text-sm font-semibold mt-0.5">{q.title}</h3>
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-violet-300 bg-violet-500/15 border border-violet-400/30 px-2 py-0.5 rounded-lg shrink-0">
                          +{q.xpReward} XP
                        </span>
                      </div>
                      <p className="text-xs text-muted">{q.description}</p>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono tabular-nums text-muted">
                          <span>
                            {q.current} / {q.target}
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              q.completed
                                ? 'bg-emerald-400'
                                : 'bg-gradient-to-r from-violet-500 to-cyan-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Custom Side Quests & Boss Battles */}
              <div className="os-card p-5 space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold">Custom Quests & Boss Battles</h3>
                  <p className="text-xs text-muted">
                    Create personal high-stakes challenges and earn persistent XP when you defeat them.
                  </p>
                </div>

                <form onSubmit={handleAddChallenge} className="grid sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Ship v1 Landing Page before Friday"
                    className="os-input sm:col-span-5 px-3 py-2 rounded-xl text-sm"
                    required
                  />
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as GameChallenge['category'])}
                    aria-label="Quest category"
                    className="os-input sm:col-span-2 px-2.5 py-2 rounded-xl text-xs capitalize"
                  >
                    {(['execution', 'focus', 'learning', 'habits', 'strategy'] as const).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as GameChallenge['difficulty'])}
                    aria-label="Quest difficulty"
                    className="os-input sm:col-span-2 px-2.5 py-2 rounded-xl text-xs"
                  >
                    <option value="easy">Easy (+30)</option>
                    <option value="medium">Medium (+60)</option>
                    <option value="hard">Hard (+120)</option>
                    <option value="boss">Boss (+250)</option>
                  </select>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    aria-label="Optional due date"
                    className="os-input sm:col-span-2 px-2 py-2 rounded-xl text-xs"
                  />
                  <button
                    type="submit"
                    disabled={saving || !title.trim()}
                    className="os-btn-primary sm:col-span-1 px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                    aria-label="Add custom quest"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>

                {gameChallenges.length === 0 ? (
                  <EmptyGlassState
                    icon={Trophy}
                    title="No custom quests yet"
                    description="Add a personal boss battle or side quest above to lock in bonus XP."
                  />
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {gameChallenges.map((ch) => (
                      <div key={ch.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => handleToggleChallenge(ch)}
                            aria-label={ch.completed ? 'Mark quest incomplete' : 'Complete quest'}
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                              ch.completed
                                ? 'bg-emerald-500 border-emerald-400 text-white'
                                : 'border-white/25 hover:border-violet-400'
                            }`}
                          >
                            {ch.completed && <Check className="w-3.5 h-3.5" />}
                          </button>
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-medium truncate ${
                                ch.completed ? 'line-through text-muted' : ''
                              }`}
                            >
                              {ch.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-muted">
                              <span className="capitalize">{ch.category}</span>
                              {ch.dueDate && <span className="font-mono">Due {ch.dueDate}</span>}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md border ${
                              DIFF_TONE[ch.difficulty]
                            }`}
                          >
                            {ch.difficulty} · +{ch.xpReward} XP
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteChallenge(ch.id)}
                            aria-label="Delete quest"
                            className="p-1 text-muted hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'achievements' && (
            <div className="grid sm:grid-cols-2 gap-4">
              {game.achievements.map((a) => {
                const Icon = ACH_ICON[a.icon];
                return (
                  <div
                    key={a.id}
                    className={`os-card p-4 space-y-3 ${a.unlocked ? 'border-amber-400/40' : 'opacity-80'}`}
                  >
                    <div className="flex items-center gap-3">
                      <GlassIconBadge
                        icon={Icon}
                        tone={a.unlocked ? 'amber' : 'violet'}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-sm font-semibold truncate">{a.title}</h3>
                          {a.unlocked && (
                            <span className="text-[10px] font-semibold uppercase text-amber-300">
                              Unlocked
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted">{a.description}</p>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-muted">
                        <span>{a.requirementLabel}</span>
                        <span>{a.progressPct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            a.unlocked
                              ? 'bg-gradient-to-r from-amber-400 to-yellow-300'
                              : 'bg-gradient-to-r from-violet-500 to-cyan-400'
                          }`}
                          style={{ width: `${a.progressPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'breakdown' && (
            <div className="os-card p-5 space-y-3">
              <h3 className="font-display text-base font-semibold">Live XP Ledger</h3>
              <p className="text-xs text-muted">
                Every XP point is calculated directly from your real Firestore workspace activity—no simulated bonuses.
              </p>
              <div className="divide-y divide-[var(--border-hairline)]">
                {game.xpBreakdown.map((row) => (
                  <div key={row.label} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <span className="font-medium">{row.label}</span>
                      <span className="text-xs text-muted font-mono ml-2">({row.count})</span>
                    </div>
                    <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                      +{row.xp.toLocaleString()} XP
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Attribute Radar */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="os-card p-5 space-y-3">
            <h3 className="font-display text-base font-semibold">Operator Skill Radar</h3>
            <p className="text-xs text-muted">
              Balanced across real execution, deep focus, habits, learning, strategy, and goal milestones.
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={game.radar}>
                  <PolarGrid stroke="var(--chart-grid)" />
                  <PolarAngleAxis dataKey="skill" stroke="var(--chart-axis)" fontSize={11} />
                  <Tooltip
                    formatter={(val) => `${val ?? 0}/100`}
                    contentStyle={{
                      background: 'var(--tooltip-bg)',
                      border: '1px solid var(--tooltip-border)',
                      borderRadius: 12,
                      color: 'var(--tooltip-text)',
                    }}
                  />
                  <Radar
                    name="Score"
                    dataKey="score"
                    stroke="#22d3ee"
                    fill="#8b5cf6"
                    fillOpacity={0.45}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="os-card p-5 space-y-2.5">
            <h3 className="font-display text-sm font-semibold">Rank Ladder</h3>
            <div className="space-y-1.5 text-xs">
              {[
                ['Lvl 1+', 'Initiate'],
                ['Lvl 3+', 'Pathfinder'],
                ['Lvl 6+', 'Operator'],
                ['Lvl 10+', 'Architect'],
                ['Lvl 15+', 'Strategist'],
                ['Lvl 22+', 'Commander'],
                ['Lvl 30+', 'Grandmaster'],
              ].map(([lvl, name]) => (
                <div
                  key={name}
                  className={`flex justify-between px-2.5 py-1.5 rounded-lg ${
                    game.rank === name
                      ? 'bg-violet-500/20 border border-violet-400/35 font-semibold text-violet-200'
                      : 'text-muted'
                  }`}
                >
                  <span>{name}</span>
                  <span className="font-mono">{lvl}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
