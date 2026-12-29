import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BellRing,
  Bot,
  Calendar,
  CheckCircle2,
  Circle,
  ClipboardList,
  Eye,
  EyeOff,
  FileText,
  Flame,
  GripVertical,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { GlassIconBadge, GlassStatCard, SkeletonRows } from '../components/GlassUI';
import { computePriorityBreakdown, computeProductivityMetrics, computeWeeklyBuckets } from '../utils/analytics';
import { computeFocusStats, computeGoalProgress, computeHabitStreak } from '../utils/productivity';
import { DEFAULT_DASHBOARD_LAYOUT, forecastGoal, generatePredictiveAlerts } from '../utils/osEnhancements';
import { todayIsoDate } from '../utils/validation';
import { getAuthHeaders } from '../lib/firebase';
import { createTask, updateTask, updateUserProfile } from '../lib/firestore';
import { createBriefing } from '../lib/firestoreExtended';
import type { DashboardWidgetId } from '../types/lifeos';

const WIDGET_LABELS: Record<DashboardWidgetId, string> = {
  stats: 'KPI Stat Cards',
  briefing: 'AI Daily Briefing',
  notifications: 'Predictive Notifications',
  forecast: 'Goal Forecasting',
  charts: 'Productivity Charts',
  tasks_schedule: 'Tasks, Schedule & Activity',
};

export const DashboardPage: React.FC = () => {
  const {
    user,
    profile,
    setProfile,
    tasks,
    setTasks,
    events,
    approvals,
    documents,
    memories,
    agentRuns,
    habits,
    goals,
    focusSessions,
    briefings,
    setBriefings,
    loadingData,
    setRoute,
    notify,
  } = useApp();

  const [quickTask, setQuickTask] = useState('');
  const [adding, setAdding] = useState(false);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [speakingBrief, setSpeakingBrief] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [draggedWidget, setDraggedWidget] = useState<DashboardWidgetId | null>(null);

  const layout: DashboardWidgetId[] = useMemo(() => {
    const saved = profile?.dashboardLayout;
    if (!saved || saved.length === 0) return DEFAULT_DASHBOARD_LAYOUT;
    const valid = saved.filter((id): id is DashboardWidgetId => DEFAULT_DASHBOARD_LAYOUT.includes(id));
    const missing = DEFAULT_DASHBOARD_LAYOUT.filter((id) => !valid.includes(id));
    return [...valid, ...missing];
  }, [profile?.dashboardLayout]);

  const hiddenWidgets: DashboardWidgetId[] = useMemo(
    () => (profile?.hiddenWidgets ?? []).filter((id): id is DashboardWidgetId => DEFAULT_DASHBOARD_LAYOUT.includes(id)),
    [profile?.hiddenWidgets]
  );

  const persistLayout = async (nextLayout: DashboardWidgetId[], nextHidden: DashboardWidgetId[]) => {
    setProfile((prev) =>
      prev ? { ...prev, dashboardLayout: nextLayout, hiddenWidgets: nextHidden } : prev
    );
    if (!user) return;
    try {
      await updateUserProfile(user.uid, { dashboardLayout: nextLayout, hiddenWidgets: nextHidden });
    } catch {
      notify('Could not save layout preference.', 'error');
    }
  };

  const moveWidget = (id: DashboardWidgetId, delta: -1 | 1) => {
    const idx = layout.indexOf(id);
    const target = idx + delta;
    if (idx === -1 || target < 0 || target >= layout.length) return;
    const copy = [...layout];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    persistLayout(copy, hiddenWidgets);
  };

  const reorderWidget = (from: DashboardWidgetId, to: DashboardWidgetId) => {
    if (from === to) return;
    const copy = layout.filter((id) => id !== from);
    const targetIdx = copy.indexOf(to);
    copy.splice(targetIdx, 0, from);
    persistLayout(copy, hiddenWidgets);
  };

  const toggleWidget = (id: DashboardWidgetId) => {
    const nextHidden = hiddenWidgets.includes(id)
      ? hiddenWidgets.filter((h) => h !== id)
      : [...hiddenWidgets, id];
    persistLayout(layout, nextHidden);
  };

  const today = todayIsoDate();
  const metrics = useMemo(() => computeProductivityMetrics(tasks, events, today), [tasks, events, today]);
  const weekly = useMemo(() => computeWeeklyBuckets(tasks), [tasks]);
  const priorities = useMemo(() => computePriorityBreakdown(tasks), [tasks]);

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const overdueTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed' && t.dueDate && t.dueDate < today),
    [tasks, today]
  );
  const eventsToday = useMemo(() => events.filter((e) => e.date === today), [events, today]);
  const activeMemoriesCount = useMemo(() => memories.filter((m) => m.active).length, [memories]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const firstName = (profile?.displayName || user?.displayName || 'there').split(' ')[0];

  const todaysTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== 'completed')
        .sort((a, b) => {
          const aOverdue = a.dueDate && a.dueDate < today ? 1 : 0;
          const bOverdue = b.dueDate && b.dueDate < today ? 1 : 0;
          if (aOverdue !== bOverdue) return bOverdue - aOverdue;
          const score = { high: 3, medium: 2, low: 1 };
          return score[b.priority] - score[a.priority];
        })
        .slice(0, 5),
    [tasks, today]
  );

  const upcomingEvents = useMemo(
    () =>
      events
        .filter((e) => e.date >= today)
        .sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)))
        .slice(0, 5),
    [events, today]
  );

  const briefingText = useMemo(() => {
    const parts: string[] = [];
    const openCount = metrics.pendingCount + metrics.inProgressCount;
    if (openCount === 0 && eventsToday.length === 0) {
      return 'Your workspace is clear right now. Add a task, schedule a focus block, or ask AI Chat to draft a study or project plan.';
    }
    if (openCount > 0) {
      parts.push(
        `You have ${openCount} open task${openCount === 1 ? '' : 's'}${
          overdueTasks.length > 0 ? ` (${overdueTasks.length} overdue)` : ''
        }`
      );
    }
    if (eventsToday.length > 0) {
      parts.push(`${eventsToday.length} event${eventsToday.length === 1 ? '' : 's'} scheduled today`);
    }
    if (pendingApprovals.length > 0) {
      parts.push(`${pendingApprovals.length} agent approval${pendingApprovals.length === 1 ? '' : 's'} awaiting review`);
    }
    const lead = parts.join(', ') + '.';
    const topTask = todaysTasks[0];
    const focus = topTask
      ? ` Recommended top priority: "${topTask.title}" (${topTask.priority} priority).`
      : '';
    const ctx =
      documents.length > 0 || activeMemoriesCount > 0
        ? ` Grounded with ${documents.length} indexed document${documents.length === 1 ? '' : 's'} and ${activeMemoriesCount} active memor${activeMemoriesCount === 1 ? 'y' : 'ies'}.`
        : '';
    return `${lead}${focus}${ctx}`;
  }, [
    metrics.pendingCount,
    metrics.inProgressCount,
    overdueTasks.length,
    eventsToday.length,
    pendingApprovals.length,
    todaysTasks,
    documents.length,
    activeMemoriesCount,
  ]);

  const latestBriefing = useMemo(
    () => briefings.find((b) => b.date === today) || briefings[0] || null,
    [briefings, today]
  );

  const focusStats = useMemo(() => computeFocusStats(focusSessions, today), [focusSessions, today]);
  const completedHabitsToday = useMemo(
    () => habits.filter((h) => computeHabitStreak(h.completedDates, today).completedToday).length,
    [habits, today]
  );
  const activeGoalsAvg = useMemo(() => {
    const active = goals.filter((g) => g.status === 'active');
    if (active.length === 0) return 0;
    return Math.round(active.reduce((s, g) => s + computeGoalProgress(g), 0) / active.length);
  }, [goals]);

  const predictiveAlerts = useMemo(
    () =>
      generatePredictiveAlerts({
        tasks,
        events,
        habits,
        goals,
        pendingApprovalsCount: pendingApprovals.length,
        todayIso: today,
      }),
    [tasks, events, habits, goals, pendingApprovals.length, today]
  );

  const goalForecasts = useMemo(
    () =>
      goals
        .filter((g) => g.status === 'active')
        .slice(0, 4)
        .map((goal) => ({ goal, forecast: forecastGoal(goal, today) })),
    [goals, today]
  );

  const handleGenerateBriefing = async () => {
    if (!user || generatingBrief) return;
    setGeneratingBrief(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          date: today,
          tasksSummary: tasks
            .filter((t) => t.status !== 'completed')
            .slice(0, 12)
            .map((t) => `- [${t.priority}] ${t.title} (due ${t.dueDate || 'none'})`)
            .join('\n'),
          eventsSummary: eventsToday.map((e) => `- ${e.startTime}-${e.endTime}: ${e.title}`).join('\n'),
          habitsSummary: habits
            .slice(0, 10)
            .map((h) => {
              const st = computeHabitStreak(h.completedDates, today);
              return `- ${h.name}: ${st.completedToday ? 'done today' : 'pending'} (${st.currentStreak}d streak)`;
            })
            .join('\n'),
          goalsSummary: goals
            .filter((g) => g.status === 'active')
            .slice(0, 6)
            .map((g) => `- ${g.title}: ${computeGoalProgress(g)}%`)
            .join('\n'),
          memories: memories.filter((m) => m.active).slice(0, 8).map((m) => m.content),
          focusMinutesToday: focusStats.todayMinutes,
          pendingApprovals: pendingApprovals.length,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate daily briefing.');
      const content = String(json.briefing || '').trim();
      const focusPriority = String(json.focusPriority || '').trim().slice(0, 240);
      const id = await createBriefing(user.uid, { date: today, content, focusPriority });
      setBriefings((prev) => [{ id, date: today, content, focusPriority }, ...prev]);
      notify('AI Daily Briefing updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to generate briefing.', 'error');
    } finally {
      setGeneratingBrief(false);
    }
  };

  const handleSpeakBriefing = async () => {
    const text = (latestBriefing?.content || briefingText).replace(/[#*_`]/g, '').slice(0, 1200);
    if (!text || speakingBrief) return;
    setSpeakingBrief(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ text, voice: 'Kore' }),
      });
      const json = await res.json();
      if (!res.ok || !json.audioBase64) throw new Error(json.error || 'Speech synthesis unavailable.');
      const audio = new Audio(`data:${json.mimeType || 'audio/wav'};base64,${json.audioBase64}`);
      audio.onended = () => setSpeakingBrief(false);
      audio.onerror = () => setSpeakingBrief(false);
      await audio.play();
    } catch (err) {
      setSpeakingBrief(false);
      notify(err instanceof Error ? err.message : 'Could not play briefing audio.', 'error');
    }
  };

  const recentActivity = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      meta: string;
      kind: 'task' | 'event' | 'doc' | 'agent';
      route: 'tasks' | 'calendar' | 'documents' | 'agents';
    }> = [];
    tasks.slice(0, 3).forEach((t) =>
      items.push({
        id: `task_${t.id}`,
        title: t.title,
        meta: `Task · ${t.status.replace('_', ' ')} · ${t.priority}`,
        kind: 'task',
        route: 'tasks',
      })
    );
    documents.slice(0, 2).forEach((d) =>
      items.push({
        id: `doc_${d.id}`,
        title: d.name,
        meta: `Document · ${d.pageCount}p · ${d.chunkCount} chunks`,
        kind: 'doc',
        route: 'documents',
      })
    );
    agentRuns.slice(0, 2).forEach((r) =>
      items.push({
        id: `run_${r.id}`,
        title: r.goal,
        meta: `Agent · ${r.agentKey} · ${r.status.replace('_', ' ')}`,
        kind: 'agent',
        route: 'agents',
      })
    );
    upcomingEvents.slice(0, 2).forEach((e) =>
      items.push({
        id: `evt_${e.id}`,
        title: e.title,
        meta: `Event · ${e.date === today ? 'Today' : e.date} at ${e.startTime}`,
        kind: 'event',
        route: 'calendar',
      })
    );
    return items.slice(0, 6);
  }, [tasks, documents, agentRuns, upcomingEvents, today]);

  const donutData = useMemo(() => {
    if (tasks.length === 0) {
      return [{ name: 'No tasks yet', value: 1, color: 'rgba(148,163,184,0.22)' }];
    }
    return [
      { name: 'Completed', value: metrics.completedCount, color: '#22d3ee' },
      { name: 'In Progress', value: metrics.inProgressCount, color: '#8b5cf6' },
      { name: 'To Do', value: metrics.pendingCount, color: '#3b82f6' },
    ];
  }, [tasks.length, metrics.completedCount, metrics.inProgressCount, metrics.pendingCount]);

  const handleToggleComplete = async (taskId: string, current: string) => {
    if (!user) return;
    const next = current === 'completed' ? 'todo' : 'completed';
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: next } : t)));
    try {
      await updateTask(user.uid, taskId, { status: next });
      notify(next === 'completed' ? 'Task completed.' : 'Task reopened.', 'success');
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: current as 'todo' | 'in_progress' | 'completed' } : t)));
      notify('Failed to update task.', 'error');
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !quickTask.trim()) return;
    setAdding(true);
    try {
      const id = await createTask(user.uid, {
        title: quickTask.trim(),
        description: '',
        status: 'todo',
        priority: 'medium',
        category: 'General',
        dueDate: today,
        focusMinutes: 45,
        source: 'dashboard',
      });
      setTasks((prev) => [
        {
          id,
          title: quickTask.trim(),
          description: '',
          status: 'todo',
          priority: 'medium',
          category: 'General',
          dueDate: today,
          focusMinutes: 45,
        },
        ...prev,
      ]);
      setQuickTask('');
      notify('Task added to your board.', 'success');
    } catch {
      notify('Could not create task.', 'error');
    } finally {
      setAdding(false);
    }
  };

  const priorityTone: Record<string, string> = {
    high: 'text-rose-500 dark:text-rose-300',
    medium: 'text-amber-600 dark:text-amber-300',
    low: 'text-emerald-600 dark:text-emerald-300',
  };

  const eventColorBar: Record<string, string> = {
    violet: 'bg-violet-400',
    blue: 'bg-blue-400',
    emerald: 'bg-emerald-400',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
  };

  const activityMeta = {
    task: { icon: ClipboardList, tone: 'violet' as const },
    event: { icon: Calendar, tone: 'blue' as const },
    doc: { icon: FileText, tone: 'cyan' as const },
    agent: { icon: Bot, tone: 'emerald' as const },
  };

  return (
    <div className="space-y-6">
      {/* Large Welcome Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
            {greeting}, <span className="os-gradient-text">{firstName}</span>
          </h1>
          <p className="text-sm text-muted mt-1.5">
            Here is what is happening across your workspace today · {documents.length} documents · {activeMemoriesCount} active memories
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setCustomizing((c) => !c)}
            className={`px-4 py-2.5 rounded-2xl text-xs font-semibold whitespace-nowrap cursor-pointer inline-flex items-center gap-2 ${
              customizing ? 'os-nav-active' : 'os-btn-secondary'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {customizing ? 'Done Customizing' : 'Customize Layout'}
          </button>
          <button
            type="button"
            onClick={() => setRoute('chat')}
            className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold whitespace-nowrap cursor-pointer inline-flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            Ask AI Assistant
          </button>
          <button
            type="button"
            onClick={() => setRoute('documents')}
            className="os-btn-secondary px-4 py-2.5 rounded-2xl text-sm font-medium whitespace-nowrap cursor-pointer"
          >
            Upload Document
          </button>
        </div>
      </div>

      {/* Layout Customizer Drawer */}
      {customizing && (
        <div className="os-card p-4 space-y-3 border-cyan-400/35">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold">Customize &amp; Reorder Dashboard Widgets</h2>
              <p className="text-xs text-muted">Drag widget cards directly on the page, or toggle visibility and order below.</p>
            </div>
            <button
              type="button"
              onClick={() => persistLayout(DEFAULT_DASHBOARD_LAYOUT, [])}
              className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {layout.map((wId, idx) => {
              const hidden = hiddenWidgets.includes(wId);
              return (
                <div key={wId} className="p-2.5 rounded-xl os-subpanel flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate">{WIDGET_LABELS[wId]}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveWidget(wId, -1)}
                      aria-label={`Move ${WIDGET_LABELS[wId]} up`}
                      className="p-1 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === layout.length - 1}
                      onClick={() => moveWidget(wId, 1)}
                      aria-label={`Move ${WIDGET_LABELS[wId]} down`}
                      className="p-1 rounded hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleWidget(wId)}
                      aria-label={hidden ? `Show ${WIDGET_LABELS[wId]}` : `Hide ${WIDGET_LABELS[wId]}`}
                      className="p-1 rounded hover:bg-white/10 cursor-pointer"
                    >
                      {hidden ? <EyeOff className="w-3.5 h-3.5 text-muted" /> : <Eye className="w-3.5 h-3.5 text-cyan-400" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pending Human Approvals Banner */}
      {pendingApprovals.length > 0 && (
        <div className="os-card p-4 border-amber-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <GlassIconBadge icon={ShieldAlert} tone="amber" size="sm" />
            <p className="text-sm">
              <span className="font-semibold font-mono tabular-nums">{pendingApprovals.length}</span>{' '}
              AI agent action{pendingApprovals.length === 1 ? '' : 's'} waiting for your approval.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRoute('agents')}
            className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            Review Queue <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {layout.map((widgetId) => {
        if (hiddenWidgets.includes(widgetId)) return null;

        const wrapDraggable = (node: React.ReactNode) => (
          <div
            key={widgetId}
            draggable={customizing}
            onDragStart={() => setDraggedWidget(widgetId)}
            onDragOver={(e) => {
              if (customizing) e.preventDefault();
            }}
            onDrop={() => {
              if (customizing && draggedWidget) {
                reorderWidget(draggedWidget, widgetId);
                setDraggedWidget(null);
              }
            }}
            className={
              customizing
                ? 'relative rounded-[22px] ring-1 ring-dashed ring-cyan-400/45 p-1 transition-all'
                : ''
            }
          >
            {customizing && (
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-cyan-300 cursor-grab">
                <GripVertical className="w-3.5 h-3.5" />
                {WIDGET_LABELS[widgetId]}
              </div>
            )}
            {node}
          </div>
        );

        if (widgetId === 'stats') {
          return wrapDraggable(
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassStatCard
          label="Pending Tasks"
          value={metrics.pendingCount + metrics.inProgressCount}
          detail={
            overdueTasks.length > 0
              ? `${overdueTasks.length} overdue needs focus`
              : `${metrics.inProgressCount} currently in progress`
          }
          detailTone={overdueTasks.length > 0 ? 'warning' : 'neutral'}
          icon={ClipboardList}
          tone="violet"
          loading={loadingData}
          onClick={() => setRoute('tasks')}
        />
        <GlassStatCard
          label="Tasks Completed"
          value={metrics.completedCount}
          detail={`${metrics.focusHours}h tracked focus time`}
          detailTone="positive"
          icon={CheckCircle2}
          tone="cyan"
          loading={loadingData}
          onClick={() => setRoute('analytics')}
        />
        <GlassStatCard
          label="Upcoming Events"
          value={metrics.upcomingEventsCount}
          detail={
            eventsToday.length > 0
              ? `${eventsToday.length} scheduled for today`
              : 'Clear schedule today'
          }
          detailTone={eventsToday.length > 0 ? 'positive' : 'neutral'}
          icon={Calendar}
          tone="blue"
          loading={loadingData}
          onClick={() => setRoute('calendar')}
        />
        <GlassStatCard
          label="Completion Rate"
          value={`${metrics.completionRate}%`}
          detail={`${metrics.totalCount} total tasks tracked`}
          detailTone={metrics.completionRate >= 60 ? 'positive' : 'neutral'}
          icon={TrendingUp}
          tone="emerald"
          loading={loadingData}
          onClick={() => setRoute('analytics')}
        />
      </div>
          );
        }

        if (widgetId === 'notifications') {
          return wrapDraggable(
            <section className="os-card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <GlassIconBadge icon={BellRing} tone="amber" size="sm" />
                  <div>
                    <h2 className="font-display text-lg font-semibold">Predictive Notifications</h2>
                    <p className="text-xs text-muted">Proactive alerts derived from overdue work, streaks, and goal pace</p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-muted">
                  {predictiveAlerts.length} active
                </span>
              </div>
              {predictiveAlerts.length === 0 ? (
                <p className="text-sm text-secondary py-2">
                  All clear. No schedule collisions, overdue tasks, or at-risk streaks detected.
                </p>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {predictiveAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                        alert.severity === 'high'
                          ? 'bg-rose-500/8 border-rose-400/30'
                          : alert.severity === 'medium'
                          ? 'bg-amber-500/8 border-amber-400/30'
                          : 'os-subpanel'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              alert.severity === 'high'
                                ? 'text-rose-400'
                                : alert.severity === 'medium'
                                ? 'text-amber-400'
                                : 'text-cyan-400'
                            }`}
                          />
                          <span className="truncate">{alert.title}</span>
                        </div>
                        <p className="text-xs text-muted leading-relaxed">{alert.detail}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRoute(alert.route)}
                        className="text-xs font-semibold text-cyan-600 dark:text-cyan-300 hover:underline inline-flex items-center gap-1 w-fit cursor-pointer"
                      >
                        {alert.actionLabel} <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        }

        if (widgetId === 'forecast') {
          return wrapDraggable(
            <section className="os-card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <GlassIconBadge icon={Target} tone="emerald" size="sm" />
                  <div>
                    <h2 className="font-display text-lg font-semibold">Goal Forecasting</h2>
                    <p className="text-xs text-muted">Projected completion dates based on remaining milestones</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRoute('goals')}
                  className="text-xs font-medium text-violet-600 dark:text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  Open Goals <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {goalForecasts.length === 0 ? (
                <p className="text-sm text-muted py-2">
                  No active goals yet. Create a goal to track completion forecasts.
                </p>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {goalForecasts.map(({ goal, forecast }) => (
                    <div key={goal.id} className="p-3.5 rounded-2xl os-subpanel space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{goal.title}</span>
                        <span
                          className={`text-[10px] font-mono uppercase shrink-0 ${
                            forecast.status === 'on_track' || forecast.status === 'completed'
                              ? 'text-emerald-400'
                              : forecast.status === 'overdue'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {forecast.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-violet-500 to-cyan-400"
                          style={{ width: `${forecast.progressPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted font-mono tabular-nums">
                        <span>{forecast.progressPct}% done</span>
                        <span>Est. {forecast.projectedCompletionDate}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        }

        if (widgetId === 'briefing') {
          return wrapDraggable(
      <section className="os-card relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-gradient-to-br from-violet-500/20 via-blue-500/15 to-cyan-400/20 blur-3xl"
        />
        <div className="relative space-y-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0 flex-1">
              <GlassIconBadge icon={Sparkles} tone="cyan" size="md" />
              <div className="space-y-2 min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-muted flex-wrap">
                  <span className="font-semibold text-[var(--text-primary)]">AI Daily Command Center</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{latestBriefing?.date || today}</span>
                  {latestBriefing?.focusPriority && (
                    <span className="px-2 py-0.5 rounded-full bg-cyan-400/15 border border-cyan-300/30 text-cyan-600 dark:text-cyan-200 text-[11px] font-medium">
                      Top Focus: {latestBriefing.focusPriority}
                    </span>
                  )}
                </div>
                {latestBriefing ? (
                  <div className="os-prose text-sm max-w-3xl">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{latestBriefing.content}</ReactMarkdown>
                  </div>
                ) : (
                  <p className="text-sm text-secondary leading-relaxed max-w-3xl">{briefingText}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={handleSpeakBriefing}
                disabled={speakingBrief}
                className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {speakingBrief ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
                {speakingBrief ? 'Playing' : 'Listen'}
              </button>
              <button
                type="button"
                onClick={handleGenerateBriefing}
                disabled={generatingBrief}
                className="os-btn-primary px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {generatingBrief ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {generatingBrief ? 'Generating...' : 'Generate AI Briefing'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t os-divider">
            <button
              type="button"
              onClick={() => setRoute('focus')}
              className="p-3 rounded-2xl os-subpanel hover:border-white/25 transition-colors flex items-center gap-2.5 text-left cursor-pointer"
            >
              <Timer className="w-4 h-4 text-cyan-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold font-mono tabular-nums">{focusStats.todayMinutes}m</div>
                <div className="text-[11px] text-muted truncate">Focus Today</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRoute('goals')}
              className="p-3 rounded-2xl os-subpanel hover:border-white/25 transition-colors flex items-center gap-2.5 text-left cursor-pointer"
            >
              <Flame className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold font-mono tabular-nums">{completedHabitsToday}/{habits.length}</div>
                <div className="text-[11px] text-muted truncate">Habits Done</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRoute('goals')}
              className="p-3 rounded-2xl os-subpanel hover:border-white/25 transition-colors flex items-center gap-2.5 text-left cursor-pointer"
            >
              <Target className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold font-mono tabular-nums">{activeGoalsAvg}%</div>
                <div className="text-[11px] text-muted truncate">Goals Avg</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRoute('voice')}
              className="p-3 rounded-2xl os-subpanel hover:border-white/25 transition-colors flex items-center gap-2.5 text-left cursor-pointer"
            >
              <Mic className="w-4 h-4 text-violet-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">Voice AI</div>
                <div className="text-[11px] text-muted truncate">Hands-Free</div>
              </div>
            </button>
          </div>
        </div>
      </section>
          );
        }

        if (widgetId === 'charts') {
          return wrapDraggable(
      <div className="grid lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 os-card p-6 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-lg font-semibold">Productivity Overview</h2>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="font-display text-2xl font-bold tabular-nums">{metrics.focusHours}h</span>
                <span className="text-xs font-medium text-emerald-600 dark:text-cyan-300">
                  {metrics.completedCount} completed · {metrics.pendingCount + metrics.inProgressCount} open
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRoute('analytics')}
              className="text-xs font-medium text-violet-600 dark:text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              Full Analytics <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={weekly} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashAreaStroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#8b5cf6" />
                    <stop offset="50%" stopColor="#3b82f6" />
                    <stop offset="100%" stopColor="#22d3ee" />
                  </linearGradient>
                  <linearGradient id="dashAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.38} />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="day" stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--tooltip-bg)',
                    border: '1px solid var(--tooltip-border)',
                    borderRadius: 14,
                    color: 'var(--tooltip-text)',
                    backdropFilter: 'blur(12px)',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="hours"
                  name="Focus Hours"
                  stroke="url(#dashAreaStroke)"
                  strokeWidth={2.75}
                  fill="url(#dashAreaFill)"
                  activeDot={{ r: 5, fill: '#22d3ee', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 os-card p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold">Task Progress</h2>
            <p className="text-xs text-muted mt-0.5">Live breakdown across your board</p>
          </div>

          <div className="flex items-center gap-5 my-4">
            <div className="w-36 h-36 relative shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    innerRadius={48}
                    outerRadius={66}
                    strokeWidth={0}
                    paddingAngle={tasks.length > 0 ? 2 : 0}
                  >
                    {donutData.map((entry, idx) => (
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
                <span className="font-display text-2xl font-bold tabular-nums">{metrics.completionRate}%</span>
                <span className="text-[11px] text-muted">Complete</span>
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2.5 text-xs">
              {[
                { label: 'Completed', value: metrics.completedCount, dot: 'bg-cyan-400' },
                { label: 'In Progress', value: metrics.inProgressCount, dot: 'bg-violet-400' },
                { label: 'To Do', value: metrics.pendingCount, dot: 'bg-blue-400' },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-secondary truncate">
                    <span className={`w-2 h-2 rounded-full ${row.dot}`} aria-hidden="true" />
                    {row.label}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">{row.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t os-divider grid grid-cols-3 gap-2 text-center">
            {priorities.map((p) => (
              <div key={p.name}>
                <div className="font-display text-base font-bold tabular-nums">{p.value}</div>
                <div className="text-[11px] text-muted">{p.name}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
          );
        }

        if (widgetId === 'tasks_schedule') {
          return wrapDraggable(
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-5 os-card p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-semibold">Upcoming Tasks</h2>
            <button
              type="button"
              onClick={() => setRoute('tasks')}
              className="text-xs font-medium text-violet-600 dark:text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <form onSubmit={handleQuickAdd} className="flex items-center gap-2 mb-4">
            <input
              type="text"
              value={quickTask}
              onChange={(e) => setQuickTask(e.target.value)}
              placeholder="Add a quick task..."
              aria-label="Quick add task"
              className="os-input flex-1 px-3.5 py-2.5 rounded-2xl text-sm"
            />
            <button
              type="submit"
              disabled={adding || !quickTask.trim()}
              className="os-btn-primary px-3.5 py-2.5 rounded-2xl text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Add</span>
            </button>
          </form>

          {loadingData ? (
            <SkeletonRows rows={4} />
          ) : todaysTasks.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted">
              No pending tasks yet. Add your first task above or generate a plan in AI Chat.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {todaysTasks.map((task) => {
                const isOverdue = Boolean(task.dueDate && task.dueDate < today);
                return (
                  <div key={task.id} className="py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleComplete(task.id, task.status)}
                      aria-label={`Mark '${task.title}' complete`}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                    >
                      <Circle className="w-4 h-4 text-muted group-hover:text-cyan-400 shrink-0 transition-colors" />
                      <span className="text-sm font-medium truncate group-hover:text-cyan-400 transition-colors">
                        {task.title}
                      </span>
                    </button>
                    <div className="flex items-center gap-2.5 shrink-0 text-xs">
                      {task.dueDate && (
                        <span
                          className={`font-mono tabular-nums ${
                            isOverdue ? 'text-rose-500 dark:text-rose-300 font-semibold' : 'text-muted'
                          }`}
                        >
                          {isOverdue ? 'Overdue' : task.dueDate}
                        </span>
                      )}
                      <span className={`font-medium capitalize ${priorityTone[task.priority]}`}>
                        {task.priority}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-3 os-card p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-semibold">Schedule</h2>
            <button
              type="button"
              onClick={() => setRoute('calendar')}
              className="text-xs font-medium text-violet-600 dark:text-cyan-300 hover:underline cursor-pointer"
            >
              Calendar
            </button>
          </div>

          {loadingData ? (
            <SkeletonRows rows={3} />
          ) : upcomingEvents.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted">
              No upcoming events scheduled yet.
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="py-2.5 border-b os-divider last:border-b-0 flex items-center gap-3"
                >
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-8 rounded-full shrink-0 ${eventColorBar[evt.color] || 'bg-violet-400'}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{evt.title}</div>
                    <div className="text-xs text-muted font-mono tabular-nums mt-0.5">
                      {evt.date === today ? 'Today' : evt.date} · {evt.startTime}–{evt.endTime}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 os-card p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-lg font-semibold">Recent Activity</h2>
            <span className="text-xs text-muted font-mono tabular-nums">{recentActivity.length} items</span>
          </div>

          {loadingData ? (
            <SkeletonRows rows={4} />
          ) : recentActivity.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted">
              Your recent tasks, documents, events, and agent runs will appear here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentActivity.map((item) => {
                const cfg = activityMeta[item.kind];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoute(item.route)}
                    className="w-full text-left p-2.5 rounded-2xl hover:bg-white/8 transition-colors flex items-center gap-3 cursor-pointer"
                  >
                    <GlassIconBadge icon={cfg.icon} tone={cfg.tone} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{item.title}</div>
                      <div className="text-[11px] text-muted truncate mt-0.5">{item.meta}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
          );
        }

        return null;
      })}
    </div>
  );
};
