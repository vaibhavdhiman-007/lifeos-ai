import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFinanceSummary,
  computeFocusStats,
  computeGoalProgress,
  computeHabitStreak,
  computePredictiveMetrics,
  formatTimerSeconds,
  shiftIsoDate,
} from './productivity';
import { buildKnowledgeGraph } from './knowledgeGraph';
import { searchWorkspace } from './search';
import { formatCsvCell } from './analytics';

test('habit streaks calculate current and best streaks accurately', () => {
  const res = computeHabitStreak(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-27', '2026-12-28'], '2026-12-28');
  assert.equal(res.completedToday, true);
  assert.equal(res.currentStreak, 2);
  assert.equal(res.bestStreak, 4);
  assert.equal(shiftIsoDate('2026-12-28', -1), '2026-12-27');

  const yesterdayOnly = computeHabitStreak(['2026-12-26', '2026-12-27'], '2026-12-28');
  assert.equal(yesterdayOnly.completedToday, false);
  assert.equal(yesterdayOnly.currentStreak, 2);
});

test('goal progress and timer formatting behave accurately', () => {
  assert.equal(
    computeGoalProgress({
      status: 'active',
      milestones: [
        { id: '1', title: 'Draft', done: true },
        { id: '2', title: 'Review', done: true },
        { id: '3', title: 'Ship', done: false },
        { id: '4', title: 'Share', done: false },
      ],
    }),
    50
  );
  assert.equal(computeGoalProgress({ status: 'completed', milestones: [] }), 100);
  assert.equal(formatTimerSeconds(1500), '25:00');
  assert.equal(formatTimerSeconds(65), '01:05');
});

test('finance summary calculates cashflow, savings rate, and budget utilization', () => {
  const summary = computeFinanceSummary(
    [
      { id: '1', type: 'income', amount: 4000, category: 'Salary', description: 'Pay', date: '2026-12-01' },
      { id: '2', type: 'expense', amount: 1200, category: 'Housing', description: 'Rent', date: '2026-12-02' },
      { id: '3', type: 'expense', amount: 400, category: 'Food', description: 'Groceries', date: '2026-12-05' },
      { id: '4', type: 'expense', amount: 99, category: 'Food', description: 'Old', date: '2026-11-10' },
    ],
    [{ id: 'b1', category: 'Food', monthlyLimit: 500 }],
    '2026-12'
  );
  assert.equal(summary.totalIncome, 4000);
  assert.equal(summary.totalExpenses, 1600);
  assert.equal(summary.netBalance, 2400);
  assert.equal(summary.savingsRate, 60);
  const food = summary.byCategory.find((c) => c.category === 'Food');
  assert.equal(food?.spent, 400);
  assert.equal(food?.pct, 80);
});

test('focus stats and predictive productivity metrics compute real signals', () => {
  const sessions = [
    { id: 'f1', taskTitle: 'Study', durationMinutes: 50, mode: 'focus' as const, date: '2026-12-28', completedAt: '2026-12-28T10:00:00Z' },
    { id: 'f2', taskTitle: 'Break', durationMinutes: 10, mode: 'short_break' as const, date: '2026-12-28', completedAt: '2026-12-28T10:10:00Z' },
  ];
  const stats = computeFocusStats(sessions, '2026-12-28');
  assert.equal(stats.todayMinutes, 50);
  assert.equal(stats.totalMinutes, 50);
  assert.equal(stats.last7Days.length, 7);

  const pred = computePredictiveMetrics(
    [
      { id: 't1', title: 'Overdue', description: '', status: 'todo', priority: 'high', dueDate: '2026-12-20', category: 'Work' },
      { id: 't2', title: 'Done', description: '', status: 'completed', priority: 'medium', dueDate: '2026-12-28', category: 'Work' },
    ],
    [{ id: 'h1', name: 'Read', category: 'Learning', frequency: 'daily', color: 'cyan', completedDates: ['2026-12-28'] }],
    sessions,
    '2026-12-28'
  );
  assert.equal(pred.overdueCount, 1);
  assert.ok(pred.readinessScore >= 10 && pred.readinessScore <= 100);
});

test('knowledge graph links related documents, notes, and tasks', () => {
  const graph = buildKnowledgeGraph({
    documents: [{ id: 'd1', name: 'Neural Networks.pdf', mimeType: 'application/pdf', sizeBytes: 100, chunkCount: 3, pageCount: 2, summary: 'Backpropagation and gradient descent optimization', status: 'indexed', vectorBackend: 'firestore' }],
    tasks: [{ id: 't1', title: 'Practice backpropagation derivation', description: 'Review gradient math', status: 'todo', priority: 'high', category: 'Study' }],
    notes: [{ id: 'n1', title: 'Deep learning lecture', content: 'Notes on neural backpropagation', tags: ['neural'], pinned: true }],
    memories: [],
    goals: [],
    meetings: [],
    researchSources: [],
  });
  assert.equal(graph.nodes.length, 3);
  assert.ok(graph.edges.length >= 2);
});

test('universal search ranks exact titles and filters by kind', () => {
  const hits = searchWorkspace('machine learning', {
    tasks: [{ id: '1', title: 'Machine Learning Assignment', description: 'Neural nets', status: 'todo', priority: 'high', category: 'Study' }],
    events: [],
    documents: [{ id: 'd1', name: 'syllabus.pdf', mimeType: 'application/pdf', sizeBytes: 10, chunkCount: 1, pageCount: 1, summary: 'Introduction to machine learning', status: 'indexed', vectorBackend: 'firestore' }],
    memories: [],
    notes: [],
    goals: [],
    habits: [],
    meetings: [],
    researchSources: [],
    workflows: [],
    learningItems: [],
  });
  assert.equal(hits[0].kind, 'Task');
  const docOnly = searchWorkspace('machine', {
    tasks: [{ id: '1', title: 'Machine Learning', description: '', status: 'todo', priority: 'high', category: 'Study' }],
    events: [],
    documents: [{ id: 'd1', name: 'Machine Notes.pdf', mimeType: 'application/pdf', sizeBytes: 10, chunkCount: 1, pageCount: 1, summary: '', status: 'indexed', vectorBackend: 'firestore' }],
    memories: [],
    notes: [],
    goals: [],
    habits: [],
    meetings: [],
    researchSources: [],
    workflows: [],
    learningItems: [],
  }, 'Document');
  assert.equal(docOnly.length, 1);
  assert.equal(docOnly[0].kind, 'Document');
});

test('formatCsvCell neutralizes spreadsheet formulas', () => {
  assert.equal(formatCsvCell('=SUM(A1:A5)'), `"'=SUM(A1:A5)"`);
  assert.equal(formatCsvCell('Normal "quoted"'), '"Normal ""quoted"""');
});
