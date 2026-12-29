import React, { useEffect, useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { Check, ChevronLeft, ChevronRight, Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createEvent, deleteEvent, updateEvent } from '../lib/firestore';
import { eventSchema, todayIsoDate } from '../utils/validation';
import type { CalendarEvent, EventColor } from '../types/lifeos';

const EVENT_COLORS: Record<EventColor, string> = {
  violet: 'bg-violet-500/22 text-violet-700 dark:text-violet-200 border-violet-400/40',
  blue: 'bg-blue-500/22 text-blue-700 dark:text-blue-200 border-blue-400/40',
  emerald: 'bg-emerald-500/22 text-emerald-700 dark:text-emerald-200 border-emerald-400/40',
  amber: 'bg-amber-500/22 text-amber-700 dark:text-amber-200 border-amber-400/40',
  rose: 'bg-rose-500/22 text-rose-700 dark:text-rose-200 border-rose-400/40',
};

export const CalendarPage: React.FC = () => {
  const { user, events, setEvents, tasks, notify } = useApp();
  const [cursor, setCursor] = useState(new Date());
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [smartBlocks, setSmartBlocks] = useState<Array<{ title: string; startTime: string; endTime: string; reason: string }>>([]);

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [color, setColor] = useState<EventColor>('violet');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');

  const today = todayIsoDate();

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const openNew = (presetDate?: string) => {
    setEditing(null);
    setTitle('');
    setDate(presetDate || today);
    setStartTime('09:00');
    setEndTime('10:00');
    setColor('violet');
    setLocation('');
    setDescription('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (evt: CalendarEvent) => {
    setEditing(evt);
    setTitle(evt.title);
    setDate(evt.date);
    setStartTime(evt.startTime);
    setEndTime(evt.endTime);
    setColor(evt.color);
    setLocation(evt.location || '');
    setDescription(evt.description || '');
    setFormError(null);
    setModalOpen(true);
  };

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor));
    const end = endOfWeek(endOfMonth(cursor));
    const days: Date[] = [];
    let d = start;
    while (d <= end) {
      days.push(d);
      d = addDays(d, 1);
    }
    return days;
  }, [cursor]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursor]);

  const upcoming = useMemo(
    () =>
      events
        .filter((e) => e.date >= today)
        .sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)))
        .slice(0, 8),
    [events, today]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setFormError(null);
    const parsed = eventSchema.safeParse({
      title,
      date,
      startTime,
      endTime,
      color,
      location: location || undefined,
      description: description || undefined,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Check event fields.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateEvent(user.uid, editing.id, parsed.data);
        setEvents((prev) => prev.map((ev) => (ev.id === editing.id ? { ...ev, ...parsed.data } : ev)));
        notify('Event updated.', 'success');
      } else {
        const id = await createEvent(user.uid, parsed.data);
        setEvents((prev) => [...prev, { id, ...parsed.data }]);
        notify('Event added.', 'success');
      }
      setModalOpen(false);
    } catch {
      setFormError('Could not save event.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (evt: CalendarEvent) => {
    if (!user) return;
    setEvents((prev) => prev.filter((e) => e.id !== evt.id));
    setModalOpen(false);
    try {
      await deleteEvent(user.uid, evt.id);
      notify('Event removed.', 'info');
    } catch {
      setEvents((prev) => [...prev, evt]);
      notify('Could not delete event.', 'error');
    }
  };

  const shiftCursor = (dir: -1 | 1) => {
    if (view === 'month') setCursor((c) => (dir === 1 ? addMonths(c, 1) : subMonths(c, 1)));
    else if (view === 'week') setCursor((c) => addDays(c, dir * 7));
    else setCursor((c) => addDays(c, dir));
  };

  const cursorIso = format(cursor, 'yyyy-MM-dd');
  const dayEvents = events
    .filter((e) => e.date === cursorIso)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const handleSmartSchedule = async () => {
    if (!user) return;
    setScheduling(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/smart-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          date: cursorIso,
          tasks: tasks
            .filter((t) => t.status !== 'completed')
            .slice(0, 15)
            .map((t) => ({ title: t.title, priority: t.priority, dueDate: t.dueDate })),
          existingEvents: dayEvents.map((e) => ({
            title: e.title,
            startTime: e.startTime,
            endTime: e.endTime,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate focus blocks.');
      const blocks = Array.isArray(data.blocks) ? data.blocks : [];
      setSmartBlocks(blocks);
      notify(
        blocks.length > 0 ? `Proposed ${blocks.length} smart focus blocks for ${cursorIso}.` : 'No blocks needed.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Smart schedule failed.', 'error');
    } finally {
      setScheduling(false);
    }
  };

  const approveSmartBlock = async (block: { title: string; startTime: string; endTime: string; reason: string }) => {
    if (!user) return;
    try {
      const obj = {
        title: block.title.slice(0, 180),
        description: block.reason.slice(0, 600),
        date: cursorIso,
        startTime: block.startTime,
        endTime: block.endTime,
        color: 'violet' as const,
      };
      const id = await createEvent(user.uid, obj);
      setEvents((prev) => [...prev, { id, ...obj }]);
      setSmartBlocks((prev) => prev.filter((b) => b !== block));
      notify(`Scheduled "${block.title}".`, 'success');
    } catch {
      notify('Could not schedule block.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        subtitle="Plan your schedule and auto-generate non-overlapping smart focus blocks from open tasks."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={scheduling}
              onClick={handleSmartSchedule}
              className="os-btn-secondary px-4 py-2.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {scheduling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-cyan-400" />}
              Smart Blocks
            </button>
            <button
              type="button"
              onClick={() => openNew(cursorIso)}
              className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Event</span>
            </button>
          </div>
        }
      />

      {smartBlocks.length > 0 && (
        <section className="os-card p-5 border-cyan-400/35 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-cyan-300">
              AI Proposed Smart Calendar Blocks ({cursorIso})
            </h2>
            <button
              type="button"
              onClick={() => setSmartBlocks([])}
              className="text-xs text-muted hover:text-[var(--text-primary)] cursor-pointer"
            >
              Dismiss All
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {smartBlocks.map((b, idx) => (
              <div key={idx} className="p-3 rounded-xl os-subpanel flex flex-col justify-between gap-2">
                <div className="space-y-1">
                  <div className="text-xs font-semibold">{b.title}</div>
                  <div className="text-[11px] font-mono text-cyan-400">{b.startTime}–{b.endTime}</div>
                  <p className="text-[11px] text-muted">{b.reason}</p>
                </div>
                <button
                  type="button"
                  onClick={() => approveSmartBlock(b)}
                  className="os-btn-primary px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Check className="w-3 h-3" /> Add to Calendar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCursor(new Date())}
            className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => shiftCursor(-1)}
            aria-label="Previous period"
            className="p-2 rounded-xl os-btn-secondary cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => shiftCursor(1)}
            aria-label="Next period"
            className="p-2 rounded-xl os-btn-secondary cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <h2 className="font-display text-lg font-semibold ml-2">
            {view === 'day' ? format(cursor, 'EEEE, MMM d, yyyy') : format(cursor, 'MMMM yyyy')}
          </h2>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass">
          {(['day', 'week', 'month'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setView(mode)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer transition-all ${
                view === mode
                  ? 'os-nav-active'
                  : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      <div className="grid xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-9 os-card overflow-hidden">
          {view === 'month' && (
            <div className="overflow-x-auto">
              <div className="min-w-[600px]">
                <div className="grid grid-cols-7 border-b os-divider text-xs font-medium text-muted">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d} className="py-3 text-center">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border-hairline)]">
                  {monthDays.map((d) => {
                    const iso = format(d, 'yyyy-MM-dd');
                    const dayList = events.filter((e) => e.date === iso);
                    const inMonth = isSameMonth(d, cursor);
                    const isToday = iso === today;
                    return (
                      <div
                        key={iso}
                        className={`min-h-[96px] p-1.5 flex flex-col gap-1 transition-colors hover:bg-white/4 ${
                          inMonth ? '' : 'opacity-40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openNew(iso)}
                          className={`self-start w-7 h-7 rounded-lg text-xs font-mono tabular-nums flex items-center justify-center cursor-pointer hover:bg-white/10 ${
                            isToday ? 'os-btn-primary font-semibold' : ''
                          }`}
                          aria-label={`Add event on ${iso}`}
                        >
                          {format(d, 'd')}
                        </button>
                        {dayList.slice(0, 3).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => openEdit(ev)}
                            className={`text-left text-[11px] font-medium px-2 py-0.5 rounded-lg border truncate cursor-pointer ${EVENT_COLORS[ev.color]}`}
                          >
                            {ev.title}
                          </button>
                        ))}
                        {dayList.length > 3 && (
                          <span className="text-[10px] text-muted px-1">+{dayList.length - 3} more</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {view === 'week' && (
            <div className="grid grid-cols-1 sm:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
              {weekDays.map((d) => {
                const iso = format(d, 'yyyy-MM-dd');
                const dayList = events
                  .filter((e) => e.date === iso)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime));
                return (
                  <div key={iso} className="p-3 min-h-[300px] flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => openNew(iso)}
                      className="text-left pb-2 border-b os-divider cursor-pointer"
                    >
                      <div className="text-xs text-muted">{format(d, 'EEE')}</div>
                      <div className={`font-display text-lg font-semibold tabular-nums ${iso === today ? 'text-cyan-400' : ''}`}>
                        {format(d, 'd')}
                      </div>
                    </button>
                    {dayList.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => openEdit(ev)}
                        className={`text-left p-2 rounded-xl border text-xs space-y-0.5 cursor-pointer ${EVENT_COLORS[ev.color]}`}
                      >
                        <div className="font-semibold truncate">{ev.title}</div>
                        <div className="font-mono text-[10px] opacity-80 tabular-nums">
                          {ev.startTime}–{ev.endTime}
                        </div>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {view === 'day' && (
            <div className="p-6 space-y-3 min-h-[340px]">
              {dayEvents.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted">
                  No events scheduled for {format(cursor, 'MMMM d, yyyy')}.
                </div>
              ) : (
                dayEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => openEdit(ev)}
                    className={`w-full text-left p-4 rounded-2xl border flex items-center justify-between gap-4 cursor-pointer ${EVENT_COLORS[ev.color]}`}
                  >
                    <div>
                      <div className="font-semibold text-sm">{ev.title}</div>
                      {ev.description && <p className="text-xs opacity-80 mt-1">{ev.description}</p>}
                    </div>
                    <span className="font-mono text-xs tabular-nums shrink-0">
                      {ev.startTime} – {ev.endTime}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </section>

        <aside className="xl:col-span-3 os-card p-5 space-y-4">
          <h2 className="font-display text-base font-semibold">Upcoming Events</h2>
          {upcoming.length === 0 ? (
            <p className="text-xs text-muted py-6">No upcoming events yet.</p>
          ) : (
            <div className="space-y-3">
              {upcoming.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => openEdit(ev)}
                  className="w-full text-left pb-3 border-b os-divider last:border-b-0 cursor-pointer group"
                >
                  <div className="text-xs text-muted font-mono tabular-nums">{ev.date}</div>
                  <div className="text-sm font-medium mt-0.5 group-hover:text-cyan-400 transition-colors">
                    {ev.title}
                  </div>
                  <div className="text-xs text-muted font-mono tabular-nums">
                    {ev.startTime} – {ev.endTime}
                  </div>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>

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
            aria-labelledby="event-modal-title"
            className="os-card-elevated w-full max-w-md p-6 space-y-4 os-page-enter"
          >
            <div className="flex items-center justify-between">
              <h2 id="event-modal-title" className="font-display text-lg font-semibold">
                {editing ? 'Edit Event' : 'New Event'}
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

            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label htmlFor="ev-title" className="block text-xs font-medium text-secondary mb-1">
                  Title
                </label>
                <input
                  id="ev-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                  placeholder="Study — Machine Learning"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-3 sm:col-span-1">
                  <label htmlFor="ev-date" className="block text-xs font-medium text-secondary mb-1">
                    Date
                  </label>
                  <input
                    id="ev-date"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="os-input w-full px-2.5 py-2 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ev-start" className="block text-xs font-medium text-secondary mb-1">
                    Start
                  </label>
                  <input
                    id="ev-start"
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="os-input w-full px-2.5 py-2 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ev-end" className="block text-xs font-medium text-secondary mb-1">
                    End
                  </label>
                  <input
                    id="ev-end"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="os-input w-full px-2.5 py-2 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-secondary mb-1.5">Color</label>
                <div className="flex items-center gap-2 flex-wrap">
                  {(['violet', 'blue', 'emerald', 'amber', 'rose'] as EventColor[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={`Select ${c} color`}
                      className={`px-3 py-1 rounded-xl border text-xs capitalize cursor-pointer ${
                        color === c ? EVENT_COLORS[c] + ' font-semibold' : 'border-[var(--border-hairline)] text-muted'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="ev-loc" className="block text-xs font-medium text-secondary mb-1">
                  Location (optional)
                </label>
                <input
                  id="ev-loc"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>

              <div>
                <label htmlFor="ev-desc" className="block text-xs font-medium text-secondary mb-1">
                  Notes
                </label>
                <textarea
                  id="ev-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                {editing ? (
                  <button
                    type="button"
                    onClick={() => handleDelete(editing)}
                    className="text-xs text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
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
                    {saving ? 'Saving...' : editing ? 'Update' : 'Save Event'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
