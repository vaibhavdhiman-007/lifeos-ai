import React, { useState } from 'react';
import { Bell, CheckCircle2, Circle, Flame, Loader2, Plus, Sparkles, Target, Trash2 } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createGoal, createHabit, deleteGoal, deleteHabit, updateGoal, updateHabit } from '../lib/firestoreExtended';
import { computeGoalProgress, computeHabitStreak, shiftIsoDate } from '../utils/productivity';
import { forecastGoal } from '../utils/osEnhancements';
import { todayIsoDate } from '../utils/validation';
import type { GoalItem, HabitColor } from '../types/lifeos';

const COLORS: HabitColor[] = ['violet', 'blue', 'cyan', 'emerald', 'amber', 'rose'];

export const GoalsPage: React.FC = () => {
  const { user, goals, setGoals, habits, setHabits, notify } = useApp();
  const [tab, setTab] = useState<'goals' | 'habits'>('goals');
  const today = todayIsoDate();

  // Goal form
  const [gTitle, setGTitle] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gCat, setGCat] = useState('Career');
  const [gDate, setGDate] = useState('');
  const [coachingId, setCoachingId] = useState<string | null>(null);

  // Habit form
  const [hName, setHName] = useState('');
  const [hCat, setHCat] = useState('Wellness');
  const [hReminder, setHReminder] = useState('');
  const [hColor, setHColor] = useState<HabitColor>('cyan');

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !gTitle.trim()) return;
    try {
      const payload: Omit<GoalItem, 'id' | 'createdAt' | 'updatedAt'> = {
        title: gTitle.trim(),
        description: gDesc.trim(),
        category: gCat.trim() || 'Personal',
        targetDate: gDate || undefined,
        status: 'active',
        milestones: [],
      };
      const id = await createGoal(user.uid, payload);
      setGoals((prev) => [{ id, ...payload }, ...prev]);
      setGTitle('');
      setGDesc('');
      setGDate('');
      notify('Goal created.', 'success');
    } catch {
      notify('Could not create goal.', 'error');
    }
  };

  const handleCoachGoal = async (goal: GoalItem) => {
    if (!user || coachingId) return;
    setCoachingId(goal.id);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/goal-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: goal.title,
          description: goal.description,
          category: goal.category,
          targetDate: goal.targetDate,
          existingMilestones: goal.milestones.map((m) => m.title),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Goal Coach failed.');
      const newMilestones = Array.isArray(json.milestones)
        ? json.milestones.slice(0, 6).map((m: { title: string; dueDate?: string }, idx: number) => ({
            id: `ms_${Date.now()}_${idx}`,
            title: String(m.title || '').slice(0, 160),
            done: false,
            dueDate: m.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(m.dueDate) ? m.dueDate : undefined,
          }))
        : [];
      const merged = [...goal.milestones, ...newMilestones].slice(0, 30);
      const coachAdvice = String(json.advice || '').slice(0, 3000);
      await updateGoal(user.uid, goal.id, { milestones: merged, coachAdvice });
      setGoals((prev) => prev.map((g) => (g.id === goal.id ? { ...g, milestones: merged, coachAdvice } : g)));
      notify('AI Goal Coach generated milestones.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Coaching request failed.', 'error');
    } finally {
      setCoachingId(null);
    }
  };

  const toggleMilestone = async (goal: GoalItem, msId: string) => {
    if (!user) return;
    const nextMs = goal.milestones.map((m) => (m.id === msId ? { ...m, done: !m.done } : m));
    const nextStatus = nextMs.length > 0 && nextMs.every((m) => m.done) ? 'completed' : 'active';
    setGoals((prev) => prev.map((g) => (g.id === goal.id ? { ...g, milestones: nextMs, status: nextStatus } : g)));
    try {
      await updateGoal(user.uid, goal.id, { milestones: nextMs, status: nextStatus });
    } catch {
      setGoals((prev) => prev.map((g) => (g.id === goal.id ? goal : g)));
    }
  };

  const handleDeleteGoal = async (id: string) => {
    if (!user) return;
    const snap = goals;
    setGoals((prev) => prev.filter((g) => g.id !== id));
    await deleteGoal(user.uid, id).catch(() => setGoals(snap));
  };

  const handleAddHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !hName.trim()) return;
    try {
      const id = await createHabit(user.uid, {
        name: hName.trim(),
        category: hCat.trim() || 'Wellness',
        frequency: 'daily',
        reminderTime: hReminder || undefined,
        color: hColor,
        completedDates: [],
      });
      setHabits((prev) => [
        { id, name: hName.trim(), category: hCat.trim() || 'Wellness', frequency: 'daily', reminderTime: hReminder || undefined, color: hColor, completedDates: [] },
        ...prev,
      ]);
      setHName('');
      setHReminder('');
      notify('Habit added.', 'success');
    } catch {
      notify('Could not create habit.', 'error');
    }
  };

  const toggleHabitDate = async (habitId: string, dateIso: string) => {
    if (!user) return;
    const target = habits.find((h) => h.id === habitId);
    if (!target) return;
    const exists = target.completedDates.includes(dateIso);
    const nextDates = exists
      ? target.completedDates.filter((d) => d !== dateIso)
      : [...target.completedDates, dateIso];
    setHabits((prev) => prev.map((h) => (h.id === habitId ? { ...h, completedDates: nextDates } : h)));
    try {
      await updateHabit(user.uid, habitId, { completedDates: nextDates });
    } catch {
      setHabits((prev) => prev.map((h) => (h.id === habitId ? target : h)));
    }
  };

  const toggleHabitToday = (habitId: string) => toggleHabitDate(habitId, today);

  const last7Days = Array.from({ length: 7 }, (_, i) => shiftIsoDate(today, i - 6));
  const last30DaysSet = new Set(Array.from({ length: 30 }, (_, i) => shiftIsoDate(today, i - 29)));
  const habitsDoneToday = habits.filter((h) => h.completedDates.includes(today)).length;
  const bestActiveStreak = habits.reduce(
    (max, h) => Math.max(max, computeHabitStreak(h.completedDates, today).currentStreak),
    0
  );
  const overall7dPct =
    habits.length === 0
      ? 0
      : Math.round(
          (habits.reduce(
            (sum, h) => sum + last7Days.filter((d) => h.completedDates.includes(d)).length,
            0
          ) /
            (habits.length * 7)) *
            100
        );

  const handleDeleteHabit = async (id: string) => {
    if (!user) return;
    const snap = habits;
    setHabits((prev) => prev.filter((h) => h.id !== id));
    await deleteHabit(user.uid, id).catch(() => setHabits(snap));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Goals & Habits"
        subtitle="Track long-term milestones with AI coaching and maintain daily streaks with reminders."
      />

      <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass">
        <button
          type="button"
          onClick={() => setTab('goals')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${tab === 'goals' ? 'os-nav-active' : 'text-muted'}`}
        >
          AI Goal Coach ({goals.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('habits')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${tab === 'habits' ? 'os-nav-active' : 'text-muted'}`}
        >
          Habit Tracker ({habits.length})
        </button>
      </div>

      {tab === 'goals' ? (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleAddGoal} className="lg:col-span-4 os-card p-5 space-y-3.5">
            <h2 className="font-display text-base font-semibold">New Goal</h2>
            <input type="text" value={gTitle} onChange={(e) => setGTitle(e.target.value)} placeholder="Goal title (e.g., Ship SaaS MVP)" className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm" required />
            <textarea value={gDesc} onChange={(e) => setGDesc(e.target.value)} placeholder="Why it matters & success criteria..." rows={3} className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none" />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" value={gCat} onChange={(e) => setGCat(e.target.value)} placeholder="Category" className="os-input px-3 py-2 rounded-xl text-xs" />
              <input type="date" value={gDate} onChange={(e) => setGDate(e.target.value)} className="os-input px-3 py-2 rounded-xl text-xs" />
            </div>
            <button type="submit" className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> Create Goal
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {goals.length === 0 ? (
              <div className="os-card p-6">
                <EmptyGlassState icon={Target} title="No goals tracked yet" description="Add a goal and click AI Coach to break it into actionable milestones." />
              </div>
            ) : (
              goals.map((g) => {
                const pct = computeGoalProgress(g);
                const fc = forecastGoal(g, today);
                return (
                  <article key={g.id} className="os-card p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <GlassIconBadge icon={Target} tone={pct === 100 ? 'emerald' : 'violet'} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-display text-base font-semibold">{g.title}</h3>
                            <span
                              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/8 ${
                                fc.status === 'on_track' || fc.status === 'completed'
                                  ? 'text-emerald-400'
                                  : fc.status === 'overdue'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                              }`}
                            >
                              {fc.status.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="text-xs text-muted mt-0.5">
                            {g.category}
                            {g.targetDate ? ` · Target ${g.targetDate}` : ''}
                            {fc.status !== 'completed' ? ` · Est. finish ${fc.projectedCompletionDate}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCoachGoal(g)}
                          disabled={coachingId === g.id}
                          className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {coachingId === g.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-cyan-400" />}
                          AI Coach
                        </button>
                        <button type="button" onClick={() => handleDeleteGoal(g.id)} aria-label={`Delete '${g.title}'`} className="p-1.5 text-muted hover:text-rose-400 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs font-mono tabular-nums">
                        <span className="text-muted">Progress</span>
                        <span className="text-cyan-500 dark:text-cyan-300 font-semibold">{pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    {g.coachAdvice && (
                      <div className="p-3.5 rounded-2xl bg-violet-500/10 border border-violet-400/25 text-xs text-secondary leading-relaxed">
                        {g.coachAdvice}
                      </div>
                    )}

                    {g.milestones.length > 0 && (
                      <div className="space-y-1.5">
                        {g.milestones.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleMilestone(g, m.id)}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl os-subpanel hover:border-white/25 text-left text-xs cursor-pointer"
                          >
                            {m.done ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <Circle className="w-4 h-4 text-muted shrink-0" />}
                            <span className={`flex-1 ${m.done ? 'line-through text-muted' : ''}`}>{m.title}</span>
                            {m.dueDate && <span className="font-mono text-muted shrink-0">{m.dueDate}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleAddHabit} className="lg:col-span-4 os-card p-5 space-y-3.5">
            <h2 className="font-display text-base font-semibold">New Daily Habit</h2>
            <input type="text" value={hName} onChange={(e) => setHName(e.target.value)} placeholder="e.g., Read 30 minutes" className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm" required />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" value={hCat} onChange={(e) => setHCat(e.target.value)} placeholder="Category" className="os-input px-3 py-2 rounded-xl text-xs" />
              <input type="time" value={hReminder} onChange={(e) => setHReminder(e.target.value)} aria-label="Reminder time" className="os-input px-3 py-2 rounded-xl text-xs" />
            </div>
            <div className="flex items-center gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setHColor(c)}
                  aria-label={`Select ${c} color`}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 ${hColor === c ? 'border-white scale-110' : 'border-transparent opacity-60'} ${
                    c === 'violet' ? 'bg-violet-500' : c === 'blue' ? 'bg-blue-500' : c === 'cyan' ? 'bg-cyan-400' : c === 'emerald' ? 'bg-emerald-500' : c === 'amber' ? 'bg-amber-400' : 'bg-rose-500'
                  }`}
                />
              ))}
            </div>
            <button type="submit" className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> Add Habit
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {habits.length > 0 && (
              <div className="grid grid-cols-3 gap-3">
                <div className="os-card p-4">
                  <div className="text-[11px] text-muted">Done Today</div>
                  <div className="font-display text-xl font-bold tabular-nums mt-0.5">
                    {habitsDoneToday}/{habits.length}
                  </div>
                </div>
                <div className="os-card p-4">
                  <div className="text-[11px] text-muted">Best Active Streak</div>
                  <div className="font-display text-xl font-bold tabular-nums text-amber-500 dark:text-amber-300 mt-0.5">
                    {bestActiveStreak}d
                  </div>
                </div>
                <div className="os-card p-4">
                  <div className="text-[11px] text-muted">7-Day Consistency</div>
                  <div className="font-display text-xl font-bold tabular-nums text-cyan-500 dark:text-cyan-300 mt-0.5">
                    {overall7dPct}%
                  </div>
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
              {habits.length === 0 ? (
                <div className="sm:col-span-2 os-card p-6">
                  <EmptyGlassState icon={Flame} title="Start your first streak" description="Add a daily habit on the left and check it off each day to track consistency." />
                </div>
              ) : (
                habits.map((h) => {
                  const st = computeHabitStreak(h.completedDates, today);
                  const count30 = new Set(h.completedDates.filter((d) => last30DaysSet.has(d))).size;
                  const consistency30 = Math.round((count30 / 30) * 100);
                  return (
                    <article key={h.id} className="os-card p-5 space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <GlassIconBadge icon={Flame} tone={h.color} size="sm" />
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold truncate">{h.name}</h3>
                            <p className="text-[11px] text-muted flex items-center gap-1.5">
                              {h.category}
                              {h.reminderTime && (
                                <span className="inline-flex items-center gap-0.5"><Bell className="w-3 h-3" /> {h.reminderTime}</span>
                              )}
                            </p>
                          </div>
                        </div>
                        <button type="button" onClick={() => handleDeleteHabit(h.id)} aria-label={`Delete '${h.name}'`} className="p-1 text-muted hover:text-rose-400 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="text-amber-500 dark:text-amber-300 font-semibold">{st.currentStreak}d streak</span>
                        <span className="text-muted">Best: {st.bestStreak}d · 30d: {consistency30}%</span>
                      </div>

                      {/* 30-day consistency bar */}
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                          style={{ width: `${consistency30}%` }}
                        />
                      </div>

                      {/* Interactive 7-day check-in strip */}
                      <div className="grid grid-cols-7 gap-1.5">
                        {last7Days.map((d) => {
                          const done = h.completedDates.includes(d);
                          const label = new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, {
                            weekday: 'narrow',
                            timeZone: 'UTC',
                          });
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => toggleHabitDate(h.id, d)}
                              title={`${d}: ${done ? 'Completed' : 'Click to mark done'}`}
                              aria-label={`Toggle ${h.name} on ${d}`}
                              className={`h-8 rounded-lg text-[10px] font-mono font-semibold cursor-pointer transition-all border ${
                                done
                                  ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-300'
                                  : d === today
                                  ? 'border-cyan-400/50 bg-white/5 text-[var(--text-primary)]'
                                  : 'border-white/10 bg-white/[0.03] text-muted hover:border-white/25'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleHabitToday(h.id)}
                        className={`w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-all inline-flex items-center justify-center gap-1.5 ${
                          st.completedToday ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-600 dark:text-emerald-200' : 'os-btn-primary'
                        }`}
                      >
                        {st.completedToday ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                        {st.completedToday ? 'Completed Today' : 'Check Off Today'}
                      </button>
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
