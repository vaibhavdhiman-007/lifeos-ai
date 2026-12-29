import type {
  AppRoute,
  CalendarEvent,
  DecisionEntry,
  DocumentRecord,
  GoalItem,
  HabitItem,
  InboxItem,
  LearningItem,
  MeetingItem,
  MemoryItem,
  NoteItem,
  ProjectItem,
  ResearchSource,
  TaskItem,
  TemplateItem,
  TimeLogEntry,
  WeeklyReviewItem,
  WorkflowItem,
} from '../types/lifeos';

export type SearchKind =
  | 'Task'
  | 'Event'
  | 'Document'
  | 'Memory'
  | 'Note'
  | 'Goal'
  | 'Habit'
  | 'Meeting'
  | 'Research'
  | 'Workflow'
  | 'Study'
  | 'Project'
  | 'Inbox'
  | 'Decision'
  | 'TimeLog'
  | 'Template'
  | 'Review';

export interface SearchHit {
  id: string;
  title: string;
  snippet: string;
  kind: SearchKind;
  route: AppRoute;
  score: number;
}

export function searchWorkspace(
  query: string,
  data: {
    tasks: TaskItem[];
    events: CalendarEvent[];
    documents: DocumentRecord[];
    memories: MemoryItem[];
    notes: NoteItem[];
    goals: GoalItem[];
    habits: HabitItem[];
    meetings: MeetingItem[];
    researchSources: ResearchSource[];
    workflows: WorkflowItem[];
    learningItems: LearningItem[];
    projects?: ProjectItem[];
    inboxItems?: InboxItem[];
    decisions?: DecisionEntry[];
    timeLogs?: TimeLogEntry[];
    templates?: TemplateItem[];
    weeklyReviews?: WeeklyReviewItem[];
  },
  filterKind?: SearchKind | 'All'
): SearchHit[] {
  const q = query.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const hits: SearchHit[] = [];

  const scoreText = (title: string, body: string): number => {
    if (terms.length === 0) return 1;
    const tLow = title.toLowerCase();
    const bLow = body.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (tLow === term) score += 10;
      else if (tLow.startsWith(term)) score += 6;
      else if (tLow.includes(term)) score += 4;
      else if (bLow.includes(term)) score += 2;
    }
    return score;
  };

  const push = (id: string, title: string, snippet: string, kind: SearchKind, route: AppRoute, body = '') => {
    if (filterKind && filterKind !== 'All' && kind !== filterKind) return;
    const score = scoreText(title, `${snippet} ${body}`);
    if (score > 0) {
      hits.push({ id, title, snippet: snippet.slice(0, 140), kind, route, score });
    }
  };

  data.tasks.forEach((t) =>
    push(`task_${t.id}`, t.title, `${t.category} · ${t.priority} · ${t.status.replace('_', ' ')}`, 'Task', 'tasks', t.description)
  );
  data.events.forEach((e) =>
    push(`evt_${e.id}`, e.title, `${e.date} · ${e.startTime}–${e.endTime}`, 'Event', 'calendar', `${e.description || ''} ${e.location || ''}`)
  );
  data.documents.forEach((d) =>
    push(`doc_${d.id}`, d.name, d.summary || `${d.pageCount} pages indexed`, 'Document', 'documents', d.summary)
  );
  data.memories.forEach((m) =>
    push(`mem_${m.id}`, m.content.slice(0, 72), `${m.category} · ${m.source}`, 'Memory', 'memory', m.content)
  );
  data.notes.forEach((n) =>
    push(`note_${n.id}`, n.title, n.summary || n.content.slice(0, 120), 'Note', 'notes', `${n.tags.join(' ')} ${n.content}`)
  );
  data.goals.forEach((g) =>
    push(`goal_${g.id}`, g.title, `${g.category} · ${g.status}`, 'Goal', 'goals', `${g.description} ${g.milestones.map((m) => m.title).join(' ')}`)
  );
  data.habits.forEach((h) =>
    push(`habit_${h.id}`, h.name, `${h.category} · ${h.frequency}`, 'Habit', 'goals', h.category)
  );
  data.meetings.forEach((m) =>
    push(`meet_${m.id}`, m.title, m.summary || m.date, 'Meeting', 'meetings', `${m.transcript} ${m.decisions.join(' ')}`)
  );
  data.researchSources.forEach((r) =>
    push(`src_${r.id}`, r.title, `${r.collection} · ${r.excerpt.slice(0, 90)}`, 'Research', 'research', `${r.notes} ${r.tags.join(' ')}`)
  );
  data.workflows.forEach((w) =>
    push(`wf_${w.id}`, w.name, w.description, 'Workflow', 'workflows', w.steps.map((s) => `${s.label} ${s.config}`).join(' '))
  );
  data.learningItems.forEach((l) =>
    push(`learn_${l.id}`, l.title, `${l.kind.replace('_', ' ')}${l.sourceDocName ? ` · ${l.sourceDocName}` : ''}`, 'Study', 'learning', l.style || '')
  );
  (data.projects || []).forEach((p) =>
    push(
      `proj_${p.id}`,
      p.name,
      `${p.status}${p.targetDate ? ` · Target ${p.targetDate}` : ''}`,
      'Project',
      'projects',
      `${p.description} ${p.aiSummary || ''} ${(p.milestones || []).map((m) => m.title).join(' ')}`
    )
  );
  (data.inboxItems || []).forEach((i) =>
    push(
      `inbox_${i.id}`,
      i.summary || i.content.slice(0, 72),
      `${i.status} · ${i.source}${i.suggestedCategory ? ` · ${i.suggestedCategory}` : ''}`,
      'Inbox',
      'inbox',
      i.content
    )
  );
  (data.decisions || []).forEach((d) =>
    push(
      `dec_${d.id}`,
      d.title,
      `${d.status} · ${d.confidence}% confidence · ${d.chosenOption}`,
      'Decision',
      'decisions',
      `${d.context} ${d.expectedOutcome} ${d.actualOutcome || ''} ${d.aiAnalysis || ''}`
    )
  );
  (data.timeLogs || []).forEach((l) =>
    push(
      `tlog_${l.id}`,
      l.label,
      `${l.category} · ${l.durationMinutes} min · ${l.date}`,
      'TimeLog',
      'timetracker',
      l.category
    )
  );
  (data.templates || []).forEach((t) =>
    push(
      `tpl_${t.id}`,
      t.name,
      `${t.kind} template · ${t.category}`,
      'Template',
      'review',
      t.content
    )
  );
  (data.weeklyReviews || []).forEach((r) =>
    push(
      `rev_${r.id}`,
      `Weekly Review (${r.weekStart} → ${r.weekEnd})`,
      r.metricsSummary,
      'Review',
      'review',
      r.content
    )
  );

  return hits.sort((a, b) => b.score - a.score).slice(0, 60);
}
