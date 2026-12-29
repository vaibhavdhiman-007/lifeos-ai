import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  StickyNote,
  Target,
  Timer,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import type { AppRoute } from '../types/lifeos';
import { todayIsoDate } from '../utils/validation';

type TimelineKind = 'all' | 'task' | 'event' | 'focus' | 'meeting' | 'goal' | 'note';

interface TimelineEntry {
  id: string;
  date: string;
  title: string;
  meta: string;
  kind: Exclude<TimelineKind, 'all'>;
  route: AppRoute;
}

const KIND_STYLE: Record<Exclude<TimelineKind, 'all'>, { icon: React.ComponentType<{ className?: string }>; tone: 'violet' | 'blue' | 'cyan' | 'emerald' | 'amber' | 'rose' }> = {
  task: { icon: CheckCircle2, tone: 'violet' },
  event: { icon: Calendar, tone: 'blue' },
  focus: { icon: Timer, tone: 'cyan' },
  meeting: { icon: Clock, tone: 'rose' },
  goal: { icon: Target, tone: 'emerald' },
  note: { icon: StickyNote, tone: 'amber' },
};

export const TimelinePage: React.FC = () => {
  const { tasks, events, focusSessions, meetings, goals, notes, setRoute } = useApp();
  const [filter, setFilter] = useState<TimelineKind>('all');
  const today = todayIsoDate();

  const entries = useMemo(() => {
    const out: TimelineEntry[] = [];
    tasks.forEach((t) =>
      out.push({
        id: `task_${t.id}`,
        date: t.dueDate || today,
        title: t.title,
        meta: `Task · ${t.status.replace('_', ' ')} · ${t.priority}`,
        kind: 'task',
        route: 'tasks',
      })
    );
    events.forEach((e) =>
      out.push({
        id: `evt_${e.id}`,
        date: e.date,
        title: e.title,
        meta: `Event · ${e.startTime}–${e.endTime}`,
        kind: 'event',
        route: 'calendar',
      })
    );
    focusSessions.forEach((f) =>
      out.push({
        id: `focus_${f.id}`,
        date: f.date,
        title: f.taskTitle,
        meta: `Focus · ${f.durationMinutes} min`,
        kind: 'focus',
        route: 'focus',
      })
    );
    meetings.forEach((m) =>
      out.push({
        id: `meet_${m.id}`,
        date: m.date,
        title: m.title,
        meta: `Meeting · ${m.actionItems.length} action items`,
        kind: 'meeting',
        route: 'meetings',
      })
    );
    goals.forEach((g) =>
      out.push({
        id: `goal_${g.id}`,
        date: g.targetDate || today,
        title: g.title,
        meta: `Goal · ${g.category} · ${g.status}`,
        kind: 'goal',
        route: 'goals',
      })
    );
    notes.slice(0, 15).forEach((n) =>
      out.push({
        id: `note_${n.id}`,
        date: today,
        title: n.title,
        meta: `Note · ${n.tags.slice(0, 3).join(', ') || 'Untagged'}`,
        kind: 'note',
        route: 'notes',
      })
    );
    return out
      .filter((e) => filter === 'all' || e.kind === filter)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [tasks, events, focusSessions, meetings, goals, notes, filter, today]);

  const grouped = useMemo(() => {
    const map = new Map<string, TimelineEntry[]>();
    for (const e of entries) {
      const list = map.get(e.date) || [];
      list.push(e);
      map.set(e.date, list);
    }
    return Array.from(map.entries());
  }, [entries]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Life Timeline"
        subtitle="A chronological stream of your tasks, focus sessions, meetings, goals, events, and notes."
      />

      <div className="flex flex-wrap gap-1.5">
        {(['all', 'task', 'event', 'focus', 'meeting', 'goal', 'note'] as TimelineKind[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer ${
              filter === k ? 'os-nav-active' : 'os-subpanel text-secondary hover:border-white/25'
            }`}
          >
            {k}
          </button>
        ))}
      </div>

      {grouped.length === 0 ? (
        <div className="os-card p-6">
          <EmptyGlassState icon={History} title="Your timeline is empty" description="Complete tasks, log focus sessions, or schedule events to see your history unfold here." />
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(([date, list]) => (
            <section key={date} className="os-card p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-cyan-600 dark:text-cyan-300">
                <span>{date === today ? `Today · ${date}` : date}</span>
                <span className="text-muted">({list.length})</span>
              </div>
              <div className="relative pl-4 border-l border-white/15 space-y-2.5">
                {list.map((item) => {
                  const st = KIND_STYLE[item.kind];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRoute(item.route)}
                      className="w-full p-3 rounded-2xl os-subpanel hover:border-white/25 transition-colors flex items-center gap-3 text-left cursor-pointer"
                    >
                      <GlassIconBadge icon={st.icon} tone={st.tone} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold truncate">{item.title}</div>
                        <div className="text-xs text-muted truncate">{item.meta}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-muted shrink-0" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
