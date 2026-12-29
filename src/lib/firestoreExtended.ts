import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  DailyBriefing,
  DecisionEntry,
  FinanceBudget,
  FinanceTransaction,
  FocusSession,
  GoalItem,
  HabitItem,
  InboxItem,
  MarketplaceAgent,
  MeetingItem,
  NoteItem,
  ProjectItem,
  ResearchSource,
  TemplateItem,
  TimeLogEntry,
  WeeklyReviewItem,
  WorkflowItem,
} from '../types/lifeos';

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

// ── Smart Notes ──
export async function listNotes(uid: string): Promise<NoteItem[]> {
  const path = `users/${uid}/notes`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NoteItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNote(uid: string, note: Omit<NoteItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('note');
  const path = `users/${uid}/notes/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: note.title.slice(0, 200),
      content: note.content.slice(0, 16000),
      tags: note.tags.slice(0, 20),
      pinned: Boolean(note.pinned),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (note.summary) payload.summary = note.summary.slice(0, 2000);
    await setDoc(doc(db, 'users', uid, 'notes', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNote(uid: string, noteId: string, patch: Partial<NoteItem>): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) clean.title = patch.title.slice(0, 200);
    if (patch.content !== undefined) clean.content = patch.content.slice(0, 16000);
    if (patch.summary !== undefined) clean.summary = patch.summary.slice(0, 2000);
    if (patch.tags !== undefined) clean.tags = patch.tags.slice(0, 20);
    if (patch.pinned !== undefined) clean.pinned = Boolean(patch.pinned);
    await updateDoc(doc(db, 'users', uid, 'notes', noteId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNote(uid: string, noteId: string): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Goals ──
export async function listGoals(uid: string): Promise<GoalItem[]> {
  const path = `users/${uid}/goals`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GoalItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createGoal(uid: string, goal: Omit<GoalItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('goal');
  const path = `users/${uid}/goals/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: goal.title.slice(0, 200),
      description: goal.description.slice(0, 1500),
      category: (goal.category || 'Personal').slice(0, 64),
      status: goal.status,
      milestones: goal.milestones.slice(0, 30),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (goal.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate)) payload.targetDate = goal.targetDate;
    if (goal.coachAdvice) payload.coachAdvice = goal.coachAdvice.slice(0, 3000);
    await setDoc(doc(db, 'users', uid, 'goals', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGoal(uid: string, goalId: string, patch: Partial<GoalItem>): Promise<void> {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) clean.title = patch.title.slice(0, 200);
    if (patch.description !== undefined) clean.description = patch.description.slice(0, 1500);
    if (patch.category !== undefined) clean.category = patch.category.slice(0, 64);
    if (patch.targetDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(patch.targetDate)) clean.targetDate = patch.targetDate;
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.milestones !== undefined) clean.milestones = patch.milestones.slice(0, 30);
    if (patch.coachAdvice !== undefined) clean.coachAdvice = patch.coachAdvice.slice(0, 3000);
    await updateDoc(doc(db, 'users', uid, 'goals', goalId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGoal(uid: string, goalId: string): Promise<void> {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'goals', goalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Habits ──
export async function listHabits(uid: string): Promise<HabitItem[]> {
  const path = `users/${uid}/habits`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HabitItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createHabit(uid: string, habit: Omit<HabitItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('habit');
  const path = `users/${uid}/habits/${id}`;
  try {
    const payload: Record<string, unknown> = {
      name: habit.name.slice(0, 140),
      category: (habit.category || 'Wellness').slice(0, 64),
      frequency: habit.frequency,
      color: habit.color,
      completedDates: habit.completedDates.slice(-400),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (habit.reminderTime) payload.reminderTime = habit.reminderTime.slice(0, 16);
    await setDoc(doc(db, 'users', uid, 'habits', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateHabit(uid: string, habitId: string, patch: Partial<HabitItem>): Promise<void> {
  const path = `users/${uid}/habits/${habitId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) clean.name = patch.name.slice(0, 140);
    if (patch.category !== undefined) clean.category = patch.category.slice(0, 64);
    if (patch.frequency !== undefined) clean.frequency = patch.frequency;
    if (patch.reminderTime !== undefined) clean.reminderTime = patch.reminderTime.slice(0, 16);
    if (patch.color !== undefined) clean.color = patch.color;
    if (patch.completedDates !== undefined) clean.completedDates = patch.completedDates.slice(-400);
    await updateDoc(doc(db, 'users', uid, 'habits', habitId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHabit(uid: string, habitId: string): Promise<void> {
  const path = `users/${uid}/habits/${habitId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'habits', habitId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Focus Sessions ──
export async function listFocusSessions(uid: string): Promise<FocusSession[]> {
  const path = `users/${uid}/focusSessions`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(120)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FocusSession, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createFocusSession(
  uid: string,
  session: Omit<FocusSession, 'id' | 'createdAt'>
): Promise<string> {
  const id = safeId('focus');
  const path = `users/${uid}/focusSessions/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'focusSessions', id), {
      taskTitle: session.taskTitle.slice(0, 200),
      durationMinutes: Math.max(1, Math.min(480, Math.round(session.durationMinutes))),
      mode: session.mode,
      date: session.date,
      completedAt: session.completedAt.slice(0, 40),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ── Meetings ──
export async function listMeetings(uid: string): Promise<MeetingItem[]> {
  const path = `users/${uid}/meetings`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MeetingItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMeeting(
  uid: string,
  meeting: Omit<MeetingItem, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = safeId('meet');
  const path = `users/${uid}/meetings/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'meetings', id), {
      title: meeting.title.slice(0, 200),
      date: meeting.date,
      transcript: meeting.transcript.slice(0, 24000),
      summary: meeting.summary.slice(0, 4000),
      decisions: meeting.decisions.slice(0, 30),
      actionItems: meeting.actionItems.slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMeeting(uid: string, meetingId: string, patch: Partial<MeetingItem>): Promise<void> {
  const path = `users/${uid}/meetings/${meetingId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) clean.title = patch.title.slice(0, 200);
    if (patch.summary !== undefined) clean.summary = patch.summary.slice(0, 4000);
    if (patch.decisions !== undefined) clean.decisions = patch.decisions.slice(0, 30);
    if (patch.actionItems !== undefined) clean.actionItems = patch.actionItems.slice(0, 40);
    await updateDoc(doc(db, 'users', uid, 'meetings', meetingId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMeeting(uid: string, meetingId: string): Promise<void> {
  const path = `users/${uid}/meetings/${meetingId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'meetings', meetingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Research Sources ──
export async function listResearchSources(uid: string): Promise<ResearchSource[]> {
  const path = `users/${uid}/researchSources`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ResearchSource, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createResearchSource(
  uid: string,
  src: Omit<ResearchSource, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = safeId('src');
  const path = `users/${uid}/researchSources/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: src.title.slice(0, 240),
      collection: (src.collection || 'General').slice(0, 80),
      excerpt: (src.excerpt || '').slice(0, 2000),
      notes: (src.notes || '').slice(0, 4000),
      tags: src.tags.slice(0, 20),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (src.url) payload.url = src.url.slice(0, 1000);
    await setDoc(doc(db, 'users', uid, 'researchSources', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteResearchSource(uid: string, sourceId: string): Promise<void> {
  const path = `users/${uid}/researchSources/${sourceId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'researchSources', sourceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Workflows ──
export async function listWorkflows(uid: string): Promise<WorkflowItem[]> {
  const path = `users/${uid}/workflows`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('updatedAt', 'desc'), limit(40)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkflowItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkflow(
  uid: string,
  wf: Omit<WorkflowItem, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = safeId('wf');
  const path = `users/${uid}/workflows/${id}`;
  try {
    const payload: Record<string, unknown> = {
      name: wf.name.slice(0, 160),
      description: wf.description.slice(0, 600),
      enabled: Boolean(wf.enabled),
      requiresApproval: Boolean(wf.requiresApproval),
      steps: wf.steps.slice(0, 16),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (wf.recurrence) payload.recurrence = wf.recurrence;
    if (wf.nextRunDate) payload.nextRunDate = wf.nextRunDate;
    await setDoc(doc(db, 'users', uid, 'workflows', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkflow(uid: string, workflowId: string, patch: Partial<WorkflowItem>): Promise<void> {
  const path = `users/${uid}/workflows/${workflowId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) clean.name = patch.name.slice(0, 160);
    if (patch.description !== undefined) clean.description = patch.description.slice(0, 600);
    if (patch.enabled !== undefined) clean.enabled = Boolean(patch.enabled);
    if (patch.requiresApproval !== undefined) clean.requiresApproval = Boolean(patch.requiresApproval);
    if (patch.recurrence !== undefined) clean.recurrence = patch.recurrence;
    if (patch.nextRunDate !== undefined) clean.nextRunDate = patch.nextRunDate;
    if (patch.steps !== undefined) clean.steps = patch.steps.slice(0, 16);
    if (patch.lastRunOutput !== undefined) clean.lastRunOutput = patch.lastRunOutput.slice(0, 8000);
    if (patch.lastRunAt !== undefined) clean.lastRunAt = patch.lastRunAt.slice(0, 40);
    await updateDoc(doc(db, 'users', uid, 'workflows', workflowId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkflow(uid: string, workflowId: string): Promise<void> {
  const path = `users/${uid}/workflows/${workflowId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'workflows', workflowId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Personal Finance ──
export async function listFinanceTransactions(uid: string): Promise<FinanceTransaction[]> {
  const path = `users/${uid}/financeTransactions`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('date', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FinanceTransaction, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createFinanceTransaction(
  uid: string,
  tx: Omit<FinanceTransaction, 'id' | 'createdAt'>
): Promise<string> {
  const id = safeId('tx');
  const path = `users/${uid}/financeTransactions/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'financeTransactions', id), {
      type: tx.type,
      amount: Math.max(0, Math.min(100000000, Number(tx.amount))),
      category: tx.category.slice(0, 64),
      description: tx.description.slice(0, 240),
      date: tx.date,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteFinanceTransaction(uid: string, txId: string): Promise<void> {
  const path = `users/${uid}/financeTransactions/${txId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'financeTransactions', txId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listFinanceBudgets(uid: string): Promise<FinanceBudget[]> {
  const path = `users/${uid}/financeBudgets`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(40)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FinanceBudget, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertFinanceBudget(
  uid: string,
  category: string,
  monthlyLimit: number
): Promise<string> {
  const id = `b_${category.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 48)}`;
  const path = `users/${uid}/financeBudgets/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'financeBudgets', id), {
      category: category.slice(0, 64),
      monthlyLimit: Math.max(0, Math.min(100000000, Number(monthlyLimit))),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ── Daily Briefings ──
export async function listBriefings(uid: string): Promise<DailyBriefing[]> {
  const path = `users/${uid}/briefings`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(14)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DailyBriefing, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createBriefing(
  uid: string,
  b: Omit<DailyBriefing, 'id' | 'createdAt'>
): Promise<string> {
  const id = safeId('brief');
  const path = `users/${uid}/briefings/${id}`;
  try {
    const payload: Record<string, unknown> = {
      date: b.date,
      content: b.content.slice(0, 6000),
      createdAt: serverTimestamp(),
    };
    if (b.focusPriority) payload.focusPriority = b.focusPriority.slice(0, 240);
    await setDoc(doc(db, 'users', uid, 'briefings', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ── Smart Inbox ──
export async function listInboxItems(uid: string): Promise<InboxItem[]> {
  const path = `users/${uid}/inboxItems`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InboxItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createInboxItem(uid: string, item: Omit<InboxItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('inbox');
  const path = `users/${uid}/inboxItems/${id}`;
  try {
    const payload: Record<string, unknown> = {
      content: item.content.slice(0, 4000),
      source: item.source,
      status: item.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (item.suggestedCategory) payload.suggestedCategory = item.suggestedCategory.slice(0, 64);
    if (item.suggestedPriority) payload.suggestedPriority = item.suggestedPriority;
    if (item.suggestedAction) payload.suggestedAction = item.suggestedAction;
    if (item.summary) payload.summary = item.summary.slice(0, 600);
    await setDoc(doc(db, 'users', uid, 'inboxItems', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInboxItem(uid: string, itemId: string, patch: Partial<InboxItem>): Promise<void> {
  const path = `users/${uid}/inboxItems/${itemId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.suggestedCategory !== undefined) clean.suggestedCategory = patch.suggestedCategory.slice(0, 64);
    if (patch.suggestedPriority !== undefined) clean.suggestedPriority = patch.suggestedPriority;
    if (patch.suggestedAction !== undefined) clean.suggestedAction = patch.suggestedAction;
    if (patch.summary !== undefined) clean.summary = patch.summary.slice(0, 600);
    await updateDoc(doc(db, 'users', uid, 'inboxItems', itemId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInboxItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/inboxItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'inboxItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Project Workspace ──
export async function listProjects(uid: string): Promise<ProjectItem[]> {
  const path = `users/${uid}/projects`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProjectItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createProject(uid: string, p: Omit<ProjectItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('proj');
  const path = `users/${uid}/projects/${id}`;
  try {
    const payload: Record<string, unknown> = {
      name: p.name.slice(0, 160),
      description: p.description.slice(0, 1500),
      status: p.status,
      color: p.color,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (p.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(p.targetDate)) payload.targetDate = p.targetDate;
    if (p.aiSummary) payload.aiSummary = p.aiSummary.slice(0, 2000);
    if (p.milestones) payload.milestones = p.milestones.slice(0, 30);
    await setDoc(doc(db, 'users', uid, 'projects', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProject(uid: string, projectId: string, patch: Partial<ProjectItem>): Promise<void> {
  const path = `users/${uid}/projects/${projectId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.name !== undefined) clean.name = patch.name.slice(0, 160);
    if (patch.description !== undefined) clean.description = patch.description.slice(0, 1500);
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.color !== undefined) clean.color = patch.color;
    if (patch.targetDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(patch.targetDate)) clean.targetDate = patch.targetDate;
    if (patch.aiSummary !== undefined) clean.aiSummary = patch.aiSummary.slice(0, 2000);
    if (patch.milestones !== undefined) clean.milestones = patch.milestones.slice(0, 30);
    await updateDoc(doc(db, 'users', uid, 'projects', projectId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProject(uid: string, projectId: string): Promise<void> {
  const path = `users/${uid}/projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── AI Decision Journal ──
export async function listDecisions(uid: string): Promise<DecisionEntry[]> {
  const path = `users/${uid}/decisions`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(80)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DecisionEntry, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDecision(uid: string, d: Omit<DecisionEntry, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('dec');
  const path = `users/${uid}/decisions/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: d.title.slice(0, 200),
      context: d.context.slice(0, 3000),
      options: d.options.slice(0, 10).map((o) => o.slice(0, 200)),
      chosenOption: d.chosenOption.slice(0, 240),
      expectedOutcome: d.expectedOutcome.slice(0, 1500),
      confidence: Math.max(1, Math.min(100, Math.round(d.confidence))),
      status: d.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (d.reviewDate && /^\d{4}-\d{2}-\d{2}$/.test(d.reviewDate)) payload.reviewDate = d.reviewDate;
    if (d.actualOutcome) payload.actualOutcome = d.actualOutcome.slice(0, 1500);
    if (d.aiAnalysis) payload.aiAnalysis = d.aiAnalysis.slice(0, 4000);
    await setDoc(doc(db, 'users', uid, 'decisions', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDecision(uid: string, decisionId: string, patch: Partial<DecisionEntry>): Promise<void> {
  const path = `users/${uid}/decisions/${decisionId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.actualOutcome !== undefined) clean.actualOutcome = patch.actualOutcome.slice(0, 1500);
    if (patch.aiAnalysis !== undefined) clean.aiAnalysis = patch.aiAnalysis.slice(0, 4000);
    if (patch.confidence !== undefined) clean.confidence = Math.max(1, Math.min(100, Math.round(patch.confidence)));
    await updateDoc(doc(db, 'users', uid, 'decisions', decisionId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDecision(uid: string, decisionId: string): Promise<void> {
  const path = `users/${uid}/decisions/${decisionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'decisions', decisionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Time Tracker ──
export async function listTimeLogs(uid: string): Promise<TimeLogEntry[]> {
  const path = `users/${uid}/timeLogs`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('date', 'desc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TimeLogEntry, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTimeLog(uid: string, entry: Omit<TimeLogEntry, 'id' | 'createdAt'>): Promise<string> {
  const id = safeId('tlog');
  const path = `users/${uid}/timeLogs/${id}`;
  try {
    const payload: Record<string, unknown> = {
      label: entry.label.slice(0, 200),
      category: (entry.category || 'General').slice(0, 64),
      durationMinutes: Math.max(1, Math.min(1440, Math.round(entry.durationMinutes))),
      date: entry.date,
      billable: Boolean(entry.billable),
      createdAt: serverTimestamp(),
    };
    if (entry.projectId) payload.projectId = entry.projectId.slice(0, 128);
    await setDoc(doc(db, 'users', uid, 'timeLogs', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTimeLog(uid: string, logId: string): Promise<void> {
  const path = `users/${uid}/timeLogs/${logId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'timeLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Personal Templates ──
export async function listTemplates(uid: string): Promise<TemplateItem[]> {
  const path = `users/${uid}/templates`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TemplateItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTemplate(uid: string, t: Omit<TemplateItem, 'id' | 'createdAt'>): Promise<string> {
  const id = safeId('tpl');
  const path = `users/${uid}/templates/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'templates', id), {
      name: t.name.slice(0, 160),
      kind: t.kind,
      category: (t.category || 'General').slice(0, 64),
      content: t.content.slice(0, 4000),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTemplate(uid: string, tplId: string): Promise<void> {
  const path = `users/${uid}/templates/${tplId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'templates', tplId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Weekly AI Reviews ──
export async function listWeeklyReviews(uid: string): Promise<WeeklyReviewItem[]> {
  const path = `users/${uid}/weeklyReviews`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(24)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WeeklyReviewItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWeeklyReview(uid: string, r: Omit<WeeklyReviewItem, 'id' | 'createdAt'>): Promise<string> {
  const id = safeId('rev');
  const path = `users/${uid}/weeklyReviews/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'weeklyReviews', id), {
      weekStart: r.weekStart,
      weekEnd: r.weekEnd,
      content: r.content.slice(0, 8000),
      metricsSummary: r.metricsSummary.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ── Agent Marketplace ──
export async function listMarketplaceAgents(uid: string): Promise<MarketplaceAgent[]> {
  const path = `users/${uid}/marketplaceAgents`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(40)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MarketplaceAgent, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function installMarketplaceAgent(
  uid: string,
  agent: Omit<MarketplaceAgent, 'id' | 'createdAt'>
): Promise<string> {
  const id = `mp_${agent.slug.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 64)}`;
  const path = `users/${uid}/marketplaceAgents/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'marketplaceAgents', id), {
      slug: agent.slug.slice(0, 64),
      name: agent.name.slice(0, 120),
      role: agent.role.slice(0, 120),
      description: agent.description.slice(0, 500),
      systemPrompt: agent.systemPrompt.slice(0, 2000),
      category: agent.category.slice(0, 64),
      installed: true,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMarketplaceAgent(
  uid: string,
  id: string,
  patch: Partial<Pick<MarketplaceAgent, 'name' | 'role' | 'description' | 'systemPrompt' | 'category'>>
): Promise<void> {
  const path = `users/${uid}/marketplaceAgents/${id}`;
  try {
    const clean: Record<string, unknown> = {};
    if (patch.name !== undefined) clean.name = patch.name.slice(0, 120);
    if (patch.role !== undefined) clean.role = patch.role.slice(0, 120);
    if (patch.description !== undefined) clean.description = patch.description.slice(0, 500);
    if (patch.systemPrompt !== undefined) clean.systemPrompt = patch.systemPrompt.slice(0, 2000);
    if (patch.category !== undefined) clean.category = patch.category.slice(0, 64);
    await updateDoc(doc(db, 'users', uid, 'marketplaceAgents', id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMarketplaceAgent(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/marketplaceAgents/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'marketplaceAgents', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

