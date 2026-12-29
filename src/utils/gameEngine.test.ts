import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGameProfile, computeLevelFromXp } from './gameEngine';

test('computeLevelFromXp applies quadratic thresholds and rank progression', () => {
  const lvl1 = computeLevelFromXp(0);
  assert.equal(lvl1.level, 1);
  assert.equal(lvl1.rank, 'Initiate');
  assert.equal(lvl1.xpForNextLevel, 100);

  const lvl2 = computeLevelFromXp(150);
  assert.equal(lvl2.level, 2);
  assert.equal(lvl2.xpIntoLevel, 50);

  const lvl6 = computeLevelFromXp(2500);
  assert.equal(lvl6.level, 6);
  assert.equal(lvl6.rank, 'Operator');
});

test('computeGameProfile aggregates real XP, quests, achievements, and radar scores', () => {
  const profile = computeGameProfile({
    todayIso: '2026-12-28',
    tasks: [
      { id: 't1', title: 'Launch', description: '', status: 'completed', priority: 'high', category: 'Work' },
      { id: 't2', title: 'Draft', description: '', status: 'completed', priority: 'medium', category: 'Work' },
    ],
    goals: [
      {
        id: 'g1',
        title: 'Ship v1',
        description: '',
        category: 'Product',
        status: 'completed',
        milestones: [],
      },
    ],
    habits: [
      {
        id: 'h1',
        name: 'Read',
        category: 'Growth',
        frequency: 'daily',
        color: 'violet',
        completedDates: ['2026-12-26', '2026-12-27', '2026-12-28'],
      },
    ],
    focusSessions: [
      { id: 'f1', taskTitle: 'Code', durationMinutes: 30, mode: 'focus', date: '2026-12-28', completedAt: '' },
    ],
    learningItems: [],
    weeklyReviews: [],
    timeLogs: [
      { id: 'l1', label: 'Build', category: 'Dev', durationMinutes: 50, date: '2026-12-28' },
    ],
    projects: [],
    debates: [
      {
        id: 'd1',
        topic: 'Test topic',
        context: '',
        agentAName: 'A',
        agentAStance: '',
        agentBName: 'B',
        agentBStance: '',
        rounds: [{ round: 1, agentAArgument: 'x', agentBArgument: 'y' }],
        synthesis: { verdict: 'ok', consensus: [], tradeoffs: [], risks: [], recommendation: 'go', confidence: 80 },
      },
    ],
    challenges: [
      { id: 'c1', title: 'Boss', category: 'execution', difficulty: 'boss', xpReward: 250, completed: true },
    ],
  });

  // tasks: 2*25 + 1*15 = 65; focus: 30*2 = 60; habits: 3*15 = 45; goals: 150; timeLogs: 10; debates: 40; challenge: 250 => 620 XP
  assert.equal(profile.totalXp, 620);
  assert.equal(profile.level, 3);
  assert.equal(profile.rank, 'Pathfinder');
  assert.equal(profile.bestHabitStreak, 3);
  assert.equal(profile.quests.find((q) => q.id === 'q_daily_focus')?.completed, true);
  assert.equal(profile.quests.find((q) => q.id === 'q_daily_habit')?.completed, true);
  assert.equal(profile.quests.find((q) => q.id === 'q_weekly_debate')?.completed, true);
  assert.equal(profile.achievements.find((a) => a.id === 'ach_first_task')?.unlocked, true);
  assert.equal(profile.achievements.find((a) => a.id === 'ach_streak_3')?.unlocked, true);
  assert.equal(profile.achievements.find((a) => a.id === 'ach_goal_getter')?.unlocked, true);
  assert.equal(profile.radar.length, 6);
});
