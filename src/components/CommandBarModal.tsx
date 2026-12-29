import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Check,
  CheckSquare,
  Command,
  Inbox,
  Loader2,
  Search,
  Sparkles,
  StickyNote,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from './AppContext';
import { createEvent, createTask } from '../lib/firestore';
import { createGoal, createInboxItem, createNote } from '../lib/firestoreExtended';
import { searchWorkspace } from '../utils/search';
import type { AppRoute, TaskPriority } from '../types/lifeos';

interface CommandDraft {
  id: string;
  kind: 'task' | 'event' | 'note' | 'inbox' | 'goal';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

interface CommandResponse {
  reply: string;
  navigateTo?: AppRoute;
  drafts: CommandDraft[];
  toolTrace: Array<{ tool: string; detail: string }>;
}

const QUICK_ROUTES: Array<{ route: AppRoute; label: string; group: string; shortcut?: string }> = [
  { route: 'dashboard', label: 'Command Center', group: 'Command', shortcut: 'G D' },
  { route: 'inbox', label: 'Smart Inbox', group: 'Command', shortcut: 'G I' },
  { route: 'chat', label: 'AI Chat Assistant', group: 'Command' },
  { route: 'voice', label: 'Voice Assistant', group: 'Command' },
  { route: 'multimodal', label: 'Multimodal Vision Workspace', group: 'Intelligence', shortcut: 'G M' },
  { route: 'tasks', label: 'Tasks & Priority Matrix', group: 'Execution', shortcut: 'G T' },
  { route: 'calendar', label: 'Smart Calendar', group: 'Execution', shortcut: 'G C' },
  { route: 'projects', label: 'Project Workspace', group: 'Execution', shortcut: 'G P' },
  { route: 'timetracker', label: 'Time Tracker', group: 'Execution' },
  { route: 'focus', label: 'Focus Mode', group: 'Execution' },
  { route: 'goals', label: 'Goals, Habits & Forecasts', group: 'Execution' },
  { route: 'review', label: 'Weekly AI Review & Templates', group: 'Intelligence', shortcut: 'G R' },
  { route: 'decisions', label: 'AI Decision Journal', group: 'Intelligence' },
  { route: 'documents', label: 'Documents (RAG)', group: 'Knowledge' },
  { route: 'notes', label: 'Smart Notes', group: 'Knowledge' },
  { route: 'memory', label: 'Memory & Timeline', group: 'Knowledge' },
  { route: 'graph', label: 'Knowledge Graph', group: 'Knowledge' },
  { route: 'research', label: 'Research Workspace', group: 'Knowledge' },
  { route: 'meetings', label: 'Meeting Assistant', group: 'Knowledge' },
  { route: 'agents', label: 'AI Agents & Marketplace', group: 'Intelligence' },
  { route: 'debate', label: 'AI Debate Room', group: 'Intelligence' },
  { route: 'mission', label: 'Mission Control (Live)', group: 'Command' },
  { route: 'gamemode', label: 'LifeOS Game Mode (XP & Quests)', group: 'Command' },
  { route: 'workflows', label: 'Workflow Automation', group: 'Intelligence' },
  { route: 'learning', label: 'Learning Suite & Mind Maps', group: 'Intelligence' },
  { route: 'analytics', label: 'Analytics & Forecast', group: 'Intelligence' },
  { route: 'finance', label: 'Personal Finance', group: 'Intelligence' },
  { route: 'timeline', label: 'Life Timeline', group: 'Command' },
  { route: 'settings', label: 'Settings & Theme', group: 'System' },
];

export const CommandBarModal: React.FC = () => {
  const {
    commandBarOpen,
    setCommandBarOpen,
    route,
    setRoute,
    user,
    tasks,
    events,
    documents,
    memories,
    notes,
    goals,
    habits,
    meetings,
    researchSources,
    workflows,
    learningItems,
    inboxItems,
    projects,
    decisions,
    timeLogs,
    templates,
    weeklyReviews,
    setTasks,
    setEvents,
    setNotes,
    setInboxItems,
    setGoals,
    notify,
  } = useApp();

  const [mode, setMode] = useState<'ai' | 'jump'>('ai');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CommandResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandBarOpen) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setError(null);
    }
  }, [commandBarOpen]);

  const jumpMatches = useMemo(() => {
    const q = input.trim().toLowerCase();
    const routes = q
      ? QUICK_ROUTES.filter((r) => r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q))
      : QUICK_ROUTES;
    const items =
      q.length >= 2
        ? searchWorkspace(q, {
            tasks,
            events,
            documents,
            memories,
            notes,
            goals,
            habits,
            meetings,
            researchSources,
            workflows,
            learningItems,
            projects,
            inboxItems,
            decisions,
            timeLogs,
            templates,
            weeklyReviews,
          }).slice(0, 6)
        : [];
    return { routes: routes.slice(0, 10), items };
  }, [input, tasks, events, documents, memories, notes, goals, habits, meetings, researchSources, workflows, learningItems]);

  if (!commandBarOpen) return null;

  const todayIso = new Date().toISOString().slice(0, 10);

  const runAiCommand = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || !user) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const token = await user.getIdToken();
      const openTasks = tasks.filter((t) => t.status !== 'completed');
      const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayIso);
      const res = await fetch('/api/command/route', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          instruction: text,
          currentRoute: route,
          todayDate: todayIso,
          workspaceSnapshot: {
            openTasks: openTasks.length,
            overdueTasks: overdueTasks.length,
            upcomingEvents: events.filter((ev) => ev.date >= todayIso).length,
            unprocessedInbox: inboxItems.filter((i) => i.status === 'unprocessed').length,
            activeProjects: projects.filter((p) => p.status === 'active').length,
            activeGoals: goals.filter((g) => g.status === 'active').length,
            topTasks: openTasks.slice(0, 6).map((t) => t.title),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Command Bar request failed.');
      setResult(data as CommandResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not run AI command.');
    } finally {
      setBusy(false);
    }
  };

  const approveDraft = async (draft: CommandDraft) => {
    if (!user) return;
    setApprovingId(draft.id);
    try {
      const p = draft.payload;
      if (draft.kind === 'task') {
        const taskObj = {
          title: String(p.title || draft.title),
          description: String(p.description || ''),
          status: 'todo' as const,
          priority: (p.priority === 'high' || p.priority === 'low' ? p.priority : 'medium') as TaskPriority,
          category: String(p.category || 'Command Bar'),
          dueDate: typeof p.dueDate === 'string' ? p.dueDate : undefined,
          urgent: Boolean(p.urgent),
          important: Boolean(p.important ?? true),
          source: 'command_bar',
        };
        const id = await createTask(user.uid, taskObj);
        setTasks((prev) => [{ id, ...taskObj }, ...prev]);
        notify(`Task created: ${taskObj.title}`, 'success');
      } else if (draft.kind === 'event') {
        const evObj = {
          title: String(p.title || draft.title),
          description: String(p.description || ''),
          date: String(p.date || todayIso),
          startTime: String(p.startTime || '09:00'),
          endTime: String(p.endTime || '10:00'),
          color: 'violet' as const,
        };
        const id = await createEvent(user.uid, evObj);
        setEvents((prev) => [...prev, { id, ...evObj }]);
        notify(`Event scheduled: ${evObj.title}`, 'success');
      } else if (draft.kind === 'note') {
        const noteObj = {
          title: String(p.title || draft.title),
          content: String(p.content || ''),
          tags: Array.isArray(p.tags) ? p.tags.map(String) : ['command'],
          pinned: false,
        };
        const id = await createNote(user.uid, noteObj);
        setNotes((prev) => [{ id, ...noteObj }, ...prev]);
        notify(`Note saved: ${noteObj.title}`, 'success');
      } else if (draft.kind === 'inbox') {
        const itemObj = {
          content: String(p.content || draft.title),
          source: 'command' as const,
          status: 'unprocessed' as const,
          suggestedPriority: (p.suggestedPriority === 'high' || p.suggestedPriority === 'low'
            ? p.suggestedPriority
            : 'medium') as TaskPriority,
        };
        const id = await createInboxItem(user.uid, itemObj);
        setInboxItems((prev) => [{ id, ...itemObj }, ...prev]);
        notify('Captured to Smart Inbox.', 'success');
      } else if (draft.kind === 'goal') {
        const gObj = {
          title: String(p.title || draft.title),
          description: String(p.description || ''),
          category: String(p.category || 'Personal'),
          targetDate: typeof p.targetDate === 'string' ? p.targetDate : undefined,
          status: 'active' as const,
          milestones: [],
        };
        const id = await createGoal(user.uid, gObj);
        setGoals((prev) => [{ id, ...gObj }, ...prev]);
        notify(`Goal created: ${gObj.title}`, 'success');
      }

      setResult((prev) =>
        prev ? { ...prev, drafts: prev.drafts.filter((d) => d.id !== draft.id) } : prev
      );
    } catch {
      notify('Could not apply action. Please try again.', 'error');
    } finally {
      setApprovingId(null);
    }
  };

  const draftIcon = (kind: CommandDraft['kind']) => {
    if (kind === 'task') return <CheckSquare className="w-4 h-4 text-cyan-400" />;
    if (kind === 'event') return <CalendarPlus className="w-4 h-4 text-violet-400" />;
    if (kind === 'note') return <StickyNote className="w-4 h-4 text-amber-400" />;
    if (kind === 'goal') return <Target className="w-4 h-4 text-emerald-400" />;
    return <Inbox className="w-4 h-4 text-blue-400" />;
  };

  const suggestions = [
    'Schedule a 90-minute deep work block tomorrow at 09:00',
    'Add a high priority task to finalize quarterly review',
    'How many overdue tasks and open inbox items do I have?',
    'Open the AI Decision Journal',
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="LifeOS AI Command Bar"
    >
      <div
        className="fixed inset-0 bg-[#040712]/70 backdrop-blur-md"
        onClick={() => setCommandBarOpen(false)}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl os-card-elevated overflow-hidden os-page-enter">
        {/* Mode Switch Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b os-divider">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('ai')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
                mode === 'ai' ? 'os-nav-active' : 'text-secondary hover:bg-white/10'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Command Bar
            </button>
            <button
              type="button"
              onClick={() => setMode('jump')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
                mode === 'jump' ? 'os-nav-active' : 'text-secondary hover:bg-white/10'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Quick Jump
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[11px] font-mono text-muted">ESC to close</span>
            <button
              type="button"
              onClick={() => setCommandBarOpen(false)}
              aria-label="Close command bar"
              className="p-1.5 rounded-lg text-muted hover:text-[var(--text-primary)] hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Input Shell */}
        <form onSubmit={mode === 'ai' ? runAiCommand : (e) => e.preventDefault()} className="p-4 border-b os-divider">
          <div className="os-chat-input-shell">
            <div className="os-chat-input-inner flex items-center gap-2.5 px-3.5 py-2.5">
              {mode === 'ai' ? (
                <Command className="w-4 h-4 text-cyan-400 shrink-0" />
              ) : (
                <Search className="w-4 h-4 text-muted shrink-0" />
              )}
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  mode === 'ai'
                    ? 'Ask LifeOS to route, create tasks, schedule focus blocks, or summarize status...'
                    : 'Jump to any module or search tasks, notes, docs...'
                }
                className="w-full bg-transparent text-sm focus:outline-none placeholder:text-muted"
              />
              {mode === 'ai' && (
                <button
                  type="submit"
                  disabled={busy || input.trim().length < 2}
                  className="os-btn-primary px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  Run
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Body */}
        <div className="max-h-[60vh] overflow-y-auto p-4 space-y-4">
          {mode === 'ai' ? (
            <>
              {error && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                  {error}
                </div>
              )}

              {result ? (
                <div className="space-y-3">
                  {result.toolTrace.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {result.toolTrace.map((t, idx) => (
                        <span
                          key={idx}
                          className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/8 border border-white/10 text-cyan-300"
                        >
                          {t.tool}: {t.detail}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="p-3.5 rounded-2xl os-subpanel text-sm leading-relaxed text-[var(--text-primary)]">
                    {result.reply}
                  </div>

                  {result.navigateTo && (
                    <button
                      type="button"
                      onClick={() => {
                        setRoute(result.navigateTo!);
                        setCommandBarOpen(false);
                      }}
                      className="os-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      Open {result.navigateTo} <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {result.drafts.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-muted">
                        Pending Your Approval
                      </div>
                      {result.drafts.map((draft) => (
                        <div
                          key={draft.id}
                          className="p-3 rounded-2xl os-subpanel flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {draftIcon(draft.kind)}
                            <div className="min-w-0">
                              <div className="text-sm font-semibold truncate">{draft.title}</div>
                              <div className="text-xs text-muted truncate">{draft.summary}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={approvingId === draft.id}
                              onClick={() => approveDraft(draft)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/30 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {approvingId === draft.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setResult((prev) =>
                                  prev ? { ...prev, drafts: prev.drafts.filter((d) => d.id !== draft.id) } : prev
                                )
                              }
                              aria-label="Discard draft"
                              className="p-1.5 rounded-lg text-muted hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                !busy && (
                  <div className="space-y-2">
                    <div className="text-[11px] uppercase tracking-wider font-semibold text-muted">
                      Natural-Language Commands
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setInput(s)}
                          className="text-left p-3 rounded-xl os-subpanel hover:border-white/25 text-xs text-secondary hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                        >
                          “{s}”
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}

              {busy && (
                <div className="flex items-center gap-2.5 py-6 justify-center text-sm text-secondary">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  Routing instruction with Gemini function calling...
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {jumpMatches.items.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-muted px-2">
                    Workspace Results
                  </div>
                  {jumpMatches.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setRoute(item.route);
                        setCommandBarOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between text-left cursor-pointer"
                    >
                      <span className="text-sm truncate">{item.title}</span>
                      <span className="text-xs text-muted shrink-0">{item.kind}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="space-y-1">
                <div className="text-[11px] uppercase tracking-wider font-semibold text-muted px-2">
                  Modules
                </div>
                {jumpMatches.routes.map((r) => (
                  <button
                    key={r.route}
                    type="button"
                    onClick={() => {
                      setRoute(r.route);
                      setCommandBarOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between text-left cursor-pointer"
                  >
                    <span className="text-sm font-medium">{r.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted">{r.group}</span>
                      {r.shortcut && (
                        <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 border border-white/15 text-secondary">
                          {r.shortcut}
                        </kbd>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
