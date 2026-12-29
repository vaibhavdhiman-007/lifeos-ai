import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  BrainCircuit,
  Calendar,
  CalendarCheck,
  CheckSquare,
  Clock,
  FileText,
  FolderKanban,
  Globe,
  GraduationCap,
  Inbox,
  LayoutTemplate,
  Mic,
  Repeat,
  Scale,
  Search,
  Sparkles,
  StickyNote,
  Target,
  Workflow,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { searchWorkspace, type SearchKind } from '../utils/search';

const FILTER_KINDS: Array<SearchKind | 'All'> = [
  'All',
  'Task',
  'Project',
  'Inbox',
  'Note',
  'Document',
  'Memory',
  'Goal',
  'Habit',
  'Event',
  'Decision',
  'TimeLog',
  'Template',
  'Review',
  'Meeting',
  'Research',
  'Workflow',
  'Study',
];

const KIND_META: Record<
  SearchKind,
  {
    icon: React.ComponentType<{ className?: string }>;
    tone: 'violet' | 'blue' | 'cyan' | 'emerald' | 'amber' | 'rose';
  }
> = {
  Task: { icon: CheckSquare, tone: 'violet' },
  Event: { icon: Calendar, tone: 'blue' },
  Document: { icon: FileText, tone: 'cyan' },
  Memory: { icon: BrainCircuit, tone: 'violet' },
  Note: { icon: StickyNote, tone: 'amber' },
  Goal: { icon: Target, tone: 'emerald' },
  Habit: { icon: Repeat, tone: 'cyan' },
  Meeting: { icon: Mic, tone: 'rose' },
  Research: { icon: Globe, tone: 'blue' },
  Workflow: { icon: Workflow, tone: 'violet' },
  Study: { icon: GraduationCap, tone: 'emerald' },
  Project: { icon: FolderKanban, tone: 'blue' },
  Inbox: { icon: Inbox, tone: 'cyan' },
  Decision: { icon: Scale, tone: 'amber' },
  TimeLog: { icon: Clock, tone: 'emerald' },
  Template: { icon: LayoutTemplate, tone: 'violet' },
  Review: { icon: CalendarCheck, tone: 'rose' },
};

export const UniversalSearchPage: React.FC = () => {
  const {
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
    setRoute,
  } = useApp();

  const [query, setQuery] = useState('');
  const [filterKind, setFilterKind] = useState<SearchKind | 'All'>('All');

  const hits = useMemo(
    () =>
      searchWorkspace(
        query,
        {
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
        },
        filterKind
      ),
    [
      query,
      filterKind,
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
    ]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Universal Search"
        subtitle="Search across every task, project, inbox item, note, document, memory, goal, decision, time log, review, template, and study asset."
      />

      <section className="os-card p-5 space-y-4">
        <div className="os-chat-input-shell">
          <div className="os-chat-input-inner flex items-center gap-3 px-4 py-3">
            <Search className="w-5 h-5 text-cyan-400 shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search everything you own in LifeOS AI..."
              aria-label="Universal search query"
              className="flex-1 bg-transparent text-sm sm:text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              autoFocus
            />
            <span className="text-xs font-mono text-muted tabular-nums shrink-0">
              {hits.length} result{hits.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setFilterKind(kind)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                filterKind === kind ? 'os-nav-active' : 'os-subpanel text-secondary hover:border-white/25'
              }`}
            >
              {kind}
            </button>
          ))}
        </div>
      </section>

      <section className="os-card p-5">
        {hits.length === 0 ? (
          <EmptyGlassState
            icon={Sparkles}
            title={query.trim() ? 'No matching items found' : 'Your workspace index is ready'}
            description={
              query.trim()
                ? 'Try a broader keyword or switch the filter back to All.'
                : 'Add tasks, projects, notes, documents, goals, or research sources to search across everything in one place.'
            }
            action={
              <button
                type="button"
                onClick={() => setRoute('agents')}
                className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5" /> Ask AI Agents Instead
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {hits.map((hit) => {
              const meta = KIND_META[hit.kind];
              return (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => setRoute(hit.route)}
                  className="w-full py-3.5 px-3 hover:bg-white/8 rounded-2xl transition-colors flex items-center gap-3.5 text-left cursor-pointer"
                >
                  <GlassIconBadge icon={meta.icon} tone={meta.tone} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{hit.title}</div>
                    <div className="text-xs text-muted truncate mt-0.5">{hit.snippet}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs text-violet-600 dark:text-cyan-300 font-medium">
                    <span>{hit.kind}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
