import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Columns3,
  Edit3,
  Grid2x2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { PageHeader } from '../components/GlassUI';
import { createTask, deleteTask, updateTask } from '../lib/firestore';
import { classifyEisenhower, type MatrixQuadrant } from '../utils/osEnhancements';
import { taskSchema, todayIsoDate } from '../utils/validation';
import type { TaskItem, TaskPriority, TaskStatus } from '../types/lifeos';

const COLUMNS: Array<{ id: TaskStatus; title: string; dot: string }> = [
  { id: 'todo', title: 'To Do', dot: 'bg-blue-400' },
  { id: 'in_progress', title: 'In Progress', dot: 'bg-violet-400' },
  { id: 'completed', title: 'Completed', dot: 'bg-cyan-400' },
];

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  high: 'text-rose-500 dark:text-rose-300',
  medium: 'text-amber-600 dark:text-amber-300',
  low: 'text-emerald-600 dark:text-emerald-300',
};

export const TasksPage: React.FC = () => {
  const { user, tasks, setTasks, projects, notify } = useApp();
  const [viewMode, setViewMode] = useState<'board' | 'matrix'>('board');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [category, setCategory] = useState('General');
  const [dueDate, setDueDate] = useState(todayIsoDate());
  const [focusMinutes, setFocusMinutes] = useState(45);
  const [projectId, setProjectId] = useState('');

  const today = todayIsoDate();

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const openNew = (defaultStatus: TaskStatus = 'todo') => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setStatus(defaultStatus);
    setPriority('medium');
    setCategory('General');
    setDueDate(todayIsoDate());
    setFocusMinutes(45);
    setProjectId('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (task: TaskItem) => {
    setEditing(task);
    setTitle(task.title);
    setDescription(task.description);
    setStatus(task.status);
    setPriority(task.priority);
    setCategory(task.category || 'General');
    setDueDate(task.dueDate || '');
    setFocusMinutes(task.focusMinutes ?? 45);
    setProjectId(task.projectId || '');
    setFormError(null);
    setModalOpen(true);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, priorityFilter, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFormError(null);

    const parsed = taskSchema.safeParse({
      title,
      description,
      status,
      priority,
      category,
      dueDate: dueDate || undefined,
      focusMinutes: Number(focusMinutes) || 0,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Please check task fields.');
      return;
    }

    setSaving(true);
    try {
      const payload = { ...parsed.data, projectId: projectId || undefined };
      if (editing) {
        await updateTask(user.uid, editing.id, payload);
        setTasks((prev) =>
          prev.map((t) => (t.id === editing.id ? { ...t, ...payload } : t))
        );
        notify('Task updated.', 'success');
      } else {
        const id = await createTask(user.uid, { ...payload, source: 'manual' });
        setTasks((prev) => [{ id, ...payload, source: 'manual' }, ...prev]);
        notify('Task created.', 'success');
      }
      setModalOpen(false);
    } catch {
      setFormError('Failed to save task. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (task: TaskItem, target: TaskStatus) => {
    if (!user || task.status === target) return;
    const prevStatus = task.status;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: target } : t)));
    try {
      await updateTask(user.uid, task.id, { status: target });
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: prevStatus } : t)));
      notify('Could not move task.', 'error');
    }
  };

  const handleDelete = async (task: TaskItem) => {
    if (!user) return;
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    try {
      await deleteTask(user.uid, task.id);
      notify('Task deleted.', 'info');
    } catch {
      setTasks((prev) => [task, ...prev]);
      notify('Could not delete task.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        subtitle="Manage your workflow across To Do, In Progress, and Completed."
        actions={
          <button
            type="button"
            onClick={() => openNew('todo')}
            className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Task</span>
          </button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass w-fit flex-wrap">
          {(['all', 'high', 'medium', 'low'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPriorityFilter(p)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer transition-all ${
                priorityFilter === p
                  ? 'os-nav-active'
                  : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              {p === 'all' ? 'All Priorities' : p}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'board' ? 'os-nav-active' : 'text-muted'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" /> Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'matrix' ? 'os-nav-active' : 'text-muted'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" /> Matrix
            </button>
          </div>
          <div className="relative sm:w-64">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tasks..."
              aria-label="Filter tasks"
              className="os-input w-full pl-9 pr-3.5 py-2 rounded-2xl text-sm"
            />
          </div>
        </div>
      </div>

      {viewMode === 'matrix' ? (
        <div className="grid md:grid-cols-2 gap-4">
          {(
            [
              { id: 'do_first', title: 'Do First', subtitle: 'Urgent & Important', tone: 'border-rose-400/35 bg-rose-500/5' },
              { id: 'schedule', title: 'Schedule', subtitle: 'Important, Not Urgent', tone: 'border-cyan-400/35 bg-cyan-500/5' },
              { id: 'delegate', title: 'Delegate / Batch', subtitle: 'Urgent, Lower Impact', tone: 'border-amber-400/35 bg-amber-500/5' },
              { id: 'eliminate', title: 'Backlog / Drop', subtitle: 'Neither Urgent nor Important', tone: 'border-white/10' },
            ] as Array<{ id: MatrixQuadrant; title: string; subtitle: string; tone: string }>
          ).map((q) => {
            const qItems = filtered.filter((t) => t.status !== 'completed' && classifyEisenhower(t, today) === q.id);
            return (
              <section key={q.id} className={`os-card p-5 space-y-3 border ${q.tone}`}>
                <div className="flex items-center justify-between border-b os-divider pb-2.5">
                  <div>
                    <h2 className="font-display text-base font-semibold">{q.title}</h2>
                    <p className="text-xs text-muted">{q.subtitle}</p>
                  </div>
                  <span className="font-mono text-xs text-muted tabular-nums">{qItems.length}</span>
                </div>
                {qItems.length === 0 ? (
                  <p className="text-xs text-muted py-6 text-center">No open tasks in this quadrant.</p>
                ) : (
                  <div className="space-y-2">
                    {qItems.map((task) => (
                      <div key={task.id} className="p-3 rounded-xl os-subpanel flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(task)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-sm font-medium truncate">{task.title}</div>
                          <div className="text-[11px] text-muted font-mono">
                            {task.priority} · {task.dueDate || 'No due date'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(task, 'completed')}
                          aria-label={`Complete '${task.title}'`}
                          className="p-1.5 rounded-lg text-muted hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
      <div className="grid lg:grid-cols-3 gap-5 items-start">
        {COLUMNS.map((col, colIdx) => {
          const items = filtered.filter((t) => t.status === col.id);
          return (
            <section
              key={col.id}
              className="os-card p-4 sm:p-5 min-h-[420px] flex flex-col gap-3"
              aria-label={`${col.title} column`}
            >
              <div className="flex items-center justify-between px-1 pb-3 border-b os-divider">
                <h2 className="font-display text-sm font-semibold flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${col.dot}`} aria-hidden="true" />
                  <span>{col.title}</span>
                  <span className="font-mono text-xs text-muted tabular-nums">({items.length})</span>
                </h2>
                <button
                  type="button"
                  onClick={() => openNew(col.id)}
                  aria-label={`Add task to ${col.title}`}
                  className="p-1.5 rounded-xl text-muted hover:text-cyan-400 hover:bg-white/10 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {items.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-muted py-14">
                  No tasks in {col.title.toLowerCase()}.
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((task) => {
                    const isOverdue = Boolean(task.status !== 'completed' && task.dueDate && task.dueDate < today);
                    return (
                      <article
                        key={task.id}
                        className="rounded-2xl p-4 os-subpanel hover:border-white/25 transition-all space-y-2.5 hover:-translate-y-0.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3
                            className={`text-sm font-semibold leading-snug ${
                              task.status === 'completed' ? 'line-through opacity-65' : ''
                            }`}
                          >
                            {task.title}
                          </h3>
                          {task.status === 'completed' && (
                            <Check className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                          )}
                        </div>
                        {task.description && (
                          <p className="text-xs text-muted line-clamp-2 leading-relaxed">{task.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span className={`font-medium capitalize ${PRIORITY_STYLE[task.priority]}`}>
                            {task.priority}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{task.category}</span>
                          {task.dueDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isOverdue ? 'text-rose-500 dark:text-rose-300 font-semibold' : ''
                                }`}
                              >
                                {isOverdue ? 'Overdue' : task.dueDate}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="pt-2.5 border-t os-divider flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {colIdx > 0 && (
                              <button
                                type="button"
                                onClick={() => handleMove(task, COLUMNS[colIdx - 1].id)}
                                aria-label={`Move '${task.title}' to ${COLUMNS[colIdx - 1].title}`}
                                className="p-1.5 rounded-lg text-muted hover:text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
                              >
                                <ArrowLeft className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {colIdx < COLUMNS.length - 1 && (
                              <button
                                type="button"
                                onClick={() => handleMove(task, COLUMNS[colIdx + 1].id)}
                                aria-label={`Move '${task.title}' to ${COLUMNS[colIdx + 1].title}`}
                                className="p-1.5 rounded-lg text-muted hover:text-cyan-400 hover:bg-white/10 cursor-pointer"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(task)}
                              aria-label={`Edit '${task.title}'`}
                              className="p-1.5 rounded-lg text-muted hover:text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(task)}
                              aria-label={`Delete '${task.title}'`}
                              className="p-1.5 rounded-lg text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04060d]/70 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-modal-title"
            className="os-card-elevated w-full max-w-lg p-6 space-y-4 os-page-enter"
          >
            <div className="flex items-center justify-between">
              <h2 id="task-modal-title" className="font-display text-lg font-semibold">
                {editing ? 'Edit Task' : 'Create Task'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-xl text-muted hover:text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <p className="text-xs text-rose-500 dark:text-rose-200 bg-rose-500/10 border border-rose-400/35 rounded-xl px-3.5 py-2">
                {formError}
              </p>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label htmlFor="task-title" className="block text-xs font-medium text-secondary mb-1">
                  Title
                </label>
                <input
                  id="task-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                  placeholder="Complete ML assignment"
                />
              </div>

              <div>
                <label htmlFor="task-desc" className="block text-xs font-medium text-secondary mb-1">
                  Description
                </label>
                <textarea
                  id="task-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
                  placeholder="Optional details or checklist notes"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="task-status" className="block text-xs font-medium text-secondary mb-1">
                    Status
                  </label>
                  <select
                    id="task-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as TaskStatus)}
                    className="os-input w-full px-3 py-2.5 rounded-xl text-sm"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="task-priority" className="block text-xs font-medium text-secondary mb-1">
                    Priority
                  </label>
                  <select
                    id="task-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="os-input w-full px-3 py-2.5 rounded-xl text-sm"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="task-category" className="block text-xs font-medium text-secondary mb-1">
                    Category
                  </label>
                  <input
                    id="task-category"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="os-input w-full px-3 py-2.5 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="task-due" className="block text-xs font-medium text-secondary mb-1">
                    Due Date
                  </label>
                  <input
                    id="task-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="os-input w-full px-3 py-2.5 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="task-focus" className="block text-xs font-medium text-secondary mb-1">
                    Focus (min)
                  </label>
                  <input
                    id="task-focus"
                    type="number"
                    min={0}
                    max={600}
                    value={focusMinutes}
                    onChange={(e) => setFocusMinutes(Number(e.target.value))}
                    className="os-input w-full px-3 py-2.5 rounded-xl text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              {projects.length > 0 && (
                <div>
                  <label htmlFor="task-project" className="block text-xs font-medium text-secondary mb-1">
                    Project (optional)
                  </label>
                  <select
                    id="task-project"
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="os-input w-full px-3 py-2.5 rounded-xl text-sm"
                  >
                    <option value="">No Project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="os-btn-secondary px-4 py-2 rounded-xl text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="os-btn-primary px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
