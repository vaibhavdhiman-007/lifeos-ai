import type { AgentKey, AgentRunStatus, AgentStepLog } from '../types/lifeos';

export interface AgentDefinition {
  key: AgentKey;
  name: string;
  description: string;
  capabilities: string[];
  defaultMaxRetries: number;
  defaultRequiresApproval: boolean;
}

export const AGENT_DEFINITIONS: AgentDefinition[] = [
  {
    key: 'planner',
    name: 'Planner Agent',
    description: 'Creates structured plans, task breakdowns, and balanced schedules from your goals.',
    capabilities: ['Goal decomposition', 'Task prioritization', 'Time-blocked scheduling'],
    defaultMaxRetries: 2,
    defaultRequiresApproval: true,
  },
  {
    key: 'research',
    name: 'Research Agent',
    description: 'Researches topics with live web grounding and generates concise cited reports.',
    capabilities: ['Google Search grounding', 'Source synthesis', 'Structured briefings'],
    defaultMaxRetries: 2,
    defaultRequiresApproval: false,
  },
  {
    key: 'document',
    name: 'Document Agent',
    description: 'Finds grounded answers, summaries, and action items across your uploaded documents.',
    capabilities: ['Vector retrieval (RAG)', 'Page citations', 'Cross-document synthesis'],
    defaultMaxRetries: 2,
    defaultRequiresApproval: false,
  },
  {
    key: 'productivity',
    name: 'Productivity Agent',
    description: 'Audits your open tasks and calendar to eliminate bottlenecks and suggest improvements.',
    capabilities: ['Workload analysis', 'Priority rebalancing', 'Habit & focus recommendations'],
    defaultMaxRetries: 2,
    defaultRequiresApproval: true,
  },
];

export const ALLOWED_RUN_TRANSITIONS: Record<AgentRunStatus, AgentRunStatus[]> = {
  running: ['running', 'awaiting_approval', 'completed', 'failed', 'cancelled'],
  awaiting_approval: ['completed', 'cancelled', 'failed'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionRun(from: AgentRunStatus, to: AgentRunStatus): boolean {
  return ALLOWED_RUN_TRANSITIONS[from]?.includes(to) ?? false;
}

export function shouldRetryAgent(retryCount: number, maxRetries: number): boolean {
  return retryCount < Math.max(0, Math.min(5, maxRetries));
}

export function routeGoalToAgent(goal: string): AgentKey {
  const text = goal.toLowerCase();
  if (/(document|pdf|notes|file|paper|report|cite|upload|rag)/.test(text)) {
    return 'document';
  }
  if (/(research|compare|latest|search|trend|news|benchmark|market|what is)/.test(text)) {
    return 'research';
  }
  if (/(audit|workload|overdue|focus|habit|productivity|review my week|bottleneck|balance)/.test(text)) {
    return 'productivity';
  }
  return 'planner';
}

export function buildStepLog(
  phase: AgentStepLog['phase'],
  agent: string,
  message: string,
  timestamp = new Date().toISOString()
): AgentStepLog {
  return { timestamp, phase, agent, message: message.slice(0, 400) };
}
