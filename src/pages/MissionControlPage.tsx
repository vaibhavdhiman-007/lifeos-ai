import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  CheckSquare,
  FolderKanban,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, GlassStatCard, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createEvent, createMemory, createTask, resolveApproval } from '../lib/firestore';
import { computeProjectStats } from '../utils/osEnhancements';
import { todayIsoDate } from '../utils/validation';
import type { ApprovalItem } from '../types/lifeos';

type StreamTab = 'all' | 'tasks' | 'projects' | 'agents' | 'automations';

export const MissionControlPage: React.FC = () => {
  const {
    user,
    tasks,
    projects,
    agentRuns,
    approvals,
    workflows,
    focusSessions,
    setApprovals,
    setTasks,
    setEvents,
    setMemories,
    setRoute,
    refreshAll,
    notify,
  } = useApp();

  const [tab, setTab] = useState<StreamTab>('all');
  const [liveClock, setLiveClock] = useState(() => new Date());
  const [pulseActive, setPulseActive] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [brief, setBrief] = useState('');
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  useEffect(() => {
    if (!pulseActive) return;
    const id = window.setInterval(() => setLiveClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [pulseActive]);

  const today = todayIsoDate();

  const telemetry = useMemo(() => {
    const openTasks = tasks.filter((t) => t.status !== 'completed');
    const inProgress = openTasks.filter((t) => t.status === 'in_progress');
    const overdue = openTasks.filter((t) => t.dueDate && t.dueDate < today);
    const highPriorityOpen = openTasks.filter((t) => t.priority === 'high');

    const activeProjects = projects.filter((p) => p.status === 'active');
    const pendingApprovals = approvals.filter((a) => a.status === 'pending');
    const runningAgents = agentRuns.filter((r) => r.status === 'running');
    const failedRuns = agentRuns.filter((r) => r.status === 'failed');
    const enabledWorkflows = workflows.filter((w) => w.enabled);
    const pausedWorkflows = workflows.filter((w) => !w.enabled);
    const workflowRuns = agentRuns.filter((r) => r.goal.startsWith('Workflow:'));

    const healthScore = Math.max(
      20,
      Math.min(
        100,
        100 - overdue.length * 6 - failedRuns.length * 8 - Math.max(0, pendingApprovals.length - 2) * 4
      )
    );

    const topBlockers: string[] = [
      ...overdue.slice(0, 3).map((t) => `Overdue task: ${t.title} (due ${t.dueDate})`),
      ...pendingApprovals.slice(0, 2).map((a) => `Pending approval: ${a.title}`),
      ...failedRuns.slice(0, 2).map((r) => `Failed run: ${r.goal}`),
    ];

    return {
      openTasks,
      inProgress,
      overdue,
      highPriorityOpen,
      activeProjects,
      pendingApprovals,
      runningAgents,
      failedRuns,
      enabledWorkflows,
      pausedWorkflows,
      workflowRuns,
      healthScore,
      topBlockers,
    };
  }, [tasks, projects, agentRuns, approvals, workflows, today]);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await refreshAll();
      notify('Mission Control telemetry refreshed.', 'success');
    } finally {
      setSyncing(false);
    }
  };

  const handleGenerateBrief = async () => {
    if (loadingBrief) return;
    setLoadingBrief(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/mission-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          openTasks: telemetry.openTasks.length,
          inProgressTasks: telemetry.inProgress.length,
          overdueTasks: telemetry.overdue.length,
          highPriorityOpen: telemetry.highPriorityOpen.length,
          activeProjects: telemetry.activeProjects.length,
          pendingApprovals: telemetry.pendingApprovals.length,
          runningAgents: telemetry.runningAgents.length,
          failedRuns: telemetry.failedRuns.length,
          enabledWorkflows: telemetry.enabledWorkflows.length,
          pausedWorkflows: telemetry.pausedWorkflows.length,
          topBlockers: telemetry.topBlockers,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate brief.');
      setBrief(String(json.brief || ''));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Brief failed.', 'error');
    } finally {
      setLoadingBrief(false);
    }
  };

  const handleResolveApproval = async (ap: ApprovalItem, decision: 'approved' | 'rejected') => {
    if (!user || resolvingId) return;
    setResolvingId(ap.id);
    try {
      if (decision === 'approved') {
        const payload = ap.payload || {};
        const priorityRaw = payload.priority;
        const priority: 'low' | 'medium' | 'high' =
          priorityRaw === 'low' || priorityRaw === 'high' ? priorityRaw : 'medium';
        const dueDate = typeof payload.dueDate === 'string' ? payload.dueDate : undefined;

        if (ap.actionType === 'create_task') {
          const id = await createTask(user.uid, {
            title: ap.title,
            description: ap.description || '',
            priority,
            status: 'todo',
            category: 'Agent',
            dueDate,
          });
          setTasks((prev) => [
            {
              id,
              title: ap.title,
              description: ap.description || '',
              priority,
              status: 'todo',
              category: 'Agent',
              dueDate,
            },
            ...prev,
          ]);
        } else if (ap.actionType === 'create_event') {
          const date = typeof payload.date === 'string' ? payload.date : dueDate || today;
          const startTime = typeof payload.startTime === 'string' ? payload.startTime : '09:00';
          const endTime = typeof payload.endTime === 'string' ? payload.endTime : '10:00';
          const id = await createEvent(user.uid, {
            title: ap.title,
            description: ap.description,
            date,
            startTime,
            endTime,
            color: 'violet',
          });
          setEvents((prev) => [
            { id, title: ap.title, description: ap.description, date, startTime, endTime, color: 'violet' },
            ...prev,
          ]);
        } else if (ap.actionType === 'save_memory') {
          const id = await createMemory(user.uid, {
            content: ap.description || ap.title,
            category: 'fact',
            importance: 3,
            source: 'Mission Control',
            active: true,
          });
          setMemories((prev) => [
            { id, content: ap.description || ap.title, category: 'fact', importance: 3, source: 'Mission Control', active: true },
            ...prev,
          ]);
        }
      }
      await resolveApproval(user.uid, ap.id, decision);
      setApprovals((prev) => prev.map((a) => (a.id === ap.id ? { ...a, status: decision } : a)));
      notify(decision === 'approved' ? `Approved: ${ap.title}` : `Rejected: ${ap.title}`, 'success');
    } catch {
      notify('Could not update approval.', 'error');
    } finally {
      setResolvingId(null);
    }
  };

  const todayFocusMins = focusSessions
    .filter((s) => s.mode === 'focus' && s.date === today)
    .reduce((sum, s) => sum + s.durationMinutes, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mission Control"
        subtitle="Centralized live telemetry across your tasks, projects, AI agents, pending approvals, and workflow automations."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="os-glass px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs font-mono">
              <span
                className={`w-2 h-2 rounded-full ${
                  pulseActive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              <span>{liveClock.toLocaleTimeString()}</span>
            </div>
            <button
              type="button"
              onClick={() => setPulseActive((v) => !v)}
              className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {pulseActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {pulseActive ? 'Pause' : 'Live'}
            </button>
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync
            </button>
            <button
              type="button"
              onClick={handleGenerateBrief}
              disabled={loadingBrief}
              className="os-btn-primary px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {loadingBrief ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              AI Situation Brief
            </button>
          </div>
        }
      />

      {/* Live Health & Subsystem KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <GlassStatCard
          label="System Health"
          value={`${telemetry.healthScore}%`}
          detail={telemetry.overdue.length ? `${telemetry.overdue.length} overdue signal(s)` : 'All channels nominal'}
          detailTone={telemetry.healthScore >= 80 ? 'positive' : 'warning'}
          icon={Activity}
          tone={telemetry.healthScore >= 80 ? 'emerald' : 'amber'}
        />
        <GlassStatCard
          label="Open Tasks"
          value={telemetry.openTasks.length}
          detail={`${telemetry.inProgress.length} active · ${telemetry.highPriorityOpen.length} high`}
          icon={CheckSquare}
          tone="blue"
          onClick={() => setRoute('tasks')}
        />
        <GlassStatCard
          label="Agent Queue"
          value={telemetry.pendingApprovals.length}
          detail={`${telemetry.runningAgents.length} running · ${telemetry.failedRuns.length} failed`}
          detailTone={telemetry.pendingApprovals.length > 0 ? 'warning' : 'positive'}
          icon={Bot}
          tone="violet"
          onClick={() => setRoute('agents')}
        />
        <GlassStatCard
          label="Automations"
          value={`${telemetry.enabledWorkflows.length}/${workflows.length}`}
          detail={`${telemetry.pausedWorkflows.length} paused · ${todayFocusMins}m focus today`}
          icon={Workflow}
          tone="cyan"
          onClick={() => setRoute('workflows')}
        />
      </div>

      {/* AI Situation Brief */}
      {brief && (
        <section className="os-card p-5 border-cyan-400/35 bg-gradient-to-br from-violet-500/10 via-transparent to-cyan-500/10 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" /> Live AI Situation Brief
            </div>
            <button
              type="button"
              onClick={() => setBrief('')}
              aria-label="Dismiss brief"
              className="text-muted hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="os-prose text-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{brief}</ReactMarkdown>
          </div>
        </section>
      )}

      {/* Pending Approvals Alert Strip */}
      {telemetry.pendingApprovals.length > 0 && (
        <section className="os-card p-5 border-amber-400/35 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <GlassIconBadge icon={ShieldAlert} tone="amber" size="sm" />
              <div>
                <h2 className="font-display text-sm font-bold">
                  Approval Gate ({telemetry.pendingApprovals.length} waiting)
                </h2>
                <p className="text-xs text-muted">
                  Review proposed agent actions before they write to your workspace.
                </p>
              </div>
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-2.5">
            {telemetry.pendingApprovals.slice(0, 6).map((ap) => (
              <div
                key={ap.id}
                className="p-3 rounded-xl bg-white/[0.04] border border-white/15 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{ap.title}</div>
                  <div className="text-[11px] text-muted truncate capitalize">
                    {ap.actionType.replace('_', ' ')}
                    {typeof ap.payload?.dueDate === 'string' ? ` · ${ap.payload.dueDate}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={resolvingId === ap.id}
                    onClick={() => handleResolveApproval(ap, 'rejected')}
                    aria-label={`Reject ${ap.title}`}
                    className="p-1.5 rounded-lg text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={resolvingId === ap.id}
                    onClick={() => handleResolveApproval(ap, 'approved')}
                    className="os-btn-primary px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3 h-3" /> Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filter Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl os-glass">
        {([
          ['all', 'All Subsystems'],
          ['tasks', `Tasks (${telemetry.openTasks.length})`],
          ['projects', `Projects (${projects.length})`],
          ['agents', `Agents (${agentRuns.length})`],
          ['automations', `Automations (${workflows.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === key ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Live Monitoring Grid */}
      <div className="grid lg:grid-cols-2 gap-5">
        {(tab === 'all' || tab === 'tasks') && (
          <section className="os-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-blue-400" /> Tasks Radar
              </h2>
              <button
                type="button"
                onClick={() => setRoute('tasks')}
                className="text-xs text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Open <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {telemetry.openTasks.length === 0 ? (
              <EmptyGlassState icon={CheckSquare} title="Queue clear" description="All tasks are completed." />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {[...telemetry.overdue, ...telemetry.highPriorityOpen.filter((t) => !telemetry.overdue.includes(t)), ...telemetry.inProgress]
                  .filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i)
                  .slice(0, 8)
                  .map((t) => {
                    const isOverdue = Boolean(t.dueDate && t.dueDate < today);
                    return (
                      <div
                        key={t.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          isOverdue
                            ? 'bg-rose-500/10 border-rose-400/35'
                            : 'bg-white/[0.03] border-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate flex items-center gap-1.5">
                            {isOverdue && <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />}
                            <span className="truncate">{t.title}</span>
                          </div>
                          <div className="text-[11px] text-muted mt-0.5 font-mono">
                            {t.status.replace('_', ' ')} · {t.priority}
                            {t.dueDate ? ` · due ${t.dueDate}` : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        )}

        {(tab === 'all' || tab === 'projects') && (
          <section className="os-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-emerald-400" /> Project Telemetry
              </h2>
              <button
                type="button"
                onClick={() => setRoute('projects')}
                className="text-xs text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Open <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {projects.length === 0 ? (
              <EmptyGlassState icon={FolderKanban} title="No projects tracked" description="Create a project to monitor milestones here." />
            ) : (
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {projects.slice(0, 6).map((p) => {
                  const stats = computeProjectStats(p, tasks);
                  const ms = p.milestones ?? [];
                  const msDone = ms.filter((m) => m.done).length;
                  return (
                    <div key={p.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{p.name}</span>
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/10 text-muted">
                          {p.status}
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px] font-mono text-muted">
                        <span>
                          Tasks: {stats.completedTasks}/{stats.totalTasks} ({stats.progressPct}%)
                        </span>
                        {ms.length > 0 && (
                          <span>
                            Milestones: {msDone}/{ms.length}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400"
                          style={{ width: `${stats.progressPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {(tab === 'all' || tab === 'agents') && (
          <section className="os-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Bot className="w-4 h-4 text-violet-400" /> AI Agent Runs
              </h2>
              <button
                type="button"
                onClick={() => setRoute('agents')}
                className="text-xs text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Open <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {agentRuns.length === 0 ? (
              <EmptyGlassState icon={Bot} title="No agent runs yet" description="Run an AI agent to see live execution logs." />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {agentRuns.slice(0, 8).map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{r.goal}</p>
                      <p className="text-[11px] text-muted font-mono capitalize mt-0.5">
                        {r.agentKey} · {r.steps?.length || 0} step(s)
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded shrink-0 ${
                        r.status === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : r.status === 'failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {r.status.replace('_', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {(tab === 'all' || tab === 'automations') && (
          <section className="os-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Workflow className="w-4 h-4 text-cyan-400" /> Workflow Automations
              </h2>
              <button
                type="button"
                onClick={() => setRoute('workflows')}
                className="text-xs text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Open <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {workflows.length === 0 ? (
              <EmptyGlassState icon={Workflow} title="No automations configured" description="Build a workflow to monitor active pipelines here." />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {workflows.slice(0, 8).map((w) => (
                  <div
                    key={w.id}
                    className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{w.name}</p>
                      <p className="text-[11px] text-muted font-mono mt-0.5">
                        {w.recurrence || 'manual'}
                        {w.nextRunDate ? ` · next ${w.nextRunDate}` : ''}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded shrink-0 ${
                        w.enabled
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-white/10 text-muted'
                      }`}
                    >
                      {w.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
