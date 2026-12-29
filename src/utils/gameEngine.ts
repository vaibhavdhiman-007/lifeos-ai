import type {
  DebateRecord,
  FocusSession,
  GameChallenge,
  GoalItem,
  HabitItem,
  LearningItem,
  ProjectItem,
  TaskItem,
  TimeLogEntry,
  WeeklyReviewItem,
} from '../types/lifeos';
import { computeHabitStreak } from './productivity';

export interface GameQuest {
  id: string;
  title: string;
  description: string;
  current: number;
  target: number;
  xpReward: number;
  completed: boolean;
  period: 'daily' | 'weekly';
}

export interface GameAchievement {
  id: string;
  title: string;
  description: string;
  icon: 'trophy' | 'flame' | 'zap' | 'target' | 'book' | 'scale' | 'shield' | 'rocket' | 'crown' | 'clock';
  unlocked: boolean;
  progressPct: number;
  requirementLabel: string;
}

export interface XpBreakdownItem {
  label: string;
  count: number;
  xp: number;
}

export interface GameRadarMetric {
  skill: string;
  score: number;
}

export interface GameProfileSummary {
  totalXp: number;
  level: number;
  rank: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  levelProgressPct: number;
  bestHabitStreak: number;
  xpBreakdown: XpBreakdownItem[];
  quests: GameQuest[];
  achievements: GameAchievement[];
  radar: GameRadarMetric[];
}

export const CHALLENGE_XP: Record<GameChallenge['difficulty'], number> = {
  easy: 30,
  medium: 60,
  hard: 120,
  boss: 250,
};

const RANKS: Array<{ minLevel: number; name: string }> = [
  { minLevel: 1, name: 'Initiate' },
  { minLevel: 3, name: 'Pathfinder' },
  { minLevel: 6, name: 'Operator' },
  { minLevel: 10, name: 'Architect' },
  { minLevel: 15, name: 'Strategist' },
  { minLevel: 22, name: 'Commander' },
  { minLevel: 30, name: 'Grandmaster' },
];

export function computeLevelFromXp(totalXp: number): {
  level: number;
  rank: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  levelProgressPct: number;
} {
  const safeXp = Math.max(0, Math.floor(totalXp));
  // Smooth quadratic level thresholds: level L requires 100 * (L - 1)^2 total XP
  let level = 1;
  while (100 * level * level <= safeXp) {
    level += 1;
  }
  const currentFloor = 100 * (level - 1) * (level - 1);
  const nextFloor = 100 * level * level;
  const xpIntoLevel = safeXp - currentFloor;
  const xpForNextLevel = nextFloor - currentFloor;
  const levelProgressPct =
    xpForNextLevel > 0 ? Math.min(100, Math.round((xpIntoLevel / xpForNextLevel) * 100)) : 0;

  let rank = RANKS[0].name;
  for (const r of RANKS) {
    if (level >= r.minLevel) rank = r.name;
  }
  return { level, rank, xpIntoLevel, xpForNextLevel, levelProgressPct };
}

function getIsoDaysAgo(todayIso: string, daysAgo: number): string {
  const dt = new Date(`${todayIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - daysAgo);
  return dt.toISOString().slice(0, 10);
}

export interface GameEngineInput {
  todayIso: string;
  tasks: TaskItem[];
  goals: GoalItem[];
  habits: HabitItem[];
  focusSessions: FocusSession[];
  learningItems: LearningItem[];
  weeklyReviews: WeeklyReviewItem[];
  timeLogs: TimeLogEntry[];
  projects: ProjectItem[];
  debates: DebateRecord[];
  challenges: GameChallenge[];
}

export function computeGameProfile(input: GameEngineInput): GameProfileSummary {
  const {
    todayIso,
    tasks,
    goals,
    habits,
    focusSessions,
    learningItems,
    weeklyReviews,
    timeLogs,
    projects,
    debates,
    challenges,
  } = input;

  const weekStartIso = getIsoDaysAgo(todayIso, 6);

  const completedTasks = tasks.filter((t) => t.status === 'completed');
  const completedHighPriority = completedTasks.filter((t) => t.priority === 'high');
  const taskXp = completedTasks.length * 25 + completedHighPriority.length * 15;

  const focusOnlySessions = focusSessions.filter((s) => s.mode === 'focus');
  const totalFocusMinutes = focusOnlySessions.reduce((sum, s) => sum + s.durationMinutes, 0);
  const focusXp = Math.round(totalFocusMinutes * 2);

  const totalHabitCheckIns = habits.reduce((sum, h) => sum + h.completedDates.length, 0);
  const habitXp = totalHabitCheckIns * 15;

  const completedGoals = goals.filter((g) => g.status === 'completed');
  const goalXp = completedGoals.length * 150;

  const learningXp = learningItems.length * 30;
  const reviewXp = weeklyReviews.length * 100;

  const totalTimeLogMinutes = timeLogs.reduce((sum, l) => sum + l.durationMinutes, 0);
  const timeLogXp = Math.floor(totalTimeLogMinutes / 5);

  const debateXp = debates.length * 40;

  const completedChallenges = challenges.filter((c) => c.completed);
  const challengeXp = completedChallenges.reduce((sum, c) => sum + Math.max(0, c.xpReward), 0);

  const xpBreakdown: XpBreakdownItem[] = [
    { label: 'Completed Tasks', count: completedTasks.length, xp: taskXp },
    { label: 'Focus Minutes', count: totalFocusMinutes, xp: focusXp },
    { label: 'Habit Check-ins', count: totalHabitCheckIns, xp: habitXp },
    { label: 'Completed Goals', count: completedGoals.length, xp: goalXp },
    { label: 'Learning Artifacts', count: learningItems.length, xp: learningXp },
    { label: 'Weekly Reviews', count: weeklyReviews.length, xp: reviewXp },
    { label: 'Tracked Time (min)', count: totalTimeLogMinutes, xp: timeLogXp },
    { label: 'AI Debates', count: debates.length, xp: debateXp },
    { label: 'Side Quests', count: completedChallenges.length, xp: challengeXp },
  ];

  const totalXp = xpBreakdown.reduce((sum, item) => sum + item.xp, 0);
  const { level, rank, xpIntoLevel, xpForNextLevel, levelProgressPct } = computeLevelFromXp(totalXp);

  const bestHabitStreak = habits.reduce(
    (max, h) => Math.max(max, computeHabitStreak(h.completedDates, todayIso).bestStreak),
    0
  );

  // Dynamic quests based on real records today / past 7 days
  const focusMinutesToday = focusOnlySessions
    .filter((s) => s.date === todayIso)
    .reduce((sum, s) => sum + s.durationMinutes, 0);
  const habitsDoneToday = habits.filter((h) => h.completedDates.includes(todayIso)).length;
  const focusMinutesWeek = focusOnlySessions
    .filter((s) => s.date >= weekStartIso && s.date <= todayIso)
    .reduce((sum, s) => sum + s.durationMinutes, 0);
  const timeLogsWeek = timeLogs
    .filter((l) => l.date >= weekStartIso && l.date <= todayIso)
    .reduce((sum, l) => sum + l.durationMinutes, 0);

  const quests: GameQuest[] = [
    {
      id: 'q_daily_focus',
      title: 'Deep Work Sprint',
      description: 'Complete at least 25 minutes in Focus Mode today.',
      current: Math.min(25, focusMinutesToday),
      target: 25,
      xpReward: 50,
      completed: focusMinutesToday >= 25,
      period: 'daily',
    },
    {
      id: 'q_daily_habit',
      title: 'Streak Keeper',
      description: 'Check off at least 1 habit today.',
      current: Math.min(1, habitsDoneToday),
      target: 1,
      xpReward: 30,
      completed: habitsDoneToday >= 1,
      period: 'daily',
    },
    {
      id: 'q_daily_high_prio',
      title: 'Critical Strike',
      description: 'Finish at least 1 high-priority task.',
      current: Math.min(1, completedHighPriority.length),
      target: 1,
      xpReward: 60,
      completed: completedHighPriority.length >= 1,
      period: 'daily',
    },
    {
      id: 'q_weekly_focus',
      title: 'Focus Marathon',
      description: 'Accumulate 120 minutes of focused work in the last 7 days.',
      current: Math.min(120, focusMinutesWeek),
      target: 120,
      xpReward: 120,
      completed: focusMinutesWeek >= 120,
      period: 'weekly',
    },
    {
      id: 'q_weekly_track',
      title: 'Time Steward',
      description: 'Log 180 minutes in Time Tracker in the last 7 days.',
      current: Math.min(180, timeLogsWeek),
      target: 180,
      xpReward: 90,
      completed: timeLogsWeek >= 180,
      period: 'weekly',
    },
    {
      id: 'q_weekly_debate',
      title: 'Master Debater',
      description: 'Run and save at least 1 AI Debate synthesis.',
      current: Math.min(1, debates.length),
      target: 1,
      xpReward: 75,
      completed: debates.length >= 1,
      period: 'weekly',
    },
  ];

  const pct = (val: number, goal: number) => Math.min(100, Math.round((val / Math.max(1, goal)) * 100));

  const achievements: GameAchievement[] = [
    {
      id: 'ach_first_task',
      title: 'First Steps',
      description: 'Complete your very first task.',
      icon: 'zap',
      unlocked: completedTasks.length >= 1,
      progressPct: pct(completedTasks.length, 1),
      requirementLabel: `${Math.min(completedTasks.length, 1)} / 1 task`,
    },
    {
      id: 'ach_task_crusher',
      title: 'Task Crusher',
      description: 'Complete 20 tasks across your workspace.',
      icon: 'rocket',
      unlocked: completedTasks.length >= 20,
      progressPct: pct(completedTasks.length, 20),
      requirementLabel: `${Math.min(completedTasks.length, 20)} / 20 tasks`,
    },
    {
      id: 'ach_deep_focus',
      title: 'Deep Focus',
      description: 'Log 300 minutes (5 hours) of Focus Mode.',
      icon: 'clock',
      unlocked: totalFocusMinutes >= 300,
      progressPct: pct(totalFocusMinutes, 300),
      requirementLabel: `${Math.min(totalFocusMinutes, 300)} / 300 min`,
    },
    {
      id: 'ach_streak_3',
      title: 'Streak Starter',
      description: 'Reach a 3-day habit streak.',
      icon: 'flame',
      unlocked: bestHabitStreak >= 3,
      progressPct: pct(bestHabitStreak, 3),
      requirementLabel: `${Math.min(bestHabitStreak, 3)} / 3 days`,
    },
    {
      id: 'ach_streak_14',
      title: 'Unstoppable',
      description: 'Maintain a 14-day habit streak.',
      icon: 'shield',
      unlocked: bestHabitStreak >= 14,
      progressPct: pct(bestHabitStreak, 14),
      requirementLabel: `${Math.min(bestHabitStreak, 14)} / 14 days`,
    },
    {
      id: 'ach_scholar',
      title: 'Scholar',
      description: 'Build 5 learning artifacts (notes, quizzes, flashcards, maps).',
      icon: 'book',
      unlocked: learningItems.length >= 5,
      progressPct: pct(learningItems.length, 5),
      requirementLabel: `${Math.min(learningItems.length, 5)} / 5 items`,
    },
    {
      id: 'ach_goal_getter',
      title: 'Goal Getter',
      description: 'Complete a long-term goal.',
      icon: 'target',
      unlocked: completedGoals.length >= 1,
      progressPct: pct(completedGoals.length, 1),
      requirementLabel: `${Math.min(completedGoals.length, 1)} / 1 goal`,
    },
    {
      id: 'ach_debater',
      title: 'Dialectician',
      description: 'Save 3 AI Debate Room analyses.',
      icon: 'scale',
      unlocked: debates.length >= 3,
      progressPct: pct(debates.length, 3),
      requirementLabel: `${Math.min(debates.length, 3)} / 3 debates`,
    },
    {
      id: 'ach_boss_slayer',
      title: 'Quest Master',
      description: 'Complete 3 custom side quests or boss battles.',
      icon: 'trophy',
      unlocked: completedChallenges.length >= 3,
      progressPct: pct(completedChallenges.length, 3),
      requirementLabel: `${Math.min(completedChallenges.length, 3)} / 3 quests`,
    },
    {
      id: 'ach_century',
      title: 'Century Club',
      description: 'Earn 1,000 total XP in LifeOS Game Mode.',
      icon: 'crown',
      unlocked: totalXp >= 1000,
      progressPct: pct(totalXp, 1000),
      requirementLabel: `${Math.min(totalXp, 1000)} / 1,000 XP`,
    },
  ];

  // Radar attributes (0–100 normalized against realistic milestone benchmarks)
  const completedProjects = projects.filter((p) => p.status === 'completed').length;
  const radar: GameRadarMetric[] = [
    { skill: 'Execution', score: pct(completedTasks.length, 25) },
    { skill: 'Focus', score: pct(totalFocusMinutes, 360) },
    { skill: 'Habits', score: pct(bestHabitStreak, 14) },
    { skill: 'Knowledge', score: pct(learningItems.length, 10) },
    { skill: 'Strategy', score: pct(debates.length * 2 + weeklyReviews.length * 2 + completedProjects * 3, 12) },
    { skill: 'Goals', score: pct(completedGoals.length * 2 + completedChallenges.length, 6) },
  ];

  return {
    totalXp,
    level,
    rank,
    xpIntoLevel,
    xpForNextLevel,
    levelProgressPct,
    bestHabitStreak,
    xpBreakdown,
    quests,
    achievements,
    radar,
  };
}
