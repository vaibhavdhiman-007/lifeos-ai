import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CheckCircle2,
  Circle,
  FolderKanban,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createTask, updateTask } from '../lib/firestore';
import { createProject, deleteProject, updateProject } from '../lib/firestoreExtended';
import { computeProjectStats } from '../utils/osEnhancements';
import type { HabitColor, ProjectItem } from '../types/lifeos';

const COLOR_BAR: Record<HabitColor, string> = {
  violet: 'bg-violet-400',
  blue: 'bg-blue-400',
  cyan: 'bg-cyan-400',
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  rose: 'bg-rose-400',
};

export const ProjectsPage: React.FC = () => {
  const { user, projects, setProjects, tasks, setTasks, notify } = useApp();

  const [selectedId, setSelectedId] = useState<string | null>(projects[0]?.id || null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [color, setColor] = useState<HabitColor>('violet');
  const [creating, setCreating] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDate, setNewMilestoneDate] = useState('');
  const [advising, setAdvising] = useState(false);

  const selected = useMemo(
    () => projects.find((p) => p.id === selectedId) || projects[0] || null,
    [projects, selectedId]
  );

  const linkedTasks = useMemo(
    () => (selected ? tasks.filter((t) => t.projectId === selected.id) : []),
    [tasks, selected]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim()) return;
    setCreating(true);
    try {
      const obj: Omit<ProjectItem, 'id' | 'createdAt' | 'updatedAt'> = {
        name: name.trim(),
        description: description.trim(),
        status: 'active',
        color,
        targetDate: targetDate || undefined,
      };
      const id = await createProject(user.uid, obj);
      setProjects((prev) => [{ id, ...obj }, ...prev]);
      setSelectedId(id);
      setName('');
      setDescription('');
      setTargetDate('');
      notify('Project workspace created.', 'success');
    } catch {
      notify('Could not create project.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleAddProjectTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selected || !newTaskTitle.trim()) return;
    try {
      const obj = {
        title: newTaskTitle.trim(),
        description: '',
        status: 'todo' as const,
        priority: 'medium' as const,
        category: selected.name.slice(0, 40),
        projectId: selected.id,
        source: 'project_workspace',
      };
      const id = await createTask(user.uid, obj);
      setTasks((prev) => [{ id, ...obj }, ...prev]);
      setNewTaskTitle('');
      notify('Task added to project.', 'success');
    } catch {
      notify('Could not add task.', 'error');
    }
  };

  const handleToggleTask = async (taskId: string, current: string) => {
    if (!user) return;
    const next = current === 'completed' ? 'todo' : 'completed';
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: next } : t)));
    try {
      await updateTask(user.uid, taskId, { status: next });
    } catch {
      notify('Failed to update task.', 'error');
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selected || !newMilestoneTitle.trim()) return;
    const ms = {
      id: `pms_${Date.now()}`,
      title: newMilestoneTitle.trim().slice(0, 160),
      done: false,
      ...(newMilestoneDate ? { dueDate: newMilestoneDate } : {}),
    };
    const nextMilestones = [...(selected.milestones || []), ms].slice(0, 30);
    setProjects((prev) =>
      prev.map((p) => (p.id === selected.id ? { ...p, milestones: nextMilestones } : p))
    );
    setNewMilestoneTitle('');
    setNewMilestoneDate('');
    try {
      await updateProject(user.uid, selected.id, { milestones: nextMilestones });
      notify('Milestone added.', 'success');
    } catch {
      notify('Could not save milestone.', 'error');
    }
  };

  const handleToggleMilestone = async (msId: string) => {
    if (!user || !selected) return;
    const nextMilestones = (selected.milestones || []).map((m) =>
      m.id === msId ? { ...m, done: !m.done } : m
    );
    setProjects((prev) =>
      prev.map((p) => (p.id === selected.id ? { ...p, milestones: nextMilestones } : p))
    );
    try {
      await updateProject(user.uid, selected.id, { milestones: nextMilestones });
    } catch {
      notify('Could not update milestone.', 'error');
    }
  };

  const handleDeleteMilestone = async (msId: string) => {
    if (!user || !selected) return;
    const nextMilestones = (selected.milestones || []).filter((m) => m.id !== msId);
    setProjects((prev) =>
      prev.map((p) => (p.id === selected.id ? { ...p, milestones: nextMilestones } : p))
    );
    try {
      await updateProject(user.uid, selected.id, { milestones: nextMilestones });
    } catch {
      notify('Could not delete milestone.', 'error');
    }
  };

  const handleAskAdvisor = async () => {
    if (!user || !selected) return;
    setAdvising(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/project-advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          name: selected.name,
          description: selected.description,
          status: selected.status,
          tasks: linkedTasks.map((t) => ({ title: t.title, status: t.status, priority: t.priority })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Advisor request failed.');
      const aiSummary = String(data.advice || '').slice(0, 2000);
      await updateProject(user.uid, selected.id, { aiSummary });
      setProjects((prev) => prev.map((p) => (p.id === selected.id ? { ...p, aiSummary } : p)));
      notify('AI project strategy updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Advisor failed.', 'error');
    } finally {
      setAdvising(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (selectedId === id) setSelectedId(null);
    try {
      await deleteProject(user.uid, id);
      notify('Project deleted.', 'info');
    } catch {
      notify('Could not delete project.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Project Workspace"
        subtitle="Organize multi-step initiatives, link tasks, track real progress, and consult the AI Project Advisor."
      />

      {/* New Project Form */}
      <form onSubmit={handleCreate} className="os-card p-5 grid md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-3">
          <label className="block text-xs text-secondary mb-1">Project Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Q1 Product Launch"
            className="os-input w-full px-3.5 py-2 rounded-xl text-sm"
          />
        </div>
        <div className="md:col-span-4">
          <label className="block text-xs text-secondary mb-1">Goal / Scope</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Key deliverables and success criteria"
            className="os-input w-full px-3.5 py-2 rounded-xl text-sm"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs text-secondary mb-1">Target Date</label>
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="os-input w-full px-3 py-2 rounded-xl text-sm"
          />
        </div>
        <div className="md:col-span-1">
          <label className="block text-xs text-secondary mb-1">Accent</label>
          <select
            value={color}
            onChange={(e) => setColor(e.target.value as HabitColor)}
            className="os-input w-full px-2 py-2 rounded-xl text-xs"
          >
            {(['violet', 'blue', 'cyan', 'emerald', 'amber', 'rose'] as HabitColor[]).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="os-btn-primary w-full px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Create
          </button>
        </div>
      </form>

      {projects.length === 0 ? (
        <div className="os-card">
          <EmptyGlassState
            icon={FolderKanban}
            title="No projects yet"
            description="Create your first project workspace above to group tasks and track milestones."
          />
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Sidebar List */}
          <div className="lg:col-span-4 space-y-2.5">
            {projects.map((p) => {
              const st = computeProjectStats(p, tasks);
              const active = selected?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                    active ? 'os-nav-active' : 'os-card-interactive'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOR_BAR[p.color]}`} />
                    <span className="font-display text-sm font-semibold truncate flex-1">{p.name}</span>
                    <span className="text-[11px] font-mono tabular-nums opacity-80">{st.progressPct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-white/85"
                      style={{ width: `${st.progressPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] opacity-80">
                    <span className="capitalize">{p.status}</span>
                    <span className="font-mono tabular-nums">
                      {st.completedTasks}/{st.totalTasks} tasks
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detail Panel */}
          {selected && (
            <section className="lg:col-span-8 os-card p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full ${COLOR_BAR[selected.color]}`} />
                    <h2 className="font-display text-xl font-bold truncate">{selected.name}</h2>
                  </div>
                  {selected.description && <p className="text-sm text-secondary">{selected.description}</p>}
                  {selected.targetDate && (
                    <p className="text-xs font-mono text-muted">Target: {selected.targetDate}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={selected.status}
                    onChange={async (e) => {
                      if (!user) return;
                      const next = e.target.value as ProjectItem['status'];
                      setProjects((prev) =>
                        prev.map((p) => (p.id === selected.id ? { ...p, status: next } : p))
                      );
                      await updateProject(user.uid, selected.id, { status: next });
                    }}
                    className="os-input px-3 py-1.5 rounded-xl text-xs"
                  >
                    <option value="planning">Planning</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                  </select>
                  <button
                    type="button"
                    disabled={advising}
                    onClick={handleAskAdvisor}
                    className="os-btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {advising ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    AI Advisor
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(selected.id)}
                    aria-label="Delete project"
                    className="p-2 rounded-xl text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {selected.aiSummary && (
                <div className="p-4 rounded-2xl os-subpanel space-y-2 border border-cyan-400/25">
                  <div className="text-xs font-semibold text-cyan-400">AI Project Strategy</div>
                  <div className="os-prose text-sm">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.aiSummary}</ReactMarkdown>
                  </div>
                </div>
              )}

              {/* Milestones */}
              <div className="space-y-3 pt-2 border-t os-divider">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold">
                    Milestones ({(selected.milestones || []).filter((m) => m.done).length}/
                    {(selected.milestones || []).length})
                  </h3>
                  {(selected.milestones || []).length > 0 && (
                    <span className="text-xs font-mono text-cyan-400">
                      {Math.round(
                        ((selected.milestones || []).filter((m) => m.done).length /
                          (selected.milestones || []).length) *
                          100
                      )}
                      % complete
                    </span>
                  )}
                </div>
                <form onSubmit={handleAddMilestone} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newMilestoneTitle}
                    onChange={(e) => setNewMilestoneTitle(e.target.value)}
                    placeholder="Add a key milestone..."
                    className="os-input flex-1 min-w-[180px] px-3.5 py-2 rounded-xl text-sm"
                  />
                  <input
                    type="date"
                    value={newMilestoneDate}
                    onChange={(e) => setNewMilestoneDate(e.target.value)}
                    aria-label="Milestone target date"
                    className="os-input px-3 py-2 rounded-xl text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!newMilestoneTitle.trim()}
                    className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Add Milestone
                  </button>
                </form>
                {(selected.milestones || []).length > 0 && (
                  <div className="space-y-1.5">
                    {(selected.milestones || []).map((m) => (
                      <div
                        key={m.id}
                        className="px-3 py-2 rounded-xl os-subpanel flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleMilestone(m.id)}
                          className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                        >
                          {m.done ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Circle className="w-4 h-4 text-muted shrink-0" />
                          )}
                          <span className={m.done ? 'line-through text-muted truncate' : 'truncate'}>
                            {m.title}
                          </span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {m.dueDate && <span className="font-mono text-muted">{m.dueDate}</span>}
                          <button
                            type="button"
                            onClick={() => handleDeleteMilestone(m.id)}
                            aria-label={`Remove milestone ${m.title}`}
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

              <div className="space-y-3 pt-2 border-t os-divider">
                <h3 className="font-display text-sm font-semibold">Linked Tasks</h3>
                <form onSubmit={handleAddProjectTask} className="flex gap-2">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="Add a task directly to this project..."
                    className="os-input flex-1 px-3.5 py-2 rounded-xl text-sm"
                  />
                  <button
                    type="submit"
                    disabled={!newTaskTitle.trim()}
                    className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Add Task
                  </button>
                </form>

                {linkedTasks.length === 0 ? (
                  <p className="text-xs text-muted py-4">No tasks linked yet. Add one above or assign existing tasks from Tasks &amp; Matrix.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {linkedTasks.map((t) => (
                      <div key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => handleToggleTask(t.id, t.status)}
                          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                        >
                          {t.status === 'completed' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Circle className="w-4 h-4 text-muted shrink-0" />
                          )}
                          <span
                            className={`text-sm truncate ${
                              t.status === 'completed' ? 'line-through text-muted' : ''
                            }`}
                          >
                            {t.title}
                          </span>
                        </button>
                        <span className="text-xs font-mono capitalize text-muted shrink-0">{t.priority}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
