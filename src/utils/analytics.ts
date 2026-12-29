import type { TaskItem, CalendarEvent } from '../types/lifeos';

export interface ProductivityMetrics {
  pendingCount: number;
  inProgressCount: number;
  completedCount: number;
  totalCount: number;
  completionRate: number;
  focusHours: number;
  upcomingEventsCount: number;
}

export function computeProductivityMetrics(
  tasks: TaskItem[],
  events: CalendarEvent[],
  todayIso: string
): ProductivityMetrics {
  const pendingCount = tasks.filter((t) => t.status === 'todo').length;
  const inProgressCount = tasks.filter((t) => t.status === 'in_progress').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const totalCount = tasks.length;
  const completionRate = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);
  const totalFocusMinutes = tasks
    .filter((t) => t.status === 'completed' || t.status === 'in_progress')
    .reduce((sum, t) => sum + (t.focusMinutes ?? 45), 0);
  const upcomingEventsCount = events.filter((e) => e.date >= todayIso).length;

  return {
    pendingCount,
    inProgressCount,
    completedCount,
    totalCount,
    completionRate,
    focusHours: Number((totalFocusMinutes / 60).toFixed(1)),
    upcomingEventsCount,
  };
}

export interface DayBucket {
  day: string;
  completed: number;
  active: number;
  hours: number;
}

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function computeWeeklyBuckets(tasks: TaskItem[]): DayBucket[] {
  const buckets = WEEK_DAYS.map((day) => ({ day, completed: 0, active: 0, hours: 0 }));

  tasks.forEach((task) => {
    if (!task.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)) {
      return;
    }
    const parsed = new Date(`${task.dueDate}T12:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return;
    // Map JS Sunday=0..Saturday=6 to Mon=0..Sun=6
    const dayIndex = (parsed.getUTCDay() + 6) % 7;
    if (task.status === 'completed') {
      buckets[dayIndex].completed += 1;
      buckets[dayIndex].hours += Number(((task.focusMinutes ?? 45) / 60).toFixed(1));
    } else {
      buckets[dayIndex].active += 1;
      buckets[dayIndex].hours += Number(((task.focusMinutes ?? 30) / 120).toFixed(1));
    }
  });

  return buckets.map((b) => ({
    ...b,
    hours: Number(b.hours.toFixed(1)),
  }));
}

export function computePriorityBreakdown(tasks: TaskItem[]): Array<{ name: string; value: number }> {
  return [
    { name: 'High', value: tasks.filter((t) => t.priority === 'high').length },
    { name: 'Medium', value: tasks.filter((t) => t.priority === 'medium').length },
    { name: 'Low', value: tasks.filter((t) => t.priority === 'low').length },
  ];
}

export function formatCsvCell(value: unknown): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula prefixes
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}
