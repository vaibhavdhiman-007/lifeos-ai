import type {
  AppRoute,
  CalendarEvent,
  DashboardWidgetId,
  Flashcard,
  FocusSession,
  GoalItem,
  HabitItem,
  ProjectItem,
  TaskItem,
  TimeLogEntry,
  WorkflowRecurrence,
} from '../types/lifeos';
import { computeGoalProgress, computeHabitStreak, shiftIsoDate } from './productivity';

export const DEFAULT_DASHBOARD_LAYOUT: DashboardWidgetId[] = [
  'stats',
  'briefing',
  'notifications',
  'forecast',
  'charts',
  'tasks_schedule',
];

export interface PredictiveAlert {
  id: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  route: AppRoute;
  actionLabel: string;
}

export function generatePredictiveAlerts(input: {
  tasks: TaskItem[];
  events: CalendarEvent[];
  habits: HabitItem[];
  goals: GoalItem[];
  pendingApprovalsCount: number;
  todayIso: string;
}): PredictiveAlert[] {
  const alerts: PredictiveAlert[] = [];
  const overdue = input.tasks.filter(
    (t) => t.status !== 'completed' && t.dueDate && t.dueDate < input.todayIso
  );
  if (overdue.length > 0) {
    alerts.push({
      id: 'overdue_tasks',
      severity: overdue.length >= 3 ? 'high' : 'medium',
      title: `${overdue.length} overdue task${overdue.length === 1 ? '' : 's'} need attention`,
      detail: `Oldest priority item: "${overdue[0].title}"`,
      route: 'tasks',
      actionLabel: 'Triage Tasks',
    });
  }

  if (input.pendingApprovalsCount > 0) {
    alerts.push({
      id: 'pending_approvals',
      severity: 'medium',
      title: `${input.pendingApprovalsCount} agent action${input.pendingApprovalsCount === 1 ? '' : 's'} waiting`,
      detail: 'Approve or reject proposed tasks, events, or memories.',
      route: 'agents',
      actionLabel: 'Review Queue',
    });
  }

  const atRiskHabits = input.habits.filter((h) => {
    const st = computeHabitStreak(h.completedDates, input.todayIso);
    return !st.completedToday && st.currentStreak >= 2;
  });
  if (atRiskHabits.length > 0) {
    alerts.push({
      id: 'streak_risk',
      severity: 'medium',
      title: `${atRiskHabits.length} streak${atRiskHabits.length === 1 ? '' : 's'} at risk today`,
      detail: `Check in "${atRiskHabits[0].name}" to preserve your momentum.`,
      route: 'goals',
      actionLabel: 'Check In',
    });
  }

  const dueSoonGoals = input.goals.filter((g) => {
    if (g.status !== 'active' || !g.targetDate) return false;
    const pct = computeGoalProgress(g);
    const soon = shiftIsoDate(input.todayIso, 14);
    return g.targetDate <= soon && pct < 75;
  });
  if (dueSoonGoals.length > 0) {
    alerts.push({
      id: 'goal_risk',
      severity: 'high',
      title: `Goal "${dueSoonGoals[0].title}" is pacing behind`,
      detail: `${computeGoalProgress(dueSoonGoals[0])}% complete with target ${dueSoonGoals[0].targetDate}.`,
      route: 'goals',
      actionLabel: 'Forecast Goal',
    });
  }

  const todayEvents = input.events.filter((e) => e.date === input.todayIso);
  if (todayEvents.length >= 4) {
    alerts.push({
      id: 'heavy_schedule',
      severity: 'low',
      title: `Busy calendar today (${todayEvents.length} blocks)`,
      detail: 'Protect at least one uninterrupted focus window.',
      route: 'calendar',
      actionLabel: 'Adjust Blocks',
    });
  }

  return alerts.slice(0, 5);
}

export interface GoalForecast {
  progressPct: number;
  remainingMilestones: number;
  daysUntilTarget: number | null;
  status: 'on_track' | 'at_risk' | 'overdue' | 'completed' | 'unscheduled';
  projectedCompletionDate: string;
}

export function forecastGoal(goal: GoalItem, todayIso: string): GoalForecast {
  const progressPct = computeGoalProgress(goal);
  const remainingMilestones = goal.milestones.filter((m) => !m.done).length;
  if (goal.status === 'completed' || progressPct === 100) {
    return {
      progressPct: 100,
      remainingMilestones: 0,
      daysUntilTarget: 0,
      status: 'completed',
      projectedCompletionDate: todayIso,
    };
  }

  const estimatedDaysLeft = Math.max(3, remainingMilestones * 5 || 14);
  const projectedCompletionDate = shiftIsoDate(todayIso, estimatedDaysLeft);

  if (!goal.targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate)) {
    return {
      progressPct,
      remainingMilestones,
      daysUntilTarget: null,
      status: 'unscheduled',
      projectedCompletionDate,
    };
  }

  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const targetMs = Date.parse(`${goal.targetDate}T00:00:00Z`);
  const daysUntilTarget = Math.round((targetMs - todayMs) / 86_400_000);

  let status: GoalForecast['status'] = 'on_track';
  if (daysUntilTarget < 0) status = 'overdue';
  else if (daysUntilTarget < estimatedDaysLeft || (daysUntilTarget <= 10 && progressPct < 60)) {
    status = 'at_risk';
  }

  return {
    progressPct,
    remainingMilestones,
    daysUntilTarget,
    status,
    projectedCompletionDate,
  };
}

export type MatrixQuadrant = 'do_first' | 'schedule' | 'delegate' | 'eliminate';

export function classifyEisenhower(task: TaskItem, todayIso: string): MatrixQuadrant {
  const soon = shiftIsoDate(todayIso, 2);
  const isUrgent =
    task.urgent !== undefined
      ? task.urgent
      : Boolean(task.dueDate && task.dueDate <= soon);
  const isImportant =
    task.important !== undefined ? task.important : task.priority === 'high';

  if (isUrgent && isImportant) return 'do_first';
  if (!isUrgent && isImportant) return 'schedule';
  if (isUrgent && !isImportant) return 'delegate';
  return 'eliminate';
}

export function computeNextRunDate(baseIso: string, recurrence: WorkflowRecurrence): string | undefined {
  if (recurrence === 'manual') return undefined;
  if (recurrence === 'daily') return shiftIsoDate(baseIso, 1);
  if (recurrence === 'weekly') return shiftIsoDate(baseIso, 7);
  return shiftIsoDate(baseIso, 30);
}

/**
 * SM-2 inspired spaced-repetition scheduler for advanced flashcards.
 */
export function scheduleSm2Card(
  card: Flashcard,
  quality: 'again' | 'hard' | 'good' | 'easy',
  todayIso: string
): Flashcard {
  const prevEase = card.easeFactor ?? 2.5;
  const prevInterval = card.intervalDays ?? 0;
  const reviews = (card.reviews ?? 0) + 1;

  let ease = prevEase;
  let interval = 1;

  if (quality === 'again') {
    ease = Math.max(1.3, Number((prevEase - 0.2).toFixed(2)));
    interval = 1;
  } else if (quality === 'hard') {
    ease = Math.max(1.3, Number((prevEase - 0.1).toFixed(2)));
    interval = Math.max(1, Math.round((prevInterval || 1) * 1.2));
  } else if (quality === 'good') {
    interval = prevInterval === 0 ? 1 : prevInterval === 1 ? 3 : Math.round(prevInterval * prevEase);
  } else {
    ease = Number(Math.min(3.2, prevEase + 0.15).toFixed(2));
    interval = prevInterval === 0 ? 4 : Math.round(Math.max(3, prevInterval) * prevEase * 1.25);
  }

  return {
    ...card,
    easeFactor: ease,
    intervalDays: interval,
    reviews,
    nextReviewDate: shiftIsoDate(todayIso, interval),
  };
}

export function computeProjectStats(project: ProjectItem, tasks: TaskItem[]) {
  const linked = tasks.filter((t) => t.projectId === project.id);
  const done = linked.filter((t) => t.status === 'completed').length;
  const progressPct = linked.length === 0 ? 0 : Math.round((done / linked.length) * 100);
  return {
    totalTasks: linked.length,
    completedTasks: done,
    openTasks: linked.length - done,
    progressPct,
  };
}

export function computeWeeklyReviewMetrics(input: {
  tasks: TaskItem[];
  focusSessions: FocusSession[];
  timeLogs: TimeLogEntry[];
  habits: HabitItem[];
  todayIso: string;
}) {
  const weekStart = shiftIsoDate(input.todayIso, -6);
  const dates = new Set(Array.from({ length: 7 }, (_, i) => shiftIsoDate(weekStart, i)));

  const focusMinutes = input.focusSessions
    .filter((s) => s.mode === 'focus' && dates.has(s.date))
    .reduce((sum, s) => sum + s.durationMinutes, 0);
  const loggedMinutes = input.timeLogs
    .filter((l) => dates.has(l.date))
    .reduce((sum, l) => sum + l.durationMinutes, 0);
  const completedTasks = input.tasks.filter((t) => t.status === 'completed').length;
  const openTasks = input.tasks.filter((t) => t.status !== 'completed').length;
  const habitCheckIns = input.habits.reduce(
    (sum, h) => sum + new Set(h.completedDates).size - new Set(h.completedDates.filter((d) => !dates.has(d))).size,
    0
  );

  return {
    weekStart,
    weekEnd: input.todayIso,
    focusHours: Number((focusMinutes / 60).toFixed(1)),
    trackedHours: Number((loggedMinutes / 60).toFixed(1)),
    completedTasks,
    openTasks,
    habitCheckIns,
  };
}
