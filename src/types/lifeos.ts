export type AppRoute =
  | 'landing'
  | 'auth'
  | 'dashboard'
  | 'search'
  | 'chat'
  | 'voice'
  | 'timeline'
  | 'memory'
  | 'documents'
  | 'notes'
  | 'graph'
  | 'research'
  | 'meetings'
  | 'tasks'
  | 'calendar'
  | 'focus'
  | 'goals'
  | 'agents'
  | 'workflows'
  | 'learning'
  | 'analytics'
  | 'finance'
  | 'inbox'
  | 'projects'
  | 'decisions'
  | 'multimodal'
  | 'review'
  | 'timetracker'
  | 'mission'
  | 'gamemode'
  | 'debate'
  | 'settings';

export type AccentPreset = 'aurora' | 'ocean' | 'nebula' | 'emerald';
export type DashboardWidgetId =
  | 'stats'
  | 'briefing'
  | 'notifications'
  | 'forecast'
  | 'charts'
  | 'tasks_schedule';

export type TaskStatus = 'todo' | 'in_progress' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high';
export type EventColor = 'violet' | 'blue' | 'emerald' | 'amber' | 'rose';
export type MemoryCategory = 'preference' | 'goal' | 'fact' | 'workflow';
export type AgentKey = 'planner' | 'research' | 'document' | 'productivity';
export type AgentRunStatus = 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled';
export type ApprovalActionType = 'create_task' | 'create_event' | 'save_memory';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface Profile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  bio?: string;
  theme: 'dark' | 'light';
  accentPreset?: AccentPreset;
  aiModel: 'gemini-helium' | 'gemini-3.5-flash-lite';
  responseStyle: 'concise' | 'balanced' | 'detailed';
  memoryEnabled: boolean;
  timezone?: string;
  dailyFocusGoal?: number;
  dashboardLayout?: DashboardWidgetId[];
  hiddenWidgets?: DashboardWidgetId[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Citation {
  documentId?: string;
  documentName: string;
  pageNumber?: number;
  excerpt?: string;
  score?: number;
  url?: string;
  title?: string;
}

export interface SuggestedAction {
  id: string;
  actionType: ApprovalActionType;
  label: string;
  payload: Record<string, unknown>;
  applied?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  documentId?: string;
  documentName?: string;
  lastMessagePreview: string;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  suggestedActions?: SuggestedAction[];
  createdAt?: unknown;
}

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  importance: number;
  source: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocumentRecord {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  pageCount: number;
  summary: string;
  status: 'processing' | 'indexed' | 'failed';
  vectorBackend: 'qdrant' | 'firestore';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  text: string;
  embedding: number[];
  createdAt?: unknown;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string;
  category: string;
  focusMinutes?: number;
  source?: string;
  projectId?: string;
  urgent?: boolean;
  important?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  date: string;
  startTime: string;
  endTime: string;
  color: EventColor;
  location?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AgentConfig {
  id: string;
  key: AgentKey;
  name: string;
  description: string;
  enabled: boolean;
  maxRetries: number;
  requiresApproval: boolean;
  updatedAt?: unknown;
}

export interface AgentStepLog {
  timestamp: string;
  phase: 'plan' | 'tool' | 'execute' | 'review' | 'approval' | 'retry' | 'done' | 'error';
  agent: string;
  message: string;
}

export interface AgentRun {
  id: string;
  agentKey: AgentKey | 'supervisor';
  goal: string;
  status: AgentRunStatus;
  steps: AgentStepLog[];
  output: string;
  retryCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApprovalItem {
  id: string;
  runId: string;
  agentKey: AgentKey | 'supervisor';
  actionType: ApprovalActionType;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'approval';
  read: boolean;
  link?: string;
  createdAt?: unknown;
}

export interface IntegrationItem {
  id: string;
  provider: string;
  name: string;
  description: string;
  status: 'connected' | 'disconnected';
  updatedAt?: unknown;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface Flashcard {
  front: string;
  back: string;
  intervalDays?: number;
  easeFactor?: number;
  nextReviewDate?: string;
  reviews?: number;
}

export interface MindMapNode {
  id: string;
  label: string;
  parentId?: string;
  detail?: string;
  depth: number;
}

export interface LearningItem {
  id: string;
  kind:
    | 'notes'
    | 'quiz'
    | 'flashcards'
    | 'explain'
    | 'presentation'
    | 'study_plan'
    | 'mind_map'
    | 'exam_prep'
    | 'adaptive'
    | 'coding_tutor'
    | 'knowledge_gaps';
  title: string;
  sourceDocName?: string;
  style?: string;
  content: Record<string, unknown>;
  createdAt?: unknown;
}

export interface PresentationSlide {
  title: string;
  bullets: string[];
  speakerNotes: string;
}

export interface StudyPlanDay {
  day: string;
  topic: string;
  activities: string[];
  durationMinutes: number;
  reviewFocus: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  summary?: string;
  tags: string[];
  pinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GoalMilestone {
  id: string;
  title: string;
  done: boolean;
  dueDate?: string;
}

export interface GoalItem {
  id: string;
  title: string;
  description: string;
  category: string;
  targetDate?: string;
  status: 'active' | 'completed' | 'paused';
  milestones: GoalMilestone[];
  coachAdvice?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type HabitColor = 'violet' | 'blue' | 'cyan' | 'emerald' | 'amber' | 'rose';

export interface HabitItem {
  id: string;
  name: string;
  category: string;
  frequency: 'daily' | 'weekly';
  reminderTime?: string;
  color: HabitColor;
  completedDates: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FocusSession {
  id: string;
  taskTitle: string;
  durationMinutes: number;
  mode: 'focus' | 'short_break' | 'long_break';
  date: string;
  completedAt: string;
  createdAt?: unknown;
}

export interface MeetingActionItem {
  id: string;
  title: string;
  owner?: string;
  priority: TaskPriority;
  dueDate?: string;
  addedToTasks?: boolean;
}

export interface MeetingItem {
  id: string;
  title: string;
  date: string;
  transcript: string;
  summary: string;
  decisions: string[];
  actionItems: MeetingActionItem[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ResearchSource {
  id: string;
  title: string;
  url?: string;
  collection: string;
  excerpt: string;
  notes: string;
  tags: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WorkflowNodeType = 'trigger' | 'ai_prompt' | 'condition' | 'action_task' | 'action_memory';
export type WorkflowRecurrence = 'manual' | 'daily' | 'weekly' | 'monthly';

export interface WorkflowStepNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  config: string;
}

export interface WorkflowItem {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  requiresApproval: boolean;
  recurrence?: WorkflowRecurrence;
  nextRunDate?: string;
  steps: WorkflowStepNode[];
  lastRunOutput?: string;
  lastRunAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FinanceTransaction {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
  date: string;
  createdAt?: unknown;
}

export interface FinanceBudget {
  id: string;
  category: string;
  monthlyLimit: number;
  updatedAt?: unknown;
}

export interface DailyBriefing {
  id: string;
  date: string;
  content: string;
  focusPriority?: string;
  createdAt?: unknown;
}

export interface InboxItem {
  id: string;
  content: string;
  source: 'manual' | 'email' | 'voice' | 'clip' | 'command';
  status: 'unprocessed' | 'triaged' | 'archived';
  suggestedCategory?: string;
  suggestedPriority?: TaskPriority;
  suggestedAction?: 'task' | 'note' | 'memory' | 'event' | 'archive';
  summary?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'planning' | 'paused' | 'completed';
  color: HabitColor;
  targetDate?: string;
  aiSummary?: string;
  milestones?: GoalMilestone[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DecisionEntry {
  id: string;
  title: string;
  context: string;
  options: string[];
  chosenOption: string;
  expectedOutcome: string;
  confidence: number;
  status: 'open' | 'reviewed';
  reviewDate?: string;
  actualOutcome?: string;
  aiAnalysis?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TimeLogEntry {
  id: string;
  label: string;
  category: string;
  projectId?: string;
  durationMinutes: number;
  date: string;
  billable?: boolean;
  createdAt?: unknown;
}

export interface TemplateItem {
  id: string;
  name: string;
  kind: 'task' | 'note' | 'project';
  category: string;
  content: string;
  createdAt?: unknown;
}

export interface WeeklyReviewItem {
  id: string;
  weekStart: string;
  weekEnd: string;
  content: string;
  metricsSummary: string;
  createdAt?: unknown;
}

export interface MarketplaceAgent {
  id: string;
  slug: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  category: string;
  installed: boolean;
  createdAt?: unknown;
}

export interface DebateRound {
  round: number;
  agentAArgument: string;
  agentBArgument: string;
}

export interface DebateSynthesis {
  verdict: string;
  consensus: string[];
  tradeoffs: string[];
  risks: string[];
  recommendation: string;
  confidence: number;
}

export interface DebateRecord {
  id: string;
  topic: string;
  context: string;
  agentAName: string;
  agentAStance: string;
  agentBName: string;
  agentBStance: string;
  rounds: DebateRound[];
  synthesis: DebateSynthesis;
  createdAt?: unknown;
}

export interface GameChallenge {
  id: string;
  title: string;
  category: 'execution' | 'focus' | 'learning' | 'habits' | 'strategy';
  difficulty: 'easy' | 'medium' | 'hard' | 'boss';
  xpReward: number;
  completed: boolean;
  dueDate?: string;
  completedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}


