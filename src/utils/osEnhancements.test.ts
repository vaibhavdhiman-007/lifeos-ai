import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyEisenhower,
  computeNextRunDate,
  computeProjectStats,
  computeWeeklyReviewMetrics,
  forecastGoal,
  generatePredictiveAlerts,
  scheduleSm2Card,
} from './osEnhancements.ts';

test('generatePredictiveAlerts surfaces overdue tasks, approvals, streaks, and goal risk', () => {
  const alerts = generatePredictiveAlerts({
    todayIso: '2026-12-28',
    pendingApprovalsCount: 2,
    tasks: [
      { id: '1', title: 'Ship report', description: '', status: 'todo', priority: 'high', category: 'Work', dueDate: '2026-12-25' },
    ],
    events: [],
    habits: [
      { id: 'h1', name: 'Read', category: 'Growth', frequency: 'daily', color: 'cyan', completedDates: ['2026-12-26', '2026-12-27'] },
    ],
    goals: [
      {
        id: 'g1',
        title: 'Launch Beta',
        description: '',
        category: 'Product',
        targetDate: '2027-01-05',
        status: 'active',
        milestones: [{ id: 'm1', title: 'Spec', done: false }, { id: 'm2', title: 'Build', done: false }],
      },
    ],
  });

  assert.equal(alerts.length, 4);
  assert.ok(alerts.some((a) => a.id === 'overdue_tasks'));
  assert.ok(alerts.some((a) => a.id === 'pending_approvals'));
  assert.ok(alerts.some((a) => a.id === 'streak_risk'));
  assert.ok(alerts.some((a) => a.id === 'goal_risk'));
});

test('forecastGoal detects overdue, at_risk, and completed goals', () => {
  const overdue = forecastGoal(
    { id: 'g1', title: 'A', description: '', category: 'Work', targetDate: '2026-12-20', status: 'active', milestones: [{ id: 'm1', title: 'x', done: false }] },
    '2026-12-28'
  );
  assert.equal(overdue.status, 'overdue');

  const done = forecastGoal(
    { id: 'g2', title: 'B', description: '', category: 'Work', status: 'completed', milestones: [] },
    '2026-12-28'
  );
  assert.equal(done.status, 'completed');
  assert.equal(done.progressPct, 100);
});

test('classifyEisenhower sorts tasks into the four quadrants', () => {
  assert.equal(
    classifyEisenhower({ id: '1', title: 'Bug', description: '', status: 'todo', priority: 'high', category: 'Eng', dueDate: '2026-12-28' }, '2026-12-28'),
    'do_first'
  );
  assert.equal(
    classifyEisenhower({ id: '2', title: 'Strategy', description: '', status: 'todo', priority: 'high', category: 'Eng', dueDate: '2027-01-20' }, '2026-12-28'),
    'schedule'
  );
  assert.equal(
    classifyEisenhower({ id: '3', title: 'Email', description: '', status: 'todo', priority: 'low', category: 'Admin', dueDate: '2026-12-29' }, '2026-12-28'),
    'delegate'
  );
  assert.equal(
    classifyEisenhower({ id: '4', title: 'Someday', description: '', status: 'todo', priority: 'low', category: 'Misc', dueDate: '2027-02-01' }, '2026-12-28'),
    'eliminate'
  );
});

test('scheduleSm2Card expands intervals on good/easy and resets on again', () => {
  const c1 = scheduleSm2Card({ front: 'Q', back: 'A' }, 'good', '2026-12-28');
  assert.equal(c1.intervalDays, 1);
  assert.equal(c1.nextReviewDate, '2026-12-29');

  const c2 = scheduleSm2Card(c1, 'good', '2026-12-29');
  assert.equal(c2.intervalDays, 3);
  assert.equal(c2.nextReviewDate, '2027-01-01');

  const reset = scheduleSm2Card(c2, 'again', '2027-01-01');
  assert.equal(reset.intervalDays, 1);
  assert.ok((reset.easeFactor ?? 0) < (c2.easeFactor ?? 0));
});

test('workflow recurrence, project stats, and weekly metrics compute accurately', () => {
  assert.equal(computeNextRunDate('2026-12-28', 'weekly'), '2027-01-04');
  assert.equal(computeNextRunDate('2026-12-28', 'manual'), undefined);

  const pStats = computeProjectStats(
    { id: 'p1', name: 'Launch', description: '', status: 'active', color: 'violet' },
    [
      { id: 't1', title: 'One', description: '', status: 'completed', priority: 'high', category: 'Work', projectId: 'p1' },
      { id: 't2', title: 'Two', description: '', status: 'todo', priority: 'low', category: 'Work', projectId: 'p1' },
      { id: 't3', title: 'Other', description: '', status: 'todo', priority: 'low', category: 'Work', projectId: 'p2' },
    ]
  );
  assert.equal(pStats.totalTasks, 2);
  assert.equal(pStats.progressPct, 50);

  const weekly = computeWeeklyReviewMetrics({
    todayIso: '2026-12-28',
    tasks: [{ id: 't1', title: 'Done', description: '', status: 'completed', priority: 'high', category: 'Work' }],
    focusSessions: [{ id: 'f1', taskTitle: 'Deep', durationMinutes: 60, mode: 'focus', date: '2026-12-28', completedAt: '' }],
    timeLogs: [{ id: 'l1', label: 'API', category: 'Dev', durationMinutes: 90, date: '2026-12-27' }],
    habits: [{ id: 'h1', name: 'Run', category: 'Health', frequency: 'daily', color: 'emerald', completedDates: ['2026-12-26', '2026-12-28', '2026-11-01'] }],
  });
  assert.equal(weekly.focusHours, 1);
  assert.equal(weekly.trackedHours, 1.5);
  assert.equal(weekly.habitCheckIns, 2);
});

import { searchWorkspace } from './search.ts';

test('searchWorkspace indexes projects, inbox, decisions, timeLogs, templates, and reviews', () => {
  const base = {
    tasks: [],
    events: [],
    documents: [],
    memories: [],
    notes: [],
    goals: [],
    habits: [],
    meetings: [],
    researchSources: [],
    workflows: [],
    learningItems: [],
    projects: [{ id: 'p1', name: 'Apollo Launch', description: 'Orbital rollout', status: 'active' as const, color: 'cyan' as const, milestones: [{ id: 'm1', title: 'QA Gate', done: false }] }],
    inboxItems: [{ id: 'i1', content: 'Review Apollo budget deck', source: 'manual' as const, status: 'unprocessed' as const }],
    decisions: [{ id: 'd1', title: 'Choose Apollo Region', context: '', options: ['US', 'EU'], chosenOption: 'EU', expectedOutcome: 'Compliance', confidence: 80, status: 'open' as const }],
    timeLogs: [{ id: 't1', label: 'Apollo Architecture Call', category: 'Eng', durationMinutes: 45, date: '2026-12-28' }],
    templates: [{ id: 'tpl1', name: 'Apollo Spec Template', kind: 'project' as const, category: 'Product', content: 'Overview' }],
    weeklyReviews: [{ id: 'r1', weekStart: '2026-12-22', weekEnd: '2026-12-28', content: 'Strong Apollo velocity', metricsSummary: '5 tasks done' }],
  };
  const all = searchWorkspace('apollo', base);
  assert.equal(all.length, 6);
  assert.ok(all.some((h) => h.kind === 'Project'));
  assert.ok(all.some((h) => h.kind === 'Inbox'));
  assert.ok(all.some((h) => h.kind === 'Decision'));
  assert.ok(all.some((h) => h.kind === 'TimeLog'));
  assert.ok(all.some((h) => h.kind === 'Template'));
  assert.ok(all.some((h) => h.kind === 'Review'));
});
