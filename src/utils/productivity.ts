import type {
  FinanceBudget,
  FinanceTransaction,
  FocusSession,
  GoalItem,
  HabitItem,
  TaskItem,
} from '../types/lifeos';

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function computeHabitStreak(completedDates: string[], todayIso: string): {
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
} {
  const unique = Array.from(new Set(completedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
  if (unique.length === 0) {
    return { currentStreak: 0, bestStreak: 0, completedToday: false };
  }
  const dateSet = new Set(unique);
  const completedToday = dateSet.has(todayIso);

  let currentStreak = 0;
  let cursor = completedToday ? todayIso : shiftIsoDate(todayIso, -1);
  while (dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftIsoDate(cursor, -1);
  }

  let bestStreak = 1;
  let run = 1;
  for (let i = 1; i < unique.length; i++) {
    if (shiftIsoDate(unique[i - 1], 1) === unique[i]) {
      run += 1;
      if (run > bestStreak) bestStreak = run;
    } else {
      run = 1;
    }
  }

  return { currentStreak, bestStreak, completedToday };
}

export function computeGoalProgress(goal: Pick<GoalItem, 'milestones' | 'status'>): number {
  if (goal.status === 'completed') return 100;
  if (!goal.milestones || goal.milestones.length === 0) return 0;
  const done = goal.milestones.filter((m) => m.done).length;
  return Math.round((done / goal.milestones.length) * 100);
}

export function formatTimerSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeFocusStats(sessions: FocusSession[], todayIso: string): {
  todayMinutes: number;
  totalMinutes: number;
  sessionCount: number;
  last7Days: Array<{ date: string; label: string; minutes: number }>;
} {
  const focusOnly = sessions.filter((s) => s.mode === 'focus');
  const todayMinutes = focusOnly
    .filter((s) => s.date === todayIso)
    .reduce((sum, s) => sum + s.durationMinutes, 0);
  const totalMinutes = focusOnly.reduce((sum, s) => sum + s.durationMinutes, 0);

  const byDate = new Map<string, number>();
  for (const s of focusOnly) {
    byDate.set(s.date, (byDate.get(s.date) ?? 0) + s.durationMinutes);
  }

  const last7Days: Array<{ date: string; label: string; minutes: number }> = [];
  for (let offset = -6; offset <= 0; offset++) {
    const date = shiftIsoDate(todayIso, offset);
    const dt = new Date(`${date}T12:00:00Z`);
    const label = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    last7Days.push({ date, label, minutes: byDate.get(date) ?? 0 });
  }

  return { todayMinutes, totalMinutes, sessionCount: focusOnly.length, last7Days };
}

export interface FinanceSummary {
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
  savingsRate: number;
  byCategory: Array<{ category: string; spent: number; limit: number; pct: number }>;
}

export function formatINR(value: number, fractionDigits?: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: fractionDigits ?? 0,
    maximumFractionDigits: fractionDigits ?? 2,
  }).format(safe);
}

export function computeFinanceSummary(
  transactions: FinanceTransaction[],
  budgets: FinanceBudget[],
  monthPrefix?: string
): FinanceSummary {
  const filtered = monthPrefix
    ? transactions.filter((t) => t.date.startsWith(monthPrefix))
    : transactions;

  const totalIncome = filtered
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalExpenses = filtered
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const netBalance = Number((totalIncome - totalExpenses).toFixed(2));
  const savingsRate =
    totalIncome > 0 ? Math.max(-100, Math.round(((totalIncome - totalExpenses) / totalIncome) * 100)) : 0;

  const spentMap = new Map<string, number>();
  for (const t of filtered) {
    if (t.type === 'expense') {
      spentMap.set(t.category, (spentMap.get(t.category) ?? 0) + t.amount);
    }
  }
  const limitMap = new Map<string, number>();
  for (const b of budgets) {
    limitMap.set(b.category, b.monthlyLimit);
  }

  const allCats = new Set<string>([...spentMap.keys(), ...limitMap.keys()]);
  const byCategory = Array.from(allCats)
    .map((category) => {
      const spent = Number((spentMap.get(category) ?? 0).toFixed(2));
      const limit = Number((limitMap.get(category) ?? 0).toFixed(2));
      const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
      return { category, spent, limit, pct };
    })
    .sort((a, b) => b.spent - a.spent);

  return {
    totalIncome: Number(totalIncome.toFixed(2)),
    totalExpenses: Number(totalExpenses.toFixed(2)),
    netBalance,
    savingsRate,
    byCategory,
  };
}

export interface PredictiveMetrics {
  readinessScore: number;
  projectedCompletions7d: number;
  burnoutRisk: 'low' | 'moderate' | 'high';
  overdueCount: number;
  habitConsistencyPct: number;
  focusHours7d: number;
  highPriorityOpen: number;
}

export function computePredictiveMetrics(
  tasks: TaskItem[],
  habits: HabitItem[],
  focusSessions: FocusSession[],
  todayIso: string
): PredictiveMetrics {
  const overdueCount = tasks.filter(
    (t) => t.status !== 'completed' && Boolean(t.dueDate) && (t.dueDate as string) < todayIso
  ).length;
  const openTasks = tasks.filter((t) => t.status !== 'completed');
  const highPriorityOpen = openTasks.filter((t) => t.priority === 'high').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  const focusStats = computeFocusStats(focusSessions, todayIso);
  const focusMinutes7d = focusStats.last7Days.reduce((s, d) => s + d.minutes, 0);
  const focusHours7d = Number((focusMinutes7d / 60).toFixed(1));

  let habitTicks = 0;
  const habitExpected = habits.length * 7;
  const windowDates = new Set(focusStats.last7Days.map((d) => d.date));
  for (const h of habits) {
    for (const d of new Set(h.completedDates)) {
      if (windowDates.has(d)) habitTicks += 1;
    }
  }
  const habitConsistencyPct = habitExpected > 0 ? Math.min(100, Math.round((habitTicks / habitExpected) * 100)) : 0;

  const completionVelocity =
    tasks.length > 0 ? completedCount / Math.max(1, tasks.length) : 0.5;
  const projectedCompletions7d = Math.min(
    openTasks.length,
    Math.max(0, Math.round(Math.max(completedCount * 0.6, focusHours7d * 0.8 + completionVelocity * 4)))
  );

  const loadScore = openTasks.length + overdueCount * 2 + highPriorityOpen * 1.5;
  let burnoutRisk: 'low' | 'moderate' | 'high' = 'low';
  if (loadScore >= 16 || overdueCount >= 4) burnoutRisk = 'high';
  else if (loadScore >= 9 || overdueCount >= 2) burnoutRisk = 'moderate';

  const readinessRaw =
    50 +
    habitConsistencyPct * 0.25 +
    Math.min(20, focusHours7d * 2) -
    overdueCount * 6 -
    Math.max(0, highPriorityOpen - 3) * 3;
  const readinessScore = Math.max(10, Math.min(100, Math.round(readinessRaw)));

  return {
    readinessScore,
    projectedCompletions7d,
    burnoutRisk,
    overdueCount,
    habitConsistencyPct,
    focusHours7d,
    highPriorityOpen,
  };
}
