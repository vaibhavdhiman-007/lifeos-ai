import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { AGENT_DEFINITIONS } from '../utils/agents';
import type {
  AgentConfig,
  AgentRun,
  ApprovalItem,
  CalendarEvent,
  Conversation,
  DocumentChunk,
  DocumentRecord,
  IntegrationItem,
  LearningItem,
  MemoryItem,
  Message,
  NotificationItem,
  Profile,
  TaskItem,
} from '../types/lifeos';

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function ensureUserProfileAndDefaults(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}): Promise<Profile> {
  const profilePath = `users/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      return snap.data() as Profile;
    }

    const newProfile: Record<string, unknown> = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'LifeOS User').slice(0, 120),
      email: (user.email || '').slice(0, 254),
      theme: 'dark',
      aiModel: 'gemini-helium',
      responseStyle: 'balanced',
      memoryEnabled: true,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      dailyFocusGoal: 240,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      newProfile.photoURL = user.photoURL.slice(0, 1000);
    }

    await setDoc(doc(db, 'users', user.uid), newProfile);

    // Initialize default agent configurations & integrations once
    const batch = writeBatch(db);
    for (const agent of AGENT_DEFINITIONS) {
      batch.set(doc(db, 'users', user.uid, 'agents', agent.key), {
        key: agent.key,
        name: agent.name,
        description: agent.description,
        enabled: true,
        maxRetries: agent.defaultMaxRetries,
        requiresApproval: agent.defaultRequiresApproval,
        updatedAt: serverTimestamp(),
      });
    }

    const defaultIntegrations = [
      {
        id: 'google_search',
        provider: 'google_search',
        name: 'Google Search Grounding',
        description: 'Live web citations inside the Research Agent.',
        status: 'connected',
      },
      {
        id: 'qdrant_vectors',
        provider: 'qdrant_vectors',
        name: 'Vector Index (RAG)',
        description: 'Semantic retrieval backed by Gemini embeddings and optional Qdrant.',
        status: 'connected',
      },
      {
        id: 'google_calendar',
        provider: 'google_calendar',
        name: 'Google Calendar Sync',
        description: 'Sync smart calendar blocks with your external calendar.',
        status: 'disconnected',
      },
      {
        id: 'google_drive',
        provider: 'google_drive',
        name: 'Google Drive Import',
        description: 'Import PDFs and Docs directly into Document Intelligence.',
        status: 'disconnected',
      },
    ];
    for (const integ of defaultIntegrations) {
      batch.set(doc(db, 'users', user.uid, 'integrations', integ.id), {
        provider: integ.provider,
        name: integ.name,
        description: integ.description,
        status: integ.status,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'users', user.uid, 'notifications', safeId('notif')), {
      title: 'Welcome to LifeOS AI',
      message: 'Your personal workspace is ready. Upload a document, add a task, or start a chat.',
      type: 'info',
      read: false,
      link: 'dashboard',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return (await getDoc(doc(db, 'users', user.uid))).data() as Profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function updateUserProfile(uid: string, patch: Partial<Profile>): Promise<void> {
  const path = `users/${uid}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const allowed: Array<keyof Profile> = [
      'displayName',
      'photoURL',
      'bio',
      'theme',
      'accentPreset',
      'aiModel',
      'responseStyle',
      'memoryEnabled',
      'timezone',
      'dailyFocusGoal',
      'dashboardLayout',
      'hiddenWidgets',
    ];
    for (const key of allowed) {
      if (patch[key] !== undefined) clean[key] = patch[key];
    }
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ── Tasks CRUD ──
export async function listTasks(uid: string): Promise<TaskItem[]> {
  const path = `users/${uid}/tasks`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TaskItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTask(uid: string, task: Omit<TaskItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('task');
  const path = `users/${uid}/tasks/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: task.title.slice(0, 200),
      description: (task.description || '').slice(0, 1500),
      status: task.status,
      priority: task.priority,
      category: (task.category || 'General').slice(0, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (task.dueDate) payload.dueDate = task.dueDate.slice(0, 32);
    if (typeof task.focusMinutes === 'number') payload.focusMinutes = task.focusMinutes;
    if (task.source) payload.source = task.source.slice(0, 64);
    if (task.projectId) payload.projectId = task.projectId.slice(0, 128);
    if (typeof task.urgent === 'boolean') payload.urgent = task.urgent;
    if (typeof task.important === 'boolean') payload.important = task.important;
    await setDoc(doc(db, 'users', uid, 'tasks', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTask(uid: string, taskId: string, patch: Partial<TaskItem>): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const allowed: Array<keyof TaskItem> = ['title', 'description', 'status', 'priority', 'dueDate', 'category', 'focusMinutes', 'source', 'projectId', 'urgent', 'important'];
    for (const k of allowed) {
      if (patch[k] !== undefined) clean[k] = patch[k];
    }
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTask(uid: string, taskId: string): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Calendar Events CRUD ──
export async function listEvents(uid: string): Promise<CalendarEvent[]> {
  const path = `users/${uid}/events`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('date', 'asc'), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CalendarEvent, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createEvent(uid: string, evt: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('evt');
  const path = `users/${uid}/events/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: evt.title.slice(0, 200),
      date: evt.date,
      startTime: evt.startTime.slice(0, 16),
      endTime: evt.endTime.slice(0, 16),
      color: evt.color,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (evt.description) payload.description = evt.description.slice(0, 1000);
    if (evt.location) payload.location = evt.location.slice(0, 200);
    await setDoc(doc(db, 'users', uid, 'events', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEvent(uid: string, eventId: string, patch: Partial<CalendarEvent>): Promise<void> {
  const path = `users/${uid}/events/${eventId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const allowed: Array<keyof CalendarEvent> = ['title', 'description', 'date', 'startTime', 'endTime', 'color', 'location'];
    for (const k of allowed) {
      if (patch[k] !== undefined) clean[k] = patch[k];
    }
    await updateDoc(doc(db, 'users', uid, 'events', eventId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEvent(uid: string, eventId: string): Promise<void> {
  const path = `users/${uid}/events/${eventId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'events', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Memories CRUD ──
export async function listMemories(uid: string): Promise<MemoryItem[]> {
  const path = `users/${uid}/memories`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemoryItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMemory(uid: string, mem: Omit<MemoryItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const id = safeId('mem');
  const path = `users/${uid}/memories/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'memories', id), {
      content: mem.content.slice(0, 1000),
      category: mem.category,
      importance: Math.max(1, Math.min(5, Math.round(mem.importance))),
      source: mem.source.slice(0, 120),
      active: mem.active,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemory(uid: string, memId: string, patch: Partial<MemoryItem>): Promise<void> {
  const path = `users/${uid}/memories/${memId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const allowed: Array<keyof MemoryItem> = ['content', 'category', 'importance', 'source', 'active'];
    for (const k of allowed) {
      if (patch[k] !== undefined) clean[k] = patch[k];
    }
    await updateDoc(doc(db, 'users', uid, 'memories', memId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemory(uid: string, memId: string): Promise<void> {
  const path = `users/${uid}/memories/${memId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', memId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Conversations & Messages ──
export async function listConversations(uid: string): Promise<Conversation[]> {
  const path = `users/${uid}/conversations`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('updatedAt', 'desc'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createConversation(
  uid: string,
  title: string,
  model: string,
  documentId?: string,
  documentName?: string
): Promise<string> {
  const id = safeId('conv');
  const path = `users/${uid}/conversations/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: title.slice(0, 200) || 'New Conversation',
      model: model.slice(0, 64),
      lastMessagePreview: '',
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (documentId) payload.documentId = documentId;
    if (documentName) payload.documentName = documentName.slice(0, 255);
    await setDoc(doc(db, 'users', uid, 'conversations', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteConversation(uid: string, convId: string): Promise<void> {
  const path = `users/${uid}/conversations/${convId}`;
  try {
    const msgs = await getDocs(query(collection(db, path, 'messages'), limit(200)));
    const batch = writeBatch(db);
    msgs.forEach((m) => batch.delete(m.ref));
    batch.delete(doc(db, 'users', uid, 'conversations', convId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listMessages(uid: string, convId: string): Promise<Message[]> {
  const path = `users/${uid}/conversations/${convId}/messages`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'asc'), limit(150)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Message, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addMessage(
  uid: string,
  convId: string,
  msg: Omit<Message, 'id' | 'createdAt'>,
  newMessageCount: number,
  maybeTitle?: string
): Promise<string> {
  const id = safeId('msg');
  const path = `users/${uid}/conversations/${convId}/messages/${id}`;
  try {
    const payload: Record<string, unknown> = {
      role: msg.role,
      content: msg.content.slice(0, 24000),
      createdAt: serverTimestamp(),
    };
    if (msg.citations && msg.citations.length > 0) payload.citations = msg.citations.slice(0, 20);
    if (msg.suggestedActions && msg.suggestedActions.length > 0) {
      payload.suggestedActions = msg.suggestedActions.slice(0, 20);
    }
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'conversations', convId, 'messages', id), payload);
    const convPatch: Record<string, unknown> = {
      lastMessagePreview: msg.content.replace(/\s+/g, ' ').slice(0, 200),
      messageCount: newMessageCount,
      updatedAt: serverTimestamp(),
    };
    if (maybeTitle) convPatch.title = maybeTitle.slice(0, 120);
    batch.update(doc(db, 'users', uid, 'conversations', convId), convPatch);
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ── Documents & Vector Chunks ──
export async function listDocuments(uid: string): Promise<DocumentRecord[]> {
  const path = `users/${uid}/documents`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(80)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DocumentRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDocumentChunks(uid: string, documentId?: string): Promise<DocumentChunk[]> {
  const path = `users/${uid}/documentChunks`;
  try {
    const q = documentId
      ? query(collection(db, path), where('documentId', '==', documentId), limit(100))
      : query(collection(db, path), limit(180));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DocumentChunk, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveIndexedDocument(
  uid: string,
  payload: {
    documentId: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    pageCount: number;
    summary: string;
    vectorBackend: 'qdrant' | 'firestore';
    chunks: Array<{ chunkIndex: number; pageNumber: number; text: string; embedding: number[] }>;
  }
): Promise<void> {
  const docPath = `users/${uid}/documents/${payload.documentId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'documents', payload.documentId), {
      name: payload.name.slice(0, 255),
      mimeType: payload.mimeType.slice(0, 120),
      sizeBytes: payload.sizeBytes,
      chunkCount: payload.chunks.length,
      pageCount: Math.max(1, payload.pageCount),
      summary: payload.summary.slice(0, 2000),
      status: 'indexed',
      vectorBackend: payload.vectorBackend,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const chunk of payload.chunks) {
      const chunkId = `${payload.documentId}_c${chunk.chunkIndex}`;
      batch.set(doc(db, 'users', uid, 'documentChunks', chunkId), {
        documentId: payload.documentId,
        documentName: payload.name.slice(0, 255),
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber,
        text: chunk.text.slice(0, 4000),
        embedding: chunk.embedding.slice(0, 512),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteDocumentAndChunks(uid: string, documentId: string): Promise<void> {
  const path = `users/${uid}/documents/${documentId}`;
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'users', uid, 'documentChunks'), where('documentId', '==', documentId), limit(200))
    );
    const batch = writeBatch(db);
    chunksSnap.forEach((c) => batch.delete(c.ref));
    batch.delete(doc(db, 'users', uid, 'documents', documentId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Agents, Runs & Human Approvals ──
export async function listAgents(uid: string): Promise<AgentConfig[]> {
  const path = `users/${uid}/agents`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(10)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgentConfig, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateAgentConfig(
  uid: string,
  agentId: string,
  patch: Partial<Pick<AgentConfig, 'enabled' | 'maxRetries' | 'requiresApproval'>>
): Promise<void> {
  const path = `users/${uid}/agents/${agentId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'agents', agentId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listAgentRuns(uid: string): Promise<AgentRun[]> {
  const path = `users/${uid}/agentRuns`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(30)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgentRun, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAgentRun(
  uid: string,
  run: Omit<AgentRun, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = safeId('run');
  const path = `users/${uid}/agentRuns/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'agentRuns', id), {
      agentKey: run.agentKey,
      goal: run.goal.slice(0, 1000),
      status: run.status,
      steps: run.steps.slice(0, 50),
      output: run.output.slice(0, 12000),
      retryCount: run.retryCount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAgentRunStatus(
  uid: string,
  runId: string,
  status: AgentRun['status']
): Promise<void> {
  const path = `users/${uid}/agentRuns/${runId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'agentRuns', runId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listApprovals(uid: string): Promise<ApprovalItem[]> {
  const path = `users/${uid}/approvals`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ApprovalItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createApproval(
  uid: string,
  item: Omit<ApprovalItem, 'id' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = safeId('appr');
  const path = `users/${uid}/approvals/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'approvals', id), {
      runId: item.runId.slice(0, 128),
      agentKey: item.agentKey,
      actionType: item.actionType,
      title: item.title.slice(0, 200),
      description: item.description.slice(0, 1000),
      payload: item.payload,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveApproval(
  uid: string,
  approvalId: string,
  status: 'approved' | 'rejected'
): Promise<void> {
  const path = `users/${uid}/approvals/${approvalId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'approvals', approvalId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ── Notifications, Integrations & Learning Items ──
export async function listNotifications(uid: string): Promise<NotificationItem[]> {
  const path = `users/${uid}/notifications`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(30)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNotification(
  uid: string,
  notif: Omit<NotificationItem, 'id' | 'read' | 'createdAt'>
): Promise<string> {
  const id = safeId('notif');
  const path = `users/${uid}/notifications/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: notif.title.slice(0, 160),
      message: notif.message.slice(0, 500),
      type: notif.type,
      read: false,
      createdAt: serverTimestamp(),
    };
    if (notif.link) payload.link = notif.link.slice(0, 120);
    await setDoc(doc(db, 'users', uid, 'notifications', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(uid: string, notifId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(uid: string, notifIds: string[]): Promise<void> {
  if (notifIds.length === 0) return;
  const path = `users/${uid}/notifications`;
  try {
    const batch = writeBatch(db);
    notifIds.slice(0, 50).forEach((id) => {
      batch.update(doc(db, 'users', uid, 'notifications', id), { read: true });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotification(uid: string, notifId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notifId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notifications', notifId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listIntegrations(uid: string): Promise<IntegrationItem[]> {
  const path = `users/${uid}/integrations`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(20)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<IntegrationItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleIntegration(
  uid: string,
  integrationId: string,
  status: 'connected' | 'disconnected'
): Promise<void> {
  const path = `users/${uid}/integrations/${integrationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'integrations', integrationId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listLearningItems(uid: string): Promise<LearningItem[]> {
  const path = `users/${uid}/learningItems`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(40)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LearningItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveLearningItem(
  uid: string,
  item: Omit<LearningItem, 'id' | 'createdAt'>
): Promise<string> {
  const id = safeId('learn');
  const path = `users/${uid}/learningItems/${id}`;
  try {
    const payload: Record<string, unknown> = {
      kind: item.kind,
      title: item.title.slice(0, 200),
      content: item.content,
      createdAt: serverTimestamp(),
    };
    if (item.sourceDocName) payload.sourceDocName = item.sourceDocName.slice(0, 255);
    if (item.style) payload.style = item.style.slice(0, 64);
    await setDoc(doc(db, 'users', uid, 'learningItems', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLearningItemContent(
  uid: string,
  itemId: string,
  content: Record<string, unknown>
): Promise<void> {
  const path = `users/${uid}/learningItems/${itemId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'learningItems', itemId), { content });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLearningItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/learningItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'learningItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── Account Data Export & Deletion ──
export async function exportAllUserData(uid: string): Promise<Record<string, unknown>> {
  const [profileSnap, tasks, events, memories, documents, conversations, agentRuns, approvals, learningItems] =
    await Promise.all([
      getDoc(doc(db, 'users', uid)),
      listTasks(uid),
      listEvents(uid),
      listMemories(uid),
      listDocuments(uid),
      listConversations(uid),
      listAgentRuns(uid),
      listApprovals(uid),
      listLearningItems(uid),
    ]);

  return {
    exportedAt: new Date().toISOString(),
    profile: profileSnap.exists() ? profileSnap.data() : null,
    tasks,
    events,
    memories,
    documents,
    conversations,
    agentRuns,
    approvals,
    learningItems,
  };
}

export async function wipeAllUserData(uid: string): Promise<void> {
  const subcollections = [
    'tasks',
    'events',
    'memories',
    'documents',
    'documentChunks',
    'agents',
    'agentRuns',
    'approvals',
    'notifications',
    'integrations',
    'learningItems',
    'notes',
    'goals',
    'habits',
    'focusSessions',
    'meetings',
    'researchSources',
    'workflows',
    'financeTransactions',
    'financeBudgets',
    'briefings',
    'inboxItems',
    'projects',
    'decisions',
    'timeLogs',
    'templates',
    'weeklyReviews',
    'marketplaceAgents',
  ];

  const convs = await listConversations(uid);
  for (const c of convs) {
    await deleteConversation(uid, c.id);
  }

  for (const col of subcollections) {
    const snap = await getDocs(query(collection(db, 'users', uid, col), limit(250)));
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await deleteDoc(doc(db, 'users', uid));
}
