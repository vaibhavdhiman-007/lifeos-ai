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
import type { DebateRecord, GameChallenge } from '../types/lifeos';

function safeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

// ── AI Debate Room ──
export async function listDebates(uid: string): Promise<DebateRecord[]> {
  const path = `users/${uid}/debates`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(40)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DebateRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDebate(
  uid: string,
  debate: Omit<DebateRecord, 'id' | 'createdAt'>
): Promise<string> {
  const id = safeId('deb');
  const path = `users/${uid}/debates/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'debates', id), {
      topic: debate.topic.slice(0, 300),
      context: debate.context.slice(0, 2000),
      agentAName: debate.agentAName.slice(0, 64),
      agentAStance: debate.agentAStance.slice(0, 240),
      agentBName: debate.agentBName.slice(0, 64),
      agentBStance: debate.agentBStance.slice(0, 240),
      rounds: debate.rounds.slice(0, 4).map((r) => ({
        round: Number(r.round),
        agentAArgument: String(r.agentAArgument || '').slice(0, 2500),
        agentBArgument: String(r.agentBArgument || '').slice(0, 2500),
      })),
      synthesis: {
        verdict: String(debate.synthesis.verdict || '').slice(0, 1000),
        consensus: debate.synthesis.consensus.slice(0, 10).map((s) => String(s).slice(0, 400)),
        tradeoffs: debate.synthesis.tradeoffs.slice(0, 10).map((s) => String(s).slice(0, 400)),
        risks: debate.synthesis.risks.slice(0, 10).map((s) => String(s).slice(0, 400)),
        recommendation: String(debate.synthesis.recommendation || '').slice(0, 1500),
        confidence: Math.max(1, Math.min(100, Math.round(debate.synthesis.confidence || 70))),
      },
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDebate(uid: string, debateId: string): Promise<void> {
  const path = `users/${uid}/debates/${debateId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'debates', debateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ── LifeOS Game Mode Challenges / Side Quests ──
export async function listGameChallenges(uid: string): Promise<GameChallenge[]> {
  const path = `users/${uid}/gameChallenges`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(60)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GameChallenge, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createGameChallenge(
  uid: string,
  ch: Omit<GameChallenge, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = safeId('gch');
  const path = `users/${uid}/gameChallenges/${id}`;
  try {
    const payload: Record<string, unknown> = {
      title: ch.title.slice(0, 180),
      category: ch.category,
      difficulty: ch.difficulty,
      xpReward: Math.max(10, Math.min(1000, Math.round(ch.xpReward))),
      completed: Boolean(ch.completed),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (ch.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(ch.dueDate)) payload.dueDate = ch.dueDate;
    if (ch.completedAt) payload.completedAt = ch.completedAt.slice(0, 40);
    await setDoc(doc(db, 'users', uid, 'gameChallenges', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGameChallenge(
  uid: string,
  challengeId: string,
  patch: Partial<Pick<GameChallenge, 'completed' | 'completedAt' | 'title'>>
): Promise<void> {
  const path = `users/${uid}/gameChallenges/${challengeId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) clean.title = patch.title.slice(0, 180);
    if (patch.completed !== undefined) clean.completed = Boolean(patch.completed);
    if (patch.completedAt !== undefined) clean.completedAt = patch.completedAt.slice(0, 40);
    await updateDoc(doc(db, 'users', uid, 'gameChallenges', challengeId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGameChallenge(uid: string, challengeId: string): Promise<void> {
  const path = `users/${uid}/gameChallenges/${challengeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'gameChallenges', challengeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
