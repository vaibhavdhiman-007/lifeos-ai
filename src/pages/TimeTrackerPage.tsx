import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock, Download, Pause, Play, Plus, Square, Trash2 } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassStatCard, PageHeader } from '../components/GlassUI';
import { createTimeLog, deleteTimeLog } from '../lib/firestoreExtended';
import { shiftIsoDate } from '../utils/productivity';
import { todayIsoDate } from '../utils/validation';

function csvEscape(v: string): string {
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatTimer(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export const TimeTrackerPage: React.FC = () => {
  const { user, timeLogs, setTimeLogs, projects, notify } = useApp();

  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('Deep Work');
  const [projectId, setProjectId] = useState('');
  const [billable, setBillable] = useState(false);
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [manualMinutes, setManualMinutes] = useState(30);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const today = todayIsoDate();

  const weeklyChart = useMemo(() => {
    const start = shiftIsoDate(today, -6);
    return Array.from({ length: 7 }, (_, i) => {
      const date = shiftIsoDate(start, i);
      const mins = timeLogs
        .filter((l) => l.date === date)
        .reduce((sum, l) => sum + l.durationMinutes, 0);
      return { day: date.slice(5), hours: Number((mins / 60).toFixed(2)) };
    });
  }, [timeLogs, today]);

  const todayMins = useMemo(
    () => timeLogs.filter((l) => l.date === today).reduce((s, l) => s + l.durationMinutes, 0),
    [timeLogs, today]
  );
  const totalMins = useMemo(
    () => timeLogs.reduce((s, l) => s + l.durationMinutes, 0),
    [timeLogs]
  );
  const billableMins = useMemo(
    () => timeLogs.filter((l) => l.billable).reduce((s, l) => s + l.durationMinutes, 0),
    [timeLogs]
  );

  const saveEntry = async (minutes: number) => {
    if (!user || !label.trim() || minutes <= 0) {
      notify('Enter a session label first.', 'error');
      return;
    }
    try {
      const obj = {
        label: label.trim(),
        category: category.trim() || 'General',
        projectId: projectId || undefined,
        durationMinutes: Math.max(1, Math.round(minutes)),
        date: today,
        billable,
      };
      const id = await createTimeLog(user.uid, obj);
      setTimeLogs((prev) => [{ id, ...obj }, ...prev]);
      notify(`Logged ${obj.durationMinutes} min.`, 'success');
      setLabel('');
      setSeconds(0);
      setRunning(false);
    } catch {
      notify('Could not save time log.', 'error');
    }
  };

  const handleExportCsv = () => {
    const header = ['Date', 'Label', 'Category', 'Project', 'Minutes', 'Billable'].join(',');
    const rows = timeLogs.map((l) => {
      const proj = projects.find((p) => p.id === l.projectId)?.name || '';
      return [
        csvEscape(l.date),
        csvEscape(l.label),
        csvEscape(l.category),
        csvEscape(proj),
        String(l.durationMinutes),
        l.billable ? 'Yes' : 'No',
      ].join(',');
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifeos-timelogs-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Time logs exported as CSV.', 'success');
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setTimeLogs((prev) => prev.filter((l) => l.id !== id));
    try {
      await deleteTimeLog(user.uid, id);
    } catch {
      notify('Could not delete log.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Time Tracker"
        subtitle="Track live deep-work sessions, log manual blocks, link time to projects, and export reports."
        actions={
          <button
            type="button"
            disabled={timeLogs.length === 0}
            onClick={handleExportCsv}
            className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassStatCard label="Today" value={`${(todayMins / 60).toFixed(1)}h`} detail={`${todayMins} min logged`} icon={Clock} tone="cyan" />
        <GlassStatCard label="All Time" value={`${(totalMins / 60).toFixed(1)}h`} detail={`${timeLogs.length} sessions`} icon={Clock} tone="violet" />
        <GlassStatCard label="Billable" value={`${(billableMins / 60).toFixed(1)}h`} icon={Clock} tone="emerald" />
      </div>

      {/* Live Stopwatch & Manual Log */}
      <section className="os-card p-6 space-y-4">
        <div className="grid md:grid-cols-12 gap-3 items-center">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="What are you working on?"
            className="os-input md:col-span-4 px-3.5 py-2.5 rounded-xl text-sm"
          />
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category"
            className="os-input md:col-span-2 px-3 py-2.5 rounded-xl text-sm"
          />
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="os-input md:col-span-2 px-3 py-2.5 rounded-xl text-sm"
          >
            <option value="">No Project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <label className="md:col-span-1 flex items-center gap-1.5 text-xs text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={billable}
              onChange={(e) => setBillable(e.target.checked)}
              className="accent-cyan-400"
            />
            Billable
          </label>
          <div className="md:col-span-3 flex items-center justify-end gap-2">
            <span className="font-mono text-lg font-bold tabular-nums text-cyan-400 mr-1">
              {formatTimer(seconds)}
            </span>
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              aria-label={running ? 'Pause timer' : 'Start timer'}
              className="os-btn-primary p-2.5 rounded-xl cursor-pointer"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={seconds < 10}
              onClick={() => saveEntry(Math.max(1, Math.round(seconds / 60)))}
              aria-label="Stop and save timer"
              className="os-btn-secondary p-2.5 rounded-xl cursor-pointer disabled:opacity-40"
            >
              <Square className="w-4 h-4 text-rose-400" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-3 border-t os-divider text-xs">
          <span className="text-muted">Or log manually:</span>
          <input
            type="number"
            min={1}
            max={1440}
            value={manualMinutes}
            onChange={(e) => setManualMinutes(Number(e.target.value))}
            className="os-input w-20 px-2.5 py-1.5 rounded-lg text-xs font-mono"
          />
          <span className="text-muted">minutes</span>
          <button
            type="button"
            onClick={() => saveEntry(manualMinutes)}
            disabled={!label.trim()}
            className="os-btn-secondary px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" /> Add Log
          </button>
        </div>
      </section>

      {/* Weekly Chart + History */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-5 os-card p-6">
          <h2 className="font-display text-base font-semibold mb-4">Hours Logged (Last 7 Days)</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="day" stroke="var(--chart-axis)" fontSize={12} axisLine={false} tickLine={false} />
                <YAxis stroke="var(--chart-axis)" fontSize={12} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--tooltip-bg)',
                    border: '1px solid var(--tooltip-border)',
                    borderRadius: 12,
                    color: 'var(--tooltip-text)',
                  }}
                />
                <Bar dataKey="hours" name="Hours" fill="#22d3ee" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-7 os-card p-6">
          <h2 className="font-display text-base font-semibold mb-4">Recent Sessions</h2>
          {timeLogs.length === 0 ? (
            <EmptyGlassState
              icon={Clock}
              title="No time logs yet"
              description="Start the stopwatch above or add a manual session to begin tracking."
            />
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] max-h-80 overflow-y-auto">
              {timeLogs.map((l) => (
                <div key={l.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{l.label}</div>
                    <div className="text-xs text-muted font-mono">
                      {l.date} · {l.category}
                      {l.billable ? ' · Billable' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-sm font-semibold text-cyan-400 tabular-nums">
                      {l.durationMinutes}m
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDelete(l.id)}
                      aria-label="Delete time log"
                      className="p-1.5 rounded-lg text-muted hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
