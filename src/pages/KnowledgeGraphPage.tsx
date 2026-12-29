import React, { useMemo, useState } from 'react';
import { ArrowRight, Network, Search, Sparkles } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, PageHeader } from '../components/GlassUI';
import { buildKnowledgeGraph, type GraphNode, type GraphNodeKind } from '../utils/knowledgeGraph';

const KIND_COLOR: Record<GraphNodeKind, string> = {
  document: '#22d3ee',
  task: '#8b5cf6',
  note: '#f59e0b',
  memory: '#a78bfa',
  goal: '#10b981',
  meeting: '#f43f5e',
  source: '#3b82f6',
};

const ALL_KINDS: Array<GraphNodeKind | 'all'> = [
  'all',
  'document',
  'note',
  'task',
  'memory',
  'goal',
  'meeting',
  'source',
];

export const KnowledgeGraphPage: React.FC = () => {
  const { documents, tasks, notes, memories, goals, meetings, researchSources, setRoute } = useApp();
  const [filter, setFilter] = useState<GraphNodeKind | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const graph = useMemo(
    () =>
      buildKnowledgeGraph({
        documents,
        tasks,
        notes,
        memories,
        goals,
        meetings,
        researchSources,
      }),
    [documents, tasks, notes, memories, goals, meetings, researchSources]
  );

  const visibleNodes = useMemo(
    () => (filter === 'all' ? graph.nodes : graph.nodes.filter((n) => n.kind === filter)),
    [graph.nodes, filter]
  );

  const visibleSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const matchedIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const node of visibleNodes) {
      if (
        node.label.toLowerCase().includes(q) ||
        node.summary.toLowerCase().includes(q) ||
        node.kind.toLowerCase().includes(q)
      ) {
        set.add(node.id);
      }
    }
    return set;
  }, [query, visibleNodes]);

  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => visibleSet.has(e.source) && visibleSet.has(e.target)),
    [graph.edges, visibleSet]
  );

  const topHubs = useMemo(
    () => [...graph.nodes].sort((a, b) => b.degree - a.degree).filter((n) => n.degree > 0).slice(0, 4),
    [graph.nodes]
  );

  const orphanCount = useMemo(
    () => graph.nodes.filter((n) => n.degree === 0).length,
    [graph.nodes]
  );

  const selectedNode: GraphNode | null = selectedId ? nodeMap.get(selectedId) || null : null;
  const connected = useMemo(() => {
    if (!selectedNode) return [];
    const out: Array<{ node: GraphNode; terms: string[] }> = [];
    for (const e of graph.edges) {
      if (e.source === selectedNode.id && nodeMap.has(e.target)) {
        out.push({ node: nodeMap.get(e.target)!, terms: e.sharedTerms });
      } else if (e.target === selectedNode.id && nodeMap.has(e.source)) {
        out.push({ node: nodeMap.get(e.source)!, terms: e.sharedTerms });
      }
    }
    return out.slice(0, 10);
  }, [selectedNode, graph.edges, nodeMap]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Second Brain & Knowledge Graph"
        subtitle="Search concepts semantically across documents, notes, tasks, memories, goals, meetings, and research sources."
      />

      {/* Search & Second Brain Insights */}
      <div className="grid lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-6 os-card p-3 flex items-center gap-2.5">
          <Search className="w-4 h-4 text-cyan-400 shrink-0 ml-1" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter concepts, documents, notes, or memories..."
            aria-label="Search knowledge graph"
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {matchedIds && (
            <span className="text-xs font-mono text-cyan-400 shrink-0 pr-1">
              {matchedIds.size} match{matchedIds.size === 1 ? '' : 'es'}
            </span>
          )}
        </div>

        <div className="lg:col-span-6 os-card p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
            <span className="text-secondary">
              <strong className="font-mono text-[var(--text-primary)]">{graph.nodes.length}</strong> nodes ·{' '}
              <strong className="font-mono text-[var(--text-primary)]">{graph.edges.length}</strong> connections ·{' '}
              <strong className="font-mono text-[var(--text-primary)]">{orphanCount}</strong> unlinked
            </span>
          </div>
          {topHubs.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted">Hubs:</span>
              {topHubs.slice(0, 2).map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setSelectedId(h.id)}
                  className="px-2 py-0.5 rounded-lg bg-white/8 hover:bg-white/15 text-cyan-500 dark:text-cyan-300 truncate max-w-[130px] cursor-pointer"
                >
                  {h.label} ({h.degree})
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {ALL_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer transition-all inline-flex items-center gap-1.5 ${
              filter === k ? 'os-nav-active' : 'os-subpanel text-secondary hover:border-white/25'
            }`}
          >
            {k !== 'all' && (
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: KIND_COLOR[k] }}
                aria-hidden="true"
              />
            )}
            {k}
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-8 os-card p-3 sm:p-4 overflow-hidden">
          {visibleNodes.length === 0 ? (
            <EmptyGlassState
              icon={Network}
              title="Your Second Brain is waiting to grow"
              description="Upload documents, write smart notes, or create tasks and goals to visualize how ideas connect."
            />
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 920 580"
                className="w-full min-w-[600px] h-[440px] sm:h-[500px]"
                role="img"
                aria-label="Personal knowledge graph"
              >
                {visibleEdges.map((edge, idx) => {
                  const a = nodeMap.get(edge.source);
                  const b = nodeMap.get(edge.target);
                  if (!a || !b) return null;
                  const highlighted =
                    selectedId && (edge.source === selectedId || edge.target === selectedId);
                  const dimmed =
                    matchedIds !== null && !matchedIds.has(edge.source) && !matchedIds.has(edge.target);
                  return (
                    <line
                      key={idx}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={highlighted ? '#22d3ee' : 'rgba(148,163,184,0.28)'}
                      strokeOpacity={dimmed ? 0.1 : 1}
                      strokeWidth={highlighted ? 2.2 : Math.min(2, 0.7 + edge.weight * 0.4)}
                    />
                  );
                })}
                {visibleNodes.map((node) => {
                  const isSelected = selectedId === node.id;
                  const isMatch = matchedIds === null || matchedIds.has(node.id);
                  const r = isSelected ? 18 : 11 + Math.min(6, node.degree);
                  return (
                    <g
                      key={node.id}
                      className="cursor-pointer transition-opacity"
                      opacity={isMatch ? 1 : 0.22}
                      onClick={() => setSelectedId(node.id)}
                    >
                      {(isSelected || (matchedIds !== null && isMatch)) && (
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r={r + 8}
                          fill={KIND_COLOR[node.kind]}
                          fillOpacity={0.22}
                        />
                      )}
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={r}
                        fill={KIND_COLOR[node.kind]}
                        fillOpacity={0.85}
                        stroke="#ffffff"
                        strokeOpacity={isSelected ? 0.95 : 0.35}
                        strokeWidth={isSelected ? 2.5 : 1}
                      />
                      <text
                        x={node.x}
                        y={node.y + r + 14}
                        textAnchor="middle"
                        fontSize="11"
                        fill="var(--text-secondary)"
                        className="select-none pointer-events-none"
                      >
                        {node.label.slice(0, 22)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        <aside className="lg:col-span-4 os-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Node Inspector</h2>
            <span className="text-xs font-mono text-muted tabular-nums">
              {visibleNodes.length} nodes · {visibleEdges.length} links
            </span>
          </div>

          {!selectedNode ? (
            <div className="space-y-4">
              <p className="text-xs text-muted leading-relaxed">
                Click any node in the graph—or use the search bar—to inspect its summary, shared concepts, and jump directly to that workspace module.
              </p>
              {topHubs.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-secondary">Strongest Knowledge Hubs</div>
                  {topHubs.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSelectedId(h.id)}
                      className="w-full p-2.5 rounded-xl os-subpanel hover:border-white/25 text-left flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-xs font-medium truncate">{h.label}</span>
                      <span className="text-[11px] font-mono text-cyan-400 shrink-0">
                        {h.degree} links
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl os-subpanel space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium capitalize text-muted">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: KIND_COLOR[selectedNode.kind] }}
                  />
                  {selectedNode.kind}
                </div>
                <div className="font-display text-base font-semibold">{selectedNode.label}</div>
                <p className="text-xs text-secondary leading-relaxed">{selectedNode.summary}</p>
                <button
                  type="button"
                  onClick={() => setRoute(selectedNode.route)}
                  className="os-btn-primary mt-2 px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  Open {selectedNode.kind} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-secondary">
                  Connected Items ({connected.length})
                </div>
                {connected.length === 0 ? (
                  <p className="text-xs text-muted">No direct shared terms yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {connected.map((c) => (
                      <button
                        key={c.node.id}
                        type="button"
                        onClick={() => setSelectedId(c.node.id)}
                        className="w-full p-2.5 rounded-xl os-subpanel hover:border-white/25 text-left cursor-pointer"
                      >
                        <div className="text-xs font-semibold truncate">{c.node.label}</div>
                        <div className="text-[11px] text-muted truncate">
                          {c.node.kind} · shared: {c.terms.join(', ')}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
