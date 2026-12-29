import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkTextWithPages,
  compactEmbedding,
  cosineSimilarity,
  rankChunksHybrid,
} from './rag';
import {
  canTransitionRun,
  routeGoalToAgent,
  shouldRetryAgent,
} from './agents';
import {
  computeProductivityMetrics,
  computeWeeklyBuckets,
} from './analytics';
import { isAllowedDocumentFile, isSafeHttpUrl } from './validation';

test('chunkTextWithPages splits long text with overlap and page numbers', () => {
  const paragraph = 'Gradient descent minimizes loss by updating parameters opposite the gradient. ';
  const longText = paragraph.repeat(45);
  const chunks = chunkTextWithPages({ text: longText, chunkSize: 600, overlap: 100, charsPerPage: 1200 });
  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0].chunkIndex, 0);
  assert.equal(chunks[0].pageNumber, 1);
  assert.ok(chunks[chunks.length - 1].pageNumber >= 2);
});

test('compactEmbedding normalizes vector length to 1', () => {
  const compacted = compactEmbedding([3, 4], 256);
  const mag = Math.sqrt(compacted.reduce((s, v) => s + v * v, 0));
  assert.ok(Math.abs(mag - 1) < 1e-4);
});

test('cosineSimilarity and rankChunksHybrid surface the most relevant chunk', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0], [1, 0]) - 1) < 1e-6);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);

  const ranked = rankChunksHybrid(
    'gradient descent learning rate',
    [1, 0, 0],
    [
      {
        id: '1',
        documentId: 'd1',
        documentName: 'ML.pdf',
        chunkIndex: 0,
        pageNumber: 1,
        text: 'History of culinary spices in Europe.',
        embedding: [0, 1, 0],
      },
      {
        id: '2',
        documentId: 'd1',
        documentName: 'ML.pdf',
        chunkIndex: 1,
        pageNumber: 4,
        text: 'Gradient descent relies on a calibrated learning rate to converge.',
        embedding: [0.95, 0.05, 0],
      },
    ],
    { topK: 2 }
  );
  assert.equal(ranked[0].id, '2');
  assert.ok(ranked[0].score > ranked[1]?.score || ranked.length === 1);
});

test('agent state machine enforces terminal states, retry cap, and routing', () => {
  assert.equal(canTransitionRun('running', 'awaiting_approval'), true);
  assert.equal(canTransitionRun('awaiting_approval', 'completed'), true);
  assert.equal(canTransitionRun('completed', 'running'), false);
  assert.equal(canTransitionRun('cancelled', 'completed'), false);

  assert.equal(shouldRetryAgent(0, 2), true);
  assert.equal(shouldRetryAgent(2, 2), false);

  assert.equal(routeGoalToAgent('Summarize my uploaded PDF notes with citations'), 'document');
  assert.equal(routeGoalToAgent('Research the latest vector database benchmarks'), 'research');
  assert.equal(routeGoalToAgent('Audit my overdue workload and focus habits'), 'productivity');
  assert.equal(routeGoalToAgent('Build a 7-day study schedule for Machine Learning'), 'planner');
});

test('computeProductivityMetrics and computeWeeklyBuckets produce exact figures', () => {
  const tasks = [
    { id: '1', title: 'A', description: '', status: 'completed' as const, priority: 'high' as const, category: 'Study', dueDate: '2026-12-28', focusMinutes: 60 },
    { id: '2', title: 'B', description: '', status: 'todo' as const, priority: 'medium' as const, category: 'Work', dueDate: '2026-12-29', focusMinutes: 30 },
    { id: '3', title: 'C', description: '', status: 'in_progress' as const, priority: 'low' as const, category: 'Health', dueDate: '2026-12-28', focusMinutes: 60 },
  ];
  const events = [
    { id: 'e1', title: 'Gym', date: '2026-12-28', startTime: '08:00', endTime: '09:00', color: 'emerald' as const },
    { id: 'e2', title: 'Past', date: '2026-12-20', startTime: '08:00', endTime: '09:00', color: 'blue' as const },
  ];
  const metrics = computeProductivityMetrics(tasks, events, '2026-12-28');
  assert.equal(metrics.completedCount, 1);
  assert.equal(metrics.pendingCount, 1);
  assert.equal(metrics.inProgressCount, 1);
  assert.equal(metrics.completionRate, 33);
  assert.equal(metrics.focusHours, 2);
  assert.equal(metrics.upcomingEventsCount, 1);

  const buckets = computeWeeklyBuckets(tasks);
  assert.equal(buckets.length, 7);
  assert.equal(buckets.reduce((s, b) => s + b.completed, 0), 1);
});

test('validation helpers block unsafe URLs and disallowed uploads', () => {
  assert.equal(isSafeHttpUrl('https://example.com'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedDocumentFile('notes.pdf', 1024).ok, true);
  assert.equal(isAllowedDocumentFile('script.exe', 1024).ok, false);
  assert.equal(isAllowedDocumentFile('huge.pdf', 20 * 1024 * 1024).ok, false);
});
