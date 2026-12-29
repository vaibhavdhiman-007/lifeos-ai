import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Download, Loader2, Sparkles } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import {
  computePriorityBreakdown,
  computeProductivityMetrics,
  computeWeeklyBuckets,
  formatCsvCell,
} from '../utils/analytics';
import { computeGoalProgress, computePredictiveMetrics } from '../utils/productivity';
import { todayIsoDate } from '../utils/validation';

export const AnalyticsPage: React.FC = () => {
  const {
    tasks,
    events,
    documents,
    agentRuns,
    habits,
    focusSessions,
    goals,
    learningItems,
    timeLogs,
    notify,
  } = useApp();
  const [range, setRange] = useState<'week' | 'all'>('week');
  const [forecast, setForecast] = useState<string>('');
  const [forecasting, setForecasting] = useState(false);

  const today = todayIsoDate();
  const metrics = useMemo(() => computeProductivityMetrics(tasks, events, today), [tasks, events, today]);
  const weekly = useMemo(() => computeWeeklyBuckets(tasks), [tasks]);
  const priorities = useMemo(() => computePriorityBreakdown(tasks), [tasks]);
  const predictive = useMemo(
    () => computePredictiveMetrics(tasks, habits, focusSessions, today),
    [tasks, habits, focusSessions, today]
  );

  const learningBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    learningItems.forEach((item) => {
      const key = item.kind.replace('_', ' ');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
  }, [learningItems]);

  const trackedHours = useMemo(
    () => Number((timeLogs.reduce((sum, l) => sum + l.durationMinutes, 0) / 60).toFixed(1)),
    [timeLogs]
  );

  const riskStyle =
    predictive.burnoutRisk === 'high'
      ? 'bg-rose-500/15 border-rose-400/40 text-rose-500 dark:text-rose-200'
      : predictive.burnoutRisk === 'moderate'
      ? 'bg-amber-500/15 border-amber-400/40 text-amber-600 dark:text-amber-200'
      : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-600 dark:text-emerald-200';

  const handleForecast = async () => {
    if (forecasting) return;
    setForecasting(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/predict-productivity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(predictive),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate forecast.');
      setForecast(data.forecast || '');
      notify('7-day productivity forecast ready.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Forecast failed.', 'error');
    } finally {
      setForecasting(false);
    }
  };

  const donutData = [
    { name: 'Completed', value: Math.max(0, metrics.completedCount), color: '#22d3ee' },
    { name: 'In Progress', value: Math.max(0, metrics.inProgressCount), color: '#8b5cf6' },
    { name: 'To Do', value: Math.max(0, metrics.pendingCount), color: '#3b82f6' },
  ];
  const hasTasks = tasks.length > 0;

  const exportCsv = () => {
    const header = ['Title', 'Status', 'Priority', 'Category', 'Due Date', 'Focus Minutes'].map(formatCsvCell).join(',');
    const rows = tasks.map((t) =>
      [t.title, t.status, t.priority, t.category, t.dueDate || '', t.focusMinutes ?? 0]
        .map(formatCsvCell)
        .join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifeos-analytics-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported analytics CSV.', 'success');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Predictive Analytics"
        subtitle="Track completion velocity, focus hours, workload risk, and AI-projected momentum."
        actions={
          <>
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as 'week' | 'all')}
              aria-label="Select analytics range"
              className="os-input px-3.5 py-2 rounded-xl text-sm"
            >
              <option value="week">This Week</option>
              <option value="all">All Time</option>
            </select>
            <button
              type="button"
              onClick={exportCsv}
              className="os-btn-secondary px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
          </>
        }
      />

      <section className="os-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <GlassIconBadge icon={Activity} tone="cyan" size="sm" />
            <div>
              <h2 className="font-display text-lg font-semibold">Predictive Productivity</h2>
              <p className="text-xs text-muted">Live projection computed from open tasks, overdue load, habits, and focus sessions.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={forecasting}
            onClick={handleForecast}
            className="os-btn-primary px-4 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {forecasting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{forecasting ? 'Forecasting...' : 'Generate 7-Day AI Forecast'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="p-4 rounded-2xl os-subpanel space-y-1">
            <div className="text-xs text-muted">Readiness Score</div>
            <div className="font-display text-2xl font-bold tabular-nums">{predictive.readinessScore}/100</div>
          </div>
          <div className="p-4 rounded-2xl os-subpanel space-y-1">
            <div className="text-xs text-muted">Projected 7d Done</div>
            <div className="font-display text-2xl font-bold tabular-nums">{predictive.projectedCompletions7d}</div>
          </div>
          <div className="p-4 rounded-2xl os-subpanel space-y-1.5">
            <div className="text-xs text-muted">Workload Risk</div>
            <div>
              <span className={`inline-block px-2.5 py-0.5 rounded-lg border text-xs font-semibold capitalize ${riskStyle}`}>
                {predictive.burnoutRisk}
              </span>
            </div>
          </div>
          <div className="p-4 rounded-2xl os-subpanel space-y-1">
            <div className="text-xs text-muted">Habit Consistency</div>
            <div className="font-display text-2xl font-bold tabular-nums">{predictive.habitConsistencyPct}%</div>
          </div>
          <div className="p-4 rounded-2xl os-subpanel space-y-1 col-span-2 lg:col-span-1">
            <div className="text-xs text-muted">7-Day Focus</div>
            <div className="font-display text-2xl font-bold tabular-nums">{predictive.focusHours7d}h</div>
          </div>
        </div>

        {forecast && (
          <div className="p-5 rounded-2xl os-subpanel border border-cyan-400/25 os-prose text-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{forecast}</ReactMarkdown>
          </div>
        )}
      </section>

      <div className="grid lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 os-card p-6 flex flex-col justify-between">
          <h2 className="font-display text-lg font-semibold mb-4">Productivity Overview</h2>
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="w-48 h-48 relative shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={hasTasks ? donutData : [{ name: 'Empty', value: 1, color: 'rgba(148,163,184,0.22)' }]}
                    dataKey="value"
                    innerRadius={58}
                    outerRadius={80}
                    strokeWidth={0}
                    paddingAngle={hasTasks ? 2 : 0}
                  >
                    {(hasTasks ? donutData : [{ name: 'Empty', value: 1, color: 'rgba(148,163,184,0.22)' }]).map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: 'var(--tooltip-bg)',
                      border: '1px solid var(--tooltip-border)',
                      borderRadius: 12,
                      color: 'var(--tooltip-text)',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="font-display text-3xl font-bold tabular-nums">{metrics.completionRate}%</span>
                <span className="text-xs text-muted">Completed</span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-secondary">Tasks Completed</span>
                <span className="font-mono font-semibold tabular-nums">{metrics.completedCount}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Tasks Pending</span>
                <span className="font-mono font-semibold tabular-nums">{metrics.pendingCount + metrics.inProgressCount}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Focus Hours</span>
                <span className="font-mono font-semibold tabular-nums">{metrics.focusHours}h</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Indexed Documents</span>
                <span className="font-mono font-semibold tabular-nums">{documents.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-secondary">Agent Runs</span>
                <span className="font-mono font-semibold tabular-nums">{agentRuns.length}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 os-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-semibold">
              {range === 'week' ? 'Weekly Productivity' : 'Focus Distribution'}
            </h2>
            <span className="text-xs text-muted">Tasks &amp; hours by weekday</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="barViolet" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b5cf6" />
                    <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.75} />
                  </linearGradient>
                  <linearGradient id="barCyan" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22d3ee" />
                    <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.65} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="day" stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--tooltip-bg)',
                    border: '1px solid var(--tooltip-border)',
                    borderRadius: 12,
                    color: 'var(--tooltip-text)',
                  }}
                />
                <Bar dataKey="completed" name="Completed Tasks" fill="url(#barCyan)" radius={[8, 8, 0, 0]} />
                <Bar dataKey="active" name="Open Tasks" fill="url(#barViolet)" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="os-card p-6">
        <h2 className="font-display text-lg font-semibold mb-4">Workload by Priority</h2>
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={priorities} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="barHorizGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#8b5cf6" />
                  <stop offset="55%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" horizontal={false} />
              <XAxis type="number" stroke="var(--chart-axis)" fontSize={12} allowDecimals={false} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} width={64} />
              <Tooltip
                contentStyle={{
                  background: 'var(--tooltip-bg)',
                  border: '1px solid var(--tooltip-border)',
                  borderRadius: 12,
                  color: 'var(--tooltip-text)',
                }}
              />
              <Bar dataKey="value" name="Tasks" fill="url(#barHorizGrad)" radius={[0, 8, 8, 0]} barSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 os-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Learning Activity</h2>
            <span className="text-xs font-mono text-muted tabular-nums">
              {learningItems.length} study asset{learningItems.length === 1 ? '' : 's'}
            </span>
          </div>
          {learningBreakdown.length === 0 ? (
            <p className="text-xs text-muted py-8 text-center">
              Generate notes, quizzes, mind maps, or flashcards in Learning Suite to see breakdowns here.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={learningBreakdown} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="name" stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--chart-axis)" fontSize={11} allowDecimals={false} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--tooltip-bg)',
                      border: '1px solid var(--tooltip-border)',
                      borderRadius: 12,
                      color: 'var(--tooltip-text)',
                    }}
                  />
                  <Bar dataKey="count" name="Items" fill="url(#barCyan)" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 os-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Goal Progress &amp; Time</h2>
            <span className="text-xs font-mono text-cyan-500 dark:text-cyan-300 tabular-nums">
              {trackedHours}h logged
            </span>
          </div>
          {goals.length === 0 ? (
            <p className="text-xs text-muted py-8 text-center">
              Create goals and milestones in Goals &amp; Habits to track real completion percentages here.
            </p>
          ) : (
            <div className="space-y-3.5 max-h-56 overflow-y-auto pr-1">
              {goals.slice(0, 6).map((g) => {
                const pct = computeGoalProgress(g);
                return (
                  <div key={g.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium truncate">{g.title}</span>
                      <span className="font-mono text-muted tabular-nums shrink-0">{pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

