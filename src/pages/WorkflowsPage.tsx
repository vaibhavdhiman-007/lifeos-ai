import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  History,
  Loader2,
  Pause,
  Play,
  Plus,
  Square,
  Trash2,
  Workflow,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createApproval, saveAgentRun } from '../lib/firestore';
import { createWorkflow, deleteWorkflow, updateWorkflow } from '../lib/firestoreExtended';
import { computeNextRunDate } from '../utils/osEnhancements';
import { todayIsoDate } from '../utils/validation';
import type {
  WorkflowItem,
  WorkflowNodeType,
  WorkflowRecurrence,
  WorkflowStepNode,
} from '../types/lifeos';

const NODE_META: Record<
  WorkflowNodeType,
  { label: string; tone: 'violet' | 'blue' | 'cyan' | 'emerald' | 'amber' }
> = {
  trigger: { label: 'Trigger', tone: 'blue' },
  ai_prompt: { label: 'AI Step', tone: 'violet' },
  condition: { label: 'Condition', tone: 'amber' },
  action_task: { label: 'Propose Task', tone: 'emerald' },
  action_memory: { label: 'Propose Memory', tone: 'cyan' },
};

export const WorkflowsPage: React.FC = () => {
  const {
    user,
    workflows,
    setWorkflows,
    tasks,
    events,
    memories,
    agentRuns,
    setApprovals,
    setAgentRuns,
    notify,
  } = useApp();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [recurrence, setRecurrence] = useState<WorkflowRecurrence>('manual');
  const [steps, setSteps] = useState<WorkflowStepNode[]>([
    {
      id: 'n1',
      type: 'trigger',
      label: 'On Manual Run',
      config: 'Scan open tasks and today schedule',
    },
    {
      id: 'n2',
      type: 'ai_prompt',
      label: 'Identify Bottlenecks',
      config: 'Summarize overdue or high-priority blockers',
    },
    {
      id: 'n3',
      type: 'action_task',
      label: 'Suggest Fix Task',
      config: 'Propose one concrete high-impact task',
    },
  ]);
  const [runningId, setRunningId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const workflowRuns = useMemo(
    () => agentRuns.filter((r) => r.goal.startsWith('Workflow:')).slice(0, 12),
    [agentRuns]
  );

  const addNode = (type: WorkflowNodeType) => {
    setSteps((prev) => [
      ...prev,
      { id: `n_${Date.now()}`, type, label: NODE_META[type].label, config: '' },
    ]);
  };

  const moveNode = (idx: number, dir: -1 | 1) => {
    setSteps((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleSaveWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim() || steps.length === 0) return;
    try {
      const nextRunDate = computeNextRunDate(todayIsoDate(), recurrence);
      const id = await createWorkflow(user.uid, {
        name: name.trim(),
        description: description.trim() || 'Custom automated pipeline',
        enabled: true,
        requiresApproval,
        recurrence,
        nextRunDate,
        steps,
      });
      setWorkflows((prev) => [
        {
          id,
          name: name.trim(),
          description: description.trim() || 'Custom automated pipeline',
          enabled: true,
          requiresApproval,
          recurrence,
          nextRunDate,
          steps,
        },
        ...prev,
      ]);
      setName('');
      setDescription('');
      setRecurrence('manual');
      notify('Workflow saved.', 'success');
    } catch {
      notify('Could not save workflow.', 'error');
    }
  };

  const handleToggleEnabled = async (wf: WorkflowItem) => {
    if (!user) return;
    const nextEnabled = !wf.enabled;
    setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? { ...w, enabled: nextEnabled } : w)));
    try {
      await updateWorkflow(user.uid, wf.id, { enabled: nextEnabled });
      notify(nextEnabled ? `Resumed "${wf.name}".` : `Paused "${wf.name}".`, 'info');
    } catch {
      setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? wf : w)));
      notify('Could not update workflow status.', 'error');
    }
  };

  const handleCancelRun = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setRunningId(null);
    notify('Workflow run cancelled.', 'info');
  };

  const handleRunWorkflow = async (wf: WorkflowItem) => {
    if (!user || runningId || !wf.enabled) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunningId(wf.id);
    try {
      const workspaceContext = [
        `Open tasks:\n${tasks
          .filter((t) => t.status !== 'completed')
          .slice(0, 10)
          .map((t) => `- [${t.priority}] ${t.title}`)
          .join('\n')}`,
        `Upcoming events:\n${events
          .slice(0, 8)
          .map((e) => `- ${e.date} ${e.startTime}: ${e.title}`)
          .join('\n')}`,
        `Active memories:\n${memories
          .filter((m) => m.active)
          .slice(0, 8)
          .map((m) => `- ${m.content}`)
          .join('\n')}`,
      ].join('\n\n');

      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/workflow-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: controller.signal,
        body: JSON.stringify({
          name: wf.name,
          requiresApproval: wf.requiresApproval,
          steps: wf.steps,
          workspaceContext,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Workflow run failed.');

      const output = String(json.output || '').slice(0, 8000);
      const lastRunAt = new Date().toISOString();
      const nextRunDate = computeNextRunDate(todayIsoDate(), wf.recurrence || 'manual');
      await updateWorkflow(user.uid, wf.id, { lastRunOutput: output, lastRunAt, nextRunDate });
      setWorkflows((prev) =>
        prev.map((w) => (w.id === wf.id ? { ...w, lastRunOutput: output, lastRunAt, nextRunDate } : w))
      );

      const proposed = Array.isArray(json.proposedActions) ? json.proposedActions.slice(0, 5) : [];
      const traceSteps = (Array.isArray(json.trace) ? json.trace : []).map((msg: unknown) => ({
        timestamp: lastRunAt,
        phase: 'execute' as const,
        agent: 'workflow',
        message: String(msg),
      }));
      const status = proposed.length > 0 ? ('awaiting_approval' as const) : ('completed' as const);

      const runId = await saveAgentRun(user.uid, {
        agentKey: 'supervisor',
        goal: `Workflow: ${wf.name}`,
        status,
        steps: traceSteps,
        output,
        retryCount: 0,
      });
      setAgentRuns((prev) => [
        {
          id: runId,
          agentKey: 'supervisor',
          goal: `Workflow: ${wf.name}`,
          status,
          steps: traceSteps,
          output,
          retryCount: 0,
        },
        ...prev,
      ]);

      if (proposed.length > 0) {
        for (const a of proposed) {
          const actionType = a.actionType === 'save_memory' ? 'save_memory' : 'create_task';
          const apprId = await createApproval(user.uid, {
            runId,
            agentKey: 'supervisor',
            actionType,
            title: String(a.title || 'Workflow Action').slice(0, 180),
            description: String(a.description || '').slice(0, 800),
            payload: {
              title: String(a.title || '').slice(0, 180),
              description: String(a.description || '').slice(0, 800),
              priority: 'medium',
              category: 'Workflow',
            },
          });
          setApprovals((prev) => [
            {
              id: apprId,
              runId,
              agentKey: 'supervisor',
              actionType,
              title: String(a.title || ''),
              description: String(a.description || ''),
              payload: { title: a.title, description: a.description },
              status: 'pending',
            },
            ...prev,
          ]);
        }
        notify(
          `Workflow completed — queued ${proposed.length} action(s) for approval in AI Agents.`,
          'info'
        );
      } else {
        notify('Workflow executed and logged to history.', 'success');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      notify(err instanceof Error ? err.message : 'Workflow failed.', 'error');
    } finally {
      abortRef.current = null;
      setRunningId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    const snap = workflows;
    setWorkflows((prev) => prev.filter((w) => w.id !== id));
    await deleteWorkflow(user.uid, id).catch(() => setWorkflows(snap));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Automation Studio"
        subtitle="Build trigger–condition–action pipelines with pause/resume controls, run cancellation, approval gates, and execution history."
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <form onSubmit={handleSaveWorkflow} className="lg:col-span-6 os-card p-5 space-y-4">
          <h2 className="font-display text-base font-semibold">Visual Pipeline Builder</h2>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workflow name (e.g., Morning Triage)"
            className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            required
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this automation accomplishes..."
            className="os-input w-full px-3.5 py-2 rounded-xl text-xs"
          />

          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(NODE_META) as WorkflowNodeType[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => addNode(type)}
                className="os-btn-secondary px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> {NODE_META[type].label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {steps.map((node, idx) => (
              <div key={node.id} className="relative">
                <div className="p-3.5 rounded-2xl os-subpanel space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-mono text-muted">{idx + 1}.</span>
                      <span className="text-xs font-semibold text-violet-600 dark:text-cyan-300">
                        {NODE_META[node.type].label}
                      </span>
                      <input
                        type="text"
                        value={node.label}
                        onChange={(e) =>
                          setSteps((p) =>
                            p.map((s) => (s.id === node.id ? { ...s, label: e.target.value } : s))
                          )
                        }
                        aria-label="Node label"
                        className="os-input px-2.5 py-1 rounded-lg text-xs min-w-0 flex-1"
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveNode(idx, -1)}
                        aria-label="Move step up"
                        className="p-1 text-muted hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveNode(idx, 1)}
                        aria-label="Move step down"
                        className="p-1 text-muted hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSteps((p) => p.filter((s) => s.id !== node.id))}
                        aria-label="Remove step"
                        className="p-1 text-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={node.config}
                    onChange={(e) =>
                      setSteps((p) =>
                        p.map((s) => (s.id === node.id ? { ...s, config: e.target.value } : s))
                      )
                    }
                    placeholder="Instructions or rule for this step..."
                    aria-label="Node instruction"
                    className="os-input w-full px-3 py-1.5 rounded-lg text-xs"
                  />
                </div>
                {idx < steps.length - 1 && (
                  <div className="flex justify-center py-0.5 text-cyan-400/60" aria-hidden="true">
                    <ArrowDown className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                className="accent-violet-500"
              />
              Require human approval
            </label>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted">Schedule:</span>
              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as WorkflowRecurrence)}
                className="os-input px-2.5 py-1.5 rounded-lg text-xs"
              >
                <option value="manual">Manual only</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={!name.trim() || steps.length === 0}
            className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            Save Workflow
          </button>
        </form>

        <section className="lg:col-span-6 space-y-4">
          {workflows.length === 0 ? (
            <div className="os-card p-6">
              <EmptyGlassState
                icon={Workflow}
                title="No saved workflows"
                description="Assemble steps in the visual builder and save your first automation pipeline."
              />
            </div>
          ) : (
            workflows.map((wf) => {
              const isRunning = runningId === wf.id;
              return (
                <article
                  key={wf.id}
                  className={`os-card p-5 space-y-3 transition-opacity ${
                    wf.enabled ? '' : 'opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <GlassIconBadge
                        icon={Workflow}
                        tone={wf.enabled ? 'violet' : 'amber'}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-display text-base font-semibold truncate">
                            {wf.name}
                          </h3>
                          <span
                            className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/8 ${
                              wf.enabled ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {wf.enabled ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <p className="text-xs text-muted">
                          {wf.description} · {wf.steps.length} steps
                          {wf.recurrence && wf.recurrence !== 'manual' ? ` · ${wf.recurrence}` : ''}
                          {wf.nextRunDate ? ` · Next: ${wf.nextRunDate}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleEnabled(wf)}
                        aria-label={wf.enabled ? `Pause '${wf.name}'` : `Resume '${wf.name}'`}
                        className="os-btn-secondary px-2.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {wf.enabled ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                        {wf.enabled ? 'Pause' : 'Resume'}
                      </button>

                      {isRunning ? (
                        <button
                          type="button"
                          onClick={handleCancelRun}
                          className="px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 bg-rose-500/20 border border-rose-400/40 text-rose-300 cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" /> Cancel
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRunWorkflow(wf)}
                          disabled={!wf.enabled || Boolean(runningId)}
                          className="os-btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isRunning ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          Run
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(wf.id)}
                        aria-label={`Delete '${wf.name}'`}
                        className="p-1.5 text-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {wf.lastRunOutput && (
                    <div className="p-3.5 rounded-xl os-subpanel text-xs text-secondary leading-relaxed">
                      <div className="text-[11px] font-mono text-muted mb-1">
                        Last run output
                        {wf.lastRunAt ? ` · ${new Date(wf.lastRunAt).toLocaleString()}` : ''}
                      </div>
                      {wf.lastRunOutput}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      </div>

      {/* Persistent Execution History */}
      <section className="os-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <GlassIconBadge icon={History} tone="cyan" size="sm" />
            <div>
              <h2 className="font-display text-base font-semibold">Execution History</h2>
              <p className="text-xs text-muted">
                Persistent logs for every workflow run and its execution trace.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-muted tabular-nums">
            {workflowRuns.length} run{workflowRuns.length === 1 ? '' : 's'}
          </span>
        </div>

        {workflowRuns.length === 0 ? (
          <p className="text-xs text-muted py-4">
            No workflow runs logged yet. Execute a workflow above to record its trace here.
          </p>
        ) : (
          <div className="space-y-2.5">
            {workflowRuns.map((run) => (
              <details key={run.id} className="p-4 rounded-2xl os-subpanel text-xs group">
                <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 font-medium list-none">
                  <span className="text-sm font-semibold">{run.goal}</span>
                  <span className="font-mono text-[11px] text-cyan-500 dark:text-cyan-300 capitalize">
                    {run.status.replace('_', ' ')} · {run.steps.length} steps
                  </span>
                </summary>
                <div className="mt-3 pt-3 border-t os-divider space-y-2 text-secondary">
                  <p className="leading-relaxed whitespace-pre-wrap">{run.output}</p>
                  {run.steps.length > 0 && (
                    <ol className="list-decimal pl-5 space-y-1 text-[11px] text-muted">
                      {run.steps.map((s, idx) => (
                        <li key={idx}>
                          <span className="font-mono text-violet-400">{s.phase}</span>: {s.message}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
