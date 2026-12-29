import type {
  AppRoute,
  DocumentRecord,
  GoalItem,
  MeetingItem,
  MemoryItem,
  NoteItem,
  ResearchSource,
  TaskItem,
} from '../types/lifeos';

export type GraphNodeKind = 'document' | 'task' | 'note' | 'memory' | 'goal' | 'meeting' | 'source';

export interface GraphNode {
  id: string;
  label: string;
  kind: GraphNodeKind;
  route: AppRoute;
  summary: string;
  tokens: string[];
  x: number;
  y: number;
  degree: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  weight: number;
  sharedTerms: string[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'your', 'about', 'have', 'will',
  'when', 'what', 'which', 'were', 'been', 'also', 'more', 'some', 'than', 'them', 'then', 'only',
  'just', 'like', 'make', 'need', 'task', 'note', 'plan', 'notes', 'file', 'document', 'pdf', 'docx',
  'txt', 'new', 'using', 'used', 'work', 'study', 'review', 'complete', 'add', 'create', 'update',
]);

export function tokenizeText(input: string): string[] {
  const words = input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return Array.from(new Set(words)).slice(0, 24);
}

export function buildKnowledgeGraph(input: {
  documents: DocumentRecord[];
  tasks: TaskItem[];
  notes: NoteItem[];
  memories: MemoryItem[];
  goals: GoalItem[];
  meetings: MeetingItem[];
  researchSources: ResearchSource[];
}): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const raw: Array<Omit<GraphNode, 'x' | 'y' | 'degree'>> = [];

  input.documents.slice(0, 12).forEach((d) =>
    raw.push({
      id: `doc:${d.id}`,
      label: d.name.slice(0, 32),
      kind: 'document',
      route: 'documents',
      summary: d.summary || `${d.pageCount} pages indexed`,
      tokens: tokenizeText(`${d.name} ${d.summary}`),
    })
  );
  input.notes.slice(0, 14).forEach((n) =>
    raw.push({
      id: `note:${n.id}`,
      label: n.title.slice(0, 32),
      kind: 'note',
      route: 'notes',
      summary: (n.summary || n.content).slice(0, 160),
      tokens: tokenizeText(`${n.title} ${n.tags.join(' ')} ${n.summary || ''} ${n.content.slice(0, 300)}`),
    })
  );
  input.tasks.slice(0, 16).forEach((t) =>
    raw.push({
      id: `task:${t.id}`,
      label: t.title.slice(0, 32),
      kind: 'task',
      route: 'tasks',
      summary: `${t.category} · ${t.priority} · ${t.status.replace('_', ' ')}`,
      tokens: tokenizeText(`${t.title} ${t.category} ${t.description}`),
    })
  );
  input.memories.filter((m) => m.active).slice(0, 12).forEach((m) =>
    raw.push({
      id: `mem:${m.id}`,
      label: m.content.slice(0, 28) + (m.content.length > 28 ? '…' : ''),
      kind: 'memory',
      route: 'memory',
      summary: m.content.slice(0, 160),
      tokens: tokenizeText(`${m.category} ${m.content}`),
    })
  );
  input.goals.slice(0, 10).forEach((g) =>
    raw.push({
      id: `goal:${g.id}`,
      label: g.title.slice(0, 32),
      kind: 'goal',
      route: 'goals',
      summary: `${g.category} · ${g.description.slice(0, 120)}`,
      tokens: tokenizeText(`${g.title} ${g.category} ${g.description}`),
    })
  );
  input.meetings.slice(0, 8).forEach((m) =>
    raw.push({
      id: `meet:${m.id}`,
      label: m.title.slice(0, 32),
      kind: 'meeting',
      route: 'meetings',
      summary: m.summary.slice(0, 160),
      tokens: tokenizeText(`${m.title} ${m.summary}`),
    })
  );
  input.researchSources.slice(0, 10).forEach((r) =>
    raw.push({
      id: `src:${r.id}`,
      label: r.title.slice(0, 32),
      kind: 'source',
      route: 'research',
      summary: `${r.collection} · ${r.excerpt.slice(0, 120)}`,
      tokens: tokenizeText(`${r.title} ${r.collection} ${r.tags.join(' ')} ${r.excerpt}`),
    })
  );

  // Build weighted edges from shared semantic keywords
  const edges: GraphEdge[] = [];
  const degreeMap = new Map<string, number>();

  for (let i = 0; i < raw.length; i++) {
    const aSet = new Set(raw[i].tokens);
    if (aSet.size === 0) continue;
    for (let j = i + 1; j < raw.length; j++) {
      const shared = raw[j].tokens.filter((t) => aSet.has(t));
      if (shared.length > 0) {
        edges.push({
          source: raw[i].id,
          target: raw[j].id,
          weight: shared.length,
          sharedTerms: shared.slice(0, 4),
        });
        degreeMap.set(raw[i].id, (degreeMap.get(raw[i].id) ?? 0) + 1);
        degreeMap.set(raw[j].id, (degreeMap.get(raw[j].id) ?? 0) + 1);
      }
    }
  }

  // Keep strongest edges for visual clarity
  edges.sort((a, b) => b.weight - a.weight);
  const keptEdges = edges.slice(0, 90);

  // Deterministic concentric ring layout grouped by node kind
  const kindOrder: GraphNodeKind[] = ['goal', 'document', 'note', 'source', 'meeting', 'task', 'memory'];
  const groups = new Map<GraphNodeKind, typeof raw>();
  for (const k of kindOrder) groups.set(k, []);
  raw.forEach((n) => groups.get(n.kind)?.push(n));

  const ordered = kindOrder.flatMap((k) => groups.get(k) ?? []);
  const cx = 460;
  const cy = 290;
  const total = Math.max(1, ordered.length);

  const nodes: GraphNode[] = ordered.map((item, idx) => {
    const angle = (idx / total) * Math.PI * 2 - Math.PI / 2;
    const degree = degreeMap.get(item.id) ?? 0;
    const ringRadius = item.kind === 'goal' || item.kind === 'document' ? 145 : degree > 1 ? 210 : 250;
    const rx = ringRadius * 1.38;
    const ry = ringRadius * 0.92;
    return {
      ...item,
      x: Math.round(cx + Math.cos(angle) * rx),
      y: Math.round(cy + Math.sin(angle) * ry),
      degree,
    };
  });

  return { nodes, edges: keptEdges };
}
