import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { GlassStatCard, PageHeader } from '../components/GlassUI';
import { createFocusSession } from '../lib/firestoreExtended';
import { computeFocusStats, formatTimerSeconds } from '../utils/productivity';
import { todayIsoDate } from '../utils/validation';

const MODES = [
  { id: 'focus' as const, label: 'Deep Focus', minutes: 25 },
  { id: 'short_break' as const, label: 'Short Break', minutes: 5 },
  { id: 'long_break' as const, label: 'Long Break', minutes: 15 },
];

export const FocusPage: React.FC = () => {
  const { user, profile, tasks, focusSessions, setFocusSessions, notify } = useApp();
  const [mode, setMode] = useState<'focus' | 'short_break' | 'long_break'>('focus');
  const [customMinutes, setCustomMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');

  const today = todayIsoDate();
  const stats = useMemo(() => computeFocusStats(focusSessions, today), [focusSessions, today]);
  const dailyGoal = profile?.dailyFocusGoal || 180;
  const goalPct = Math.min(100, Math.round((stats.todayMinutes / dailyGoal) * 100));

  const switchMode = (m: 'focus' | 'short_break' | 'long_break', mins: number) => {
    setRunning(false);
    setMode(m);
    setCustomMinutes(mins);
    setSecondsLeft(mins * 60);
  };

  const logSession = async (durationMinutes: number) => {
    if (!user) return;
    const label = (taskTitle.trim() || (mode === 'focus' ? 'Deep Work Session' : 'Break')).slice(0, 180);
    const completedAt = new Date().toISOString();
    try {
      const id = await createFocusSession(user.uid, {
        taskTitle: label,
        durationMinutes,
        mode,
        date: today,
        completedAt,
      });
      setFocusSessions((prev) => [{ id, taskTitle: label, durationMinutes, mode, date: today, completedAt }, ...prev]);
      notify(mode === 'focus' ? `Logged ${durationMinutes}m focus session.` : 'Break completed.', 'success');
    } catch {
      notify('Could not log focus session.', 'error');
    }
  };

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          void logSession(customMinutes);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, customMinutes, mode, taskTitle]);

  const totalSecs = Math.max(1, customMinutes * 60);
  const progress = 1 - secondsLeft / totalSecs;
  const circumference = 2 * Math.PI * 104;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Focus Mode"
        subtitle="Stay in deep flow with a Pomodoro timer, task binding, and live weekly focus analytics."
      />

      <div className="grid sm:grid-cols-3 gap-4">
        <GlassStatCard label="Focus Today" value={`${stats.todayMinutes}m`} detail={`${goalPct}% of ${dailyGoal}m goal`} icon={Timer} tone="cyan" detailTone={goalPct >= 100 ? 'positive' : 'neutral'} />
        <GlassStatCard label="Total Sessions" value={stats.sessionCount} detail="Logged deep-work blocks" icon={CheckCircle2} tone="violet" />
        <GlassStatCard label="Total Focus Time" value={`${(stats.totalMinutes / 60).toFixed(1)}h`} detail="All recorded focus blocks" icon={Play} tone="blue" />
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-6 os-card p-6 sm:p-8 flex flex-col items-center gap-6">
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => switchMode(m.id, m.minutes)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
                  mode === m.id ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="relative w-60 h-60 flex items-center justify-center">
            <svg className="w-60 h-60 -rotate-90" viewBox="0 0 240 240" aria-hidden="true">
              <defs>
                <linearGradient id="focusRingGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#8b5cf6" />
                  <stop offset="50%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
              <circle cx="120" cy="120" r="104" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="10" />
              <circle
                cx="120"
                cy="120"
                r="104"
                fill="none"
                stroke="url(#focusRingGrad)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-700"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-5xl font-bold tabular-nums tracking-tight">
                {formatTimerSeconds(secondsLeft)}
              </span>
              <span className="text-xs text-muted mt-1 capitalize">{mode.replace('_', ' ')}</span>
            </div>
          </div>

          <div className="w-full max-w-sm space-y-2">
            <label htmlFor="focus-task" className="block text-xs font-medium text-secondary">
              Focus Task
            </label>
            <input
              id="focus-task"
              list="focus-task-options"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="What are you focusing on?"
              className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            />
            <datalist id="focus-task-options">
              {tasks.filter((t) => t.status !== 'completed').slice(0, 10).map((t) => (
                <option key={t.id} value={t.title} />
              ))}
            </datalist>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="os-btn-primary px-7 py-3 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {running ? 'Pause' : 'Start Focus'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setSecondsLeft(customMinutes * 60);
              }}
              aria-label="Reset timer"
              className="os-btn-secondary p-3 rounded-2xl cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const elapsed = Math.max(1, Math.round((customMinutes * 60 - secondsLeft) / 60) || customMinutes);
                setRunning(false);
                void logSession(elapsed);
                setSecondsLeft(customMinutes * 60);
              }}
              className="os-btn-secondary px-4 py-3 rounded-2xl text-xs font-semibold cursor-pointer"
            >
              Log Now
            </button>
          </div>
        </section>

        <section className="lg:col-span-6 os-card p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold">Last 7 Days Focus Minutes</h2>
            <p className="text-xs text-muted mt-0.5">Real completed Pomodoro blocks saved to your account</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.last7Days} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="focusBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22d3ee" />
                    <stop offset="100%" stopColor="#8b5cf6" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="label" stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--tooltip-bg)',
                    border: '1px solid var(--tooltip-border)',
                    borderRadius: 12,
                    color: 'var(--tooltip-text)',
                  }}
                />
                <Bar dataKey="minutes" name="Minutes" fill="url(#focusBarGrad)" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="pt-3 border-t os-divider space-y-2">
            <h3 className="text-xs font-semibold text-secondary">Recent Sessions</h3>
            {focusSessions.length === 0 ? (
              <p className="text-xs text-muted">Complete a session to build your focus history.</p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {focusSessions.slice(0, 6).map((s) => (
                  <div key={s.id} className="flex items-center justify-between text-xs py-1.5 border-b os-divider last:border-b-0">
                    <span className="truncate font-medium">{s.taskTitle}</span>
                    <span className="font-mono text-muted shrink-0 ml-2">{s.durationMinutes}m · {s.date}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
