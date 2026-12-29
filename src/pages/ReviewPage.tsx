import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CalendarCheck,
  CheckSquare,
  FolderKanban,
  LayoutTemplate,
  Loader2,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassStatCard, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createTask } from '../lib/firestore';
import {
  createNote,
  createProject,
  createTemplate,
  createWeeklyReview,
  deleteTemplate,
} from '../lib/firestoreExtended';
import { computeWeeklyReviewMetrics } from '../utils/osEnhancements';
import { todayIsoDate } from '../utils/validation';
import type { TemplateItem } from '../types/lifeos';

export const ReviewPage: React.FC = () => {
  const {
    user,
    tasks,
    focusSessions,
    timeLogs,
    habits,
    notes,
    meetings,
    decisions,
    weeklyReviews,
    setWeeklyReviews,
    templates,
    setTemplates,
    setTasks,
    setNotes,
    setProjects,
    notify,
  } = useApp();

  const [tab, setTab] = useState<'review' | 'templates'>('review');
  const [generating, setGenerating] = useState(false);

  const [tplName, setTplName] = useState('');
  const [tplKind, setTplKind] = useState<TemplateItem['kind']>('task');
  const [tplCategory, setTplCategory] = useState('Workflow');
  const [tplContent, setTplContent] = useState('');

  const today = todayIsoDate();
  const metrics = useMemo(
    () =>
      computeWeeklyReviewMetrics({
        tasks,
        focusSessions,
        timeLogs,
        habits,
        todayIso: today,
      }),
    [tasks, focusSessions, timeLogs, habits, today]
  );

  const overdueCount = useMemo(
    () => tasks.filter((t) => t.status !== 'completed' && t.dueDate && t.dueDate < today).length,
    [tasks, today]
  );

  const handleGenerateReview = async () => {
    if (!user) return;
    setGenerating(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/weekly-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          weekStart: metrics.weekStart,
          weekEnd: metrics.weekEnd,
          completedTasks: metrics.completedTasks,
          openTasks: metrics.openTasks,
          overdueTasks: overdueCount,
          focusHours: metrics.focusHours,
          trackedHours: metrics.trackedHours,
          habitLogs: metrics.habitCheckIns,
          notesCount: notes.length,
          meetingsCount: meetings.length,
          decisionsCount: decisions.length,
          highlights: tasks.slice(0, 8).map((t) => `[${t.status}] ${t.title}`),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Weekly review generation failed.');
      const content = String(data.review || '').trim();
      const summary = `${metrics.completedTasks} done · ${metrics.focusHours}h focus · ${metrics.trackedHours}h tracked · ${metrics.habitCheckIns} habit logs`;
      const id = await createWeeklyReview(user.uid, {
        weekStart: metrics.weekStart,
        weekEnd: metrics.weekEnd,
        content,
        metricsSummary: summary,
      });
      setWeeklyReviews((prev) => [
        { id, weekStart: metrics.weekStart, weekEnd: metrics.weekEnd, content, metricsSummary: summary },
        ...prev,
      ]);
      notify('Weekly AI Review saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Review failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !tplName.trim() || !tplContent.trim()) return;
    try {
      const obj = {
        name: tplName.trim(),
        kind: tplKind,
        category: tplCategory.trim() || 'General',
        content: tplContent.trim(),
      };
      const id = await createTemplate(user.uid, obj);
      setTemplates((prev) => [{ id, ...obj }, ...prev]);
      setTplName('');
      setTplContent('');
      notify('Template saved.', 'success');
    } catch {
      notify('Could not save template.', 'error');
    }
  };

  const handleUseTemplate = async (tpl: TemplateItem) => {
    if (!user) return;
    try {
      if (tpl.kind === 'task') {
        const obj = {
          title: tpl.name,
          description: tpl.content,
          status: 'todo' as const,
          priority: 'medium' as const,
          category: tpl.category,
          source: 'template',
        };
        const id = await createTask(user.uid, obj);
        setTasks((prev) => [{ id, ...obj }, ...prev]);
        notify(`Task created from "${tpl.name}".`, 'success');
      } else if (tpl.kind === 'note') {
        const obj = {
          title: tpl.name,
          content: tpl.content,
          tags: [tpl.category.toLowerCase()],
          pinned: false,
        };
        const id = await createNote(user.uid, obj);
        setNotes((prev) => [{ id, ...obj }, ...prev]);
        notify(`Note created from "${tpl.name}".`, 'success');
      } else {
        const obj = {
          name: tpl.name,
          description: tpl.content,
          status: 'planning' as const,
          color: 'violet' as const,
        };
        const id = await createProject(user.uid, obj);
        setProjects((prev) => [{ id, ...obj }, ...prev]);
        notify(`Project created from "${tpl.name}".`, 'success');
      }
    } catch {
      notify('Could not apply template.', 'error');
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!user) return;
    setTemplates((prev) => prev.filter((t) => t.id !== id));
    try {
      await deleteTemplate(user.uid, id);
    } catch {
      notify('Could not delete template.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Review & Templates"
        subtitle="Synthesize 7 days of real workspace execution into executive insights, and reuse personal templates."
        actions={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('review')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                tab === 'review' ? 'os-nav-active' : 'os-btn-secondary'
              }`}
            >
              <CalendarCheck className="w-3.5 h-3.5" /> Weekly AI Review
            </button>
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                tab === 'templates' ? 'os-nav-active' : 'os-btn-secondary'
              }`}
            >
              <LayoutTemplate className="w-3.5 h-3.5" /> Personal Templates
            </button>
          </div>
        }
      />

      {tab === 'review' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <GlassStatCard label="Tasks Completed" value={metrics.completedTasks} icon={CheckSquare} tone="cyan" />
            <GlassStatCard label="Focus Hours (7d)" value={`${metrics.focusHours}h`} icon={Sparkles} tone="violet" />
            <GlassStatCard label="Tracked Time (7d)" value={`${metrics.trackedHours}h`} icon={CalendarCheck} tone="blue" />
            <GlassStatCard label="Habit Check-ins" value={metrics.habitCheckIns} icon={LayoutTemplate} tone="emerald" />
          </div>

          <div className="os-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold">Generate Weekly AI Review</h2>
              <p className="text-xs text-muted mt-0.5">
                Window: {metrics.weekStart} to {metrics.weekEnd} · {metrics.openTasks} open ({overdueCount} overdue)
              </p>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateReview}
              className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {generating ? 'Synthesizing...' : 'Run Weekly Review'}
            </button>
          </div>

          {weeklyReviews.length === 0 ? (
            <div className="os-card">
              <EmptyGlassState
                icon={CalendarCheck}
                title="No saved weekly reviews yet"
                description="Run your first AI review above to reflect on wins, bottlenecks, and next week's priorities."
              />
            </div>
          ) : (
            <div className="space-y-4">
              {weeklyReviews.map((rev) => (
                <article key={rev.id} className="os-card p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b os-divider">
                    <span className="font-display text-base font-semibold font-mono">
                      {rev.weekStart} → {rev.weekEnd}
                    </span>
                    <span className="text-xs text-muted font-mono">{rev.metricsSummary}</span>
                  </div>
                  <div className="os-prose text-sm">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{rev.content}</ReactMarkdown>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={handleCreateTemplate} className="os-card p-6 space-y-3">
            <h2 className="font-display text-base font-semibold">Create Reusable Template</h2>
            <div className="grid md:grid-cols-3 gap-3">
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template name"
                className="os-input px-3.5 py-2 rounded-xl text-sm"
              />
              <select
                value={tplKind}
                onChange={(e) => setTplKind(e.target.value as TemplateItem['kind'])}
                className="os-input px-3 py-2 rounded-xl text-sm"
              >
                <option value="task">Task Template</option>
                <option value="note">Note Template</option>
                <option value="project">Project Template</option>
              </select>
              <input
                type="text"
                value={tplCategory}
                onChange={(e) => setTplCategory(e.target.value)}
                placeholder="Category"
                className="os-input px-3.5 py-2 rounded-xl text-sm"
              />
            </div>
            <textarea
              rows={3}
              value={tplContent}
              onChange={(e) => setTplContent(e.target.value)}
              placeholder="Checklist, outline, or starter instructions..."
              className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!tplName.trim() || !tplContent.trim()}
                className="os-btn-primary px-5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" /> Save Template
              </button>
            </div>
          </form>

          {templates.length === 0 ? (
            <div className="os-card">
              <EmptyGlassState
                icon={LayoutTemplate}
                title="No personal templates yet"
                description="Save recurring checklists, meeting outlines, or sprint plans for instant one-click reuse."
              />
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates.map((tpl) => (
                <div key={tpl.id} className="os-card p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {tpl.kind === 'task' ? (
                          <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                        ) : tpl.kind === 'note' ? (
                          <StickyNote className="w-4 h-4 text-amber-400 shrink-0" />
                        ) : (
                          <FolderKanban className="w-4 h-4 text-violet-400 shrink-0" />
                        )}
                        <h3 className="font-display text-sm font-semibold truncate">{tpl.name}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        aria-label="Delete template"
                        className="p-1 text-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-muted uppercase">
                      {tpl.kind} · {tpl.category}
                    </div>
                    <p className="text-xs text-secondary line-clamp-4 whitespace-pre-wrap">{tpl.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUseTemplate(tpl)}
                    className="os-btn-primary w-full py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Use Template
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
