import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BarChart3,
  BookOpenCheck,
  CalendarClock,
  Check,
  Code2,
  Cpu,
  FileSearch,
  Layers,
  Loader2,
  PenTool,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Store,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import {
  createApproval,
  createEvent,
  createMemory,
  createTask,
  listDocumentChunks,
  resolveApproval,
  saveAgentRun,
  updateAgentRunStatus,
} from '../lib/firestore';
import {
  installMarketplaceAgent,
  removeMarketplaceAgent,
  updateMarketplaceAgent,
} from '../lib/firestoreExtended';
import { AGENT_DEFINITIONS } from '../utils/agents';
import { todayIsoDate } from '../utils/validation';
import type { AgentKey, AgentStepLog, ApprovalItem, MarketplaceAgent } from '../types/lifeos';

interface MarketplacePreset {
  slug: string;
  name: string;
  role: string;
  category: string;
  description: string;
  systemPrompt: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'violet' | 'cyan' | 'blue' | 'emerald' | 'amber' | 'rose';
}

const MARKETPLACE_CATALOG: MarketplacePreset[] = [
  {
    slug: 'system-design-architect',
    name: 'System Design Architect',
    role: 'Architecture & Scalability',
    category: 'Engineering',
    description: 'Evaluates bottlenecks, proposes clean distributed architectures, and weighs trade-offs clearly.',
    systemPrompt: 'Act as a principal systems architect. Compare options on latency, reliability, cost, and maintainability.',
    icon: Layers,
    tone: 'violet',
  },
  {
    slug: 'research-synthesizer',
    name: 'Research Synthesizer',
    role: 'Literature & Synthesis',
    category: 'Research',
    description: 'Distills papers, notes, and sources into structured matrices, open questions, and key takeaways.',
    systemPrompt: 'Synthesize sources objectively, highlight consensus vs debate, and flag weak evidence.',
    icon: Search,
    tone: 'cyan',
  },
  {
    slug: 'exam-coach',
    name: 'Exam Coach',
    role: 'Active Recall & Prep',
    category: 'Learning',
    description: 'Builds high-yield study drills, timed practice plans, and diagnostic mastery checks.',
    systemPrompt: 'Coach for deep retention using active recall, spaced repetition, and targeted error correction.',
    icon: BookOpenCheck,
    tone: 'emerald',
  },
  {
    slug: 'product-strategist',
    name: 'Product Strategist',
    role: 'Prioritization & Roadmaps',
    category: 'Strategy',
    description: 'Frames user problems, defines measurable milestones, and ranks initiatives by leverage.',
    systemPrompt: 'Think from first principles around user impact, effort, sequencing, and measurable success metrics.',
    icon: Target,
    tone: 'amber',
  },
  {
    slug: 'code-reviewer',
    name: 'Code Reviewer',
    role: 'Quality & Security Audit',
    category: 'Engineering',
    description: 'Audits diffs for correctness bugs, edge cases, input validation gaps, and maintainability.',
    systemPrompt: 'Prioritize correctness, security, and clarity. Cite concrete risks and minimal fixes.',
    icon: Code2,
    tone: 'blue',
  },
  {
    slug: 'executive-editor',
    name: 'Executive Editor',
    role: 'Clarity & Communication',
    category: 'Writing',
    description: 'Sharpens drafts, memos, and proposals into crisp, persuasive, action-ready writing.',
    systemPrompt: 'Eliminate filler, preserve the author voice, and lead with the decision or takeaway.',
    icon: PenTool,
    tone: 'rose',
  },
];

const AGENT_META: Record<
  AgentKey,
  { icon: React.ComponentType<{ className?: string }>; tone: 'violet' | 'cyan' | 'blue' | 'emerald' }
> = {
  planner: { icon: CalendarClock, tone: 'violet' },
  research: { icon: Search, tone: 'cyan' },
  document: { icon: FileSearch, tone: 'blue' },
  productivity: { icon: BarChart3, tone: 'emerald' },
};

export const AgentsPage: React.FC = () => {
  const {
    user,
    tasks,
    setTasks,
    events,
    setEvents,
    memories,
    setMemories,
    agents,
    agentRuns,
    setAgentRuns,
    approvals,
    setApprovals,
    marketplaceAgents,
    setMarketplaceAgents,
    notify,
  } = useApp();

  const [view, setView] = useState<'workspace' | 'marketplace'>('workspace');
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [cName, setCName] = useState('');
  const [cRole, setCRole] = useState('');
  const [cCategory, setCCategory] = useState('Custom');
  const [cDesc, setCDesc] = useState('');
  const [cPrompt, setCPrompt] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<AgentKey | 'supervisor'>('supervisor');
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [orchestrating, setOrchestrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCitations, setLastCitations] = useState<Array<{ url: string; title?: string }>>([]);

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  const installedBySlug = new Map<string, MarketplaceAgent>(
    marketplaceAgents.map((a) => [a.slug, a])
  );
  const presetSlugs = new Set(MARKETPLACE_CATALOG.map((p) => p.slug));
  const customAgents = marketplaceAgents.filter((a) => !presetSlugs.has(a.slug));

  const resetCustomForm = () => {
    setEditingAgentId(null);
    setCName('');
    setCRole('');
    setCCategory('Custom');
    setCDesc('');
    setCPrompt('');
    setCustomOpen(false);
  };

  const handleSaveCustomAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !cName.trim() || !cPrompt.trim() || savingCustom) return;
    setSavingCustom(true);
    try {
      if (editingAgentId) {
        const patch = {
          name: cName.trim().slice(0, 120),
          role: cRole.trim().slice(0, 120) || 'Custom Specialist',
          category: cCategory.trim().slice(0, 64) || 'Custom',
          description: cDesc.trim().slice(0, 500) || 'User-configured specialized agent',
          systemPrompt: cPrompt.trim().slice(0, 2000),
        };
        await updateMarketplaceAgent(user.uid, editingAgentId, patch);
        setMarketplaceAgents((prev) =>
          prev.map((a) => (a.id === editingAgentId ? { ...a, ...patch } : a))
        );
        notify(`Updated ${patch.name}.`, 'success');
      } else {
        const slug = `custom-${cName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
          .slice(0, 40)}-${Date.now().toString(36).slice(-4)}`;
        const payload = {
          slug,
          name: cName.trim().slice(0, 120),
          role: cRole.trim().slice(0, 120) || 'Custom Specialist',
          category: cCategory.trim().slice(0, 64) || 'Custom',
          description: cDesc.trim().slice(0, 500) || 'User-configured specialized agent',
          systemPrompt: cPrompt.trim().slice(0, 2000),
          installed: true,
        };
        const id = await installMarketplaceAgent(user.uid, payload);
        setMarketplaceAgents((prev) => [{ id, ...payload }, ...prev]);
        notify(`Created custom agent: ${payload.name}.`, 'success');
      }
      resetCustomForm();
    } catch {
      notify('Could not save custom agent.', 'error');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleEditCustomAgent = (agent: MarketplaceAgent) => {
    setEditingAgentId(agent.id);
    setCName(agent.name);
    setCRole(agent.role);
    setCCategory(agent.category);
    setCDesc(agent.description);
    setCPrompt(agent.systemPrompt);
    setCustomOpen(true);
  };

  const handleInstallPreset = async (preset: MarketplacePreset) => {
    if (!user || busySlug) return;
    setBusySlug(preset.slug);
    try {
      const id = await installMarketplaceAgent(user.uid, {
        slug: preset.slug,
        name: preset.name,
        role: preset.role,
        description: preset.description,
        systemPrompt: preset.systemPrompt,
        category: preset.category,
        installed: true,
      });
      setMarketplaceAgents((prev) => [
        {
          id,
          slug: preset.slug,
          name: preset.name,
          role: preset.role,
          description: preset.description,
          systemPrompt: preset.systemPrompt,
          category: preset.category,
          installed: true,
        },
        ...prev.filter((a) => a.slug !== preset.slug),
      ]);
      notify(`Installed ${preset.name}.`, 'success');
    } catch {
      notify('Could not install agent preset.', 'error');
    } finally {
      setBusySlug(null);
    }
  };

  const handleRemovePreset = async (agent: MarketplaceAgent) => {
    if (!user || busySlug) return;
    setBusySlug(agent.slug);
    try {
      await removeMarketplaceAgent(user.uid, agent.id);
      setMarketplaceAgents((prev) => prev.filter((a) => a.id !== agent.id));
      notify(`Removed ${agent.name}.`, 'info');
    } catch {
      notify('Could not remove agent.', 'error');
    } finally {
      setBusySlug(null);
    }
  };

  const handleLaunchPreset = (agent: MarketplaceAgent) => {
    setSelectedAgent('supervisor');
    setGoal(`[${agent.name}] ${agent.systemPrompt} — Help me with: `);
    setView('workspace');
    notify(`Loaded ${agent.name} into the dispatcher.`, 'info');
  };

  const handleOrchestrate = async () => {
    const prompt = goal.trim();
    if (!user || !prompt || running || orchestrating) {
      setError('Enter a clear goal before running the autonomous orchestrator.');
      return;
    }
    setError(null);
    setOrchestrating(true);
    setLastCitations([]);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/agents/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          goal: prompt,
          tasks: tasks.slice(0, 30).map((t) => ({
            title: t.title,
            status: t.status,
            priority: t.priority,
            dueDate: t.dueDate,
          })),
          events: events.slice(0, 20).map((e) => ({
            title: e.title,
            date: e.date,
            startTime: e.startTime,
          })),
          memories: memories.filter((m) => m.active).slice(0, 15).map((m) => m.content.slice(0, 300)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Orchestration failed.');

      const runId = await saveAgentRun(user.uid, {
        agentKey: 'supervisor',
        goal: `[Orchestrate] ${prompt}`,
        status: data.status,
        steps: (data.steps || []) as AgentStepLog[],
        output: data.output || '',
        retryCount: 0,
      });

      setAgentRuns((prev) => [
        {
          id: runId,
          agentKey: 'supervisor',
          goal: `[Orchestrate] ${prompt}`,
          status: data.status,
          steps: data.steps || [],
          output: data.output || '',
          retryCount: 0,
        },
        ...prev,
      ]);

      const proposed = Array.isArray(data.proposedApprovals) ? data.proposedApprovals : [];
      for (const item of proposed) {
        const apprId = await createApproval(user.uid, {
          runId,
          agentKey: 'supervisor',
          actionType: item.actionType,
          title: item.title,
          description: item.description,
          payload: item.payload || {},
        });
        setApprovals((prev) => [
          {
            id: apprId,
            runId,
            agentKey: 'supervisor',
            actionType: item.actionType,
            title: item.title,
            description: item.description,
            payload: item.payload || {},
            status: 'pending',
          },
          ...prev,
        ]);
      }

      setGoal('');
      notify(
        proposed.length > 0
          ? `Orchestrator queued ${proposed.length} action${proposed.length === 1 ? '' : 's'} for approval.`
          : 'Orchestrator finished planning.',
        'success'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Orchestrator error.');
    } finally {
      setOrchestrating(false);
    }
  };

  const handleRun = async (agentKey: AgentKey | 'supervisor', customGoal?: string) => {
    const prompt = (customGoal ?? goal).trim();
    if (!user || !prompt || running || orchestrating) {
      setError('Enter a clear goal before running an agent.');
      return;
    }
    setError(null);
    setRunning(true);
    setLastCitations([]);

    try {
      const cfg = agents.find((a) => a.key === agentKey);
      const tasksSummary = tasks
        .filter((t) => t.status !== 'completed')
        .slice(0, 10)
        .map((t) => `- [${t.priority}] ${t.title} (due ${t.dueDate || 'none'})`)
        .join('\n');
      const eventsSummary = events
        .slice(0, 8)
        .map((e) => `- ${e.date} ${e.startTime}: ${e.title}`)
        .join('\n');

      let docSnippets: Array<{ documentName: string; pageNumber: number; text: string }> = [];
      if (agentKey === 'document' || agentKey === 'supervisor') {
        const chunks = await listDocumentChunks(user.uid);
        docSnippets = chunks.slice(0, 4).map((c) => ({
          documentName: c.documentName,
          pageNumber: c.pageNumber,
          text: c.text.slice(0, 1000),
        }));
      }

      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          agentKey,
          goal: prompt,
          maxRetries: cfg?.maxRetries ?? 2,
          requiresApproval: cfg?.requiresApproval ?? true,
          context: {
            tasksSummary,
            eventsSummary,
            memories: memories.filter((m) => m.active).slice(0, 10).map((m) => m.content),
            docSnippets,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent run failed.');

      const runId = await saveAgentRun(user.uid, {
        agentKey: data.agentKey,
        goal: prompt,
        status: data.status,
        steps: data.steps as AgentStepLog[],
        output: data.output,
        retryCount: data.retryCount || 0,
      });

      setAgentRuns((prev) => [
        {
          id: runId,
          agentKey: data.agentKey,
          goal: prompt,
          status: data.status,
          steps: data.steps,
          output: data.output,
          retryCount: data.retryCount || 0,
        },
        ...prev,
      ]);

      setLastCitations(data.citations || []);

      const proposed = Array.isArray(data.proposedApprovals) ? data.proposedApprovals : [];
      for (const item of proposed) {
        const apprId = await createApproval(user.uid, {
          runId,
          agentKey: data.agentKey,
          actionType: item.actionType,
          title: item.title,
          description: item.description,
          payload: item.payload,
        });
        setApprovals((prev) => [
          {
            id: apprId,
            runId,
            agentKey: data.agentKey,
            actionType: item.actionType,
            title: item.title,
            description: item.description,
            payload: item.payload,
            status: 'pending',
          },
          ...prev,
        ]);
      }

      setGoal('');
      notify(`Executed ${data.agentKey} agent.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent execution error.');
    } finally {
      setRunning(false);
    }
  };

  const handleDecision = async (item: ApprovalItem, decision: 'approved' | 'rejected') => {
    if (!user) return;
    try {
      await resolveApproval(user.uid, item.id, decision);

      if (decision === 'approved') {
        const p = item.payload;
        if (item.actionType === 'create_task') {
          const taskData = {
            title: String(p.title || item.title).slice(0, 180),
            description: String(p.description || item.description).slice(0, 1200),
            status: 'todo' as const,
            priority: (p.priority === 'high' || p.priority === 'low' ? p.priority : 'medium') as 'low' | 'medium' | 'high',
            category: String(p.category || 'Agent Plan').slice(0, 60),
            dueDate: typeof p.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) ? p.dueDate : todayIsoDate(),
            focusMinutes: 45,
            source: `agent:${item.agentKey}`,
          };
          const id = await createTask(user.uid, taskData);
          setTasks((prev) => [{ id, ...taskData }, ...prev]);
        } else if (item.actionType === 'create_event') {
          const evtData = {
            title: String(p.title || item.title).slice(0, 180),
            description: String(p.description || item.description).slice(0, 800),
            date: typeof p.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) ? p.dueDate : todayIsoDate(),
            startTime: typeof p.startTime === 'string' ? p.startTime : '09:00',
            endTime: typeof p.endTime === 'string' ? p.endTime : '10:00',
            color: 'violet' as const,
          };
          const id = await createEvent(user.uid, evtData);
          setEvents((prev) => [...prev, { id, ...evtData }]);
        } else if (item.actionType === 'save_memory') {
          const memData = {
            content: String(p.description || item.description || item.title).slice(0, 800),
            category: 'fact' as const,
            importance: 3,
            source: `Agent: ${item.agentKey}`,
            active: true,
          };
          const id = await createMemory(user.uid, memData);
          setMemories((prev) => [{ id, ...memData }, ...prev]);
        }
      }

      setApprovals((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, status: decision } : a))
      );

      const remaining = approvals.filter(
        (a) => a.runId === item.runId && a.id !== item.id && a.status === 'pending'
      );
      if (remaining.length === 0) {
        const anyApproved =
          decision === 'approved' ||
          approvals.some((a) => a.runId === item.runId && a.id !== item.id && a.status === 'approved');
        const nextStatus = anyApproved ? 'completed' : 'cancelled';
        await updateAgentRunStatus(user.uid, item.runId, nextStatus).catch(() => {});
        setAgentRuns((prev) =>
          prev.map((r) => (r.id === item.runId ? { ...r, status: nextStatus } : r))
        );
      }

      notify(decision === 'approved' ? 'Action approved and applied.' : 'Action rejected.', 'info');
    } catch {
      notify('Could not process approval.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Agents"
        subtitle="Coordinated supervisor workflow with specialized agents, Agent Marketplace presets, execution logs, and human approval gates."
      />

      <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass">
        <button
          type="button"
          onClick={() => setView('workspace')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all ${
            view === 'workspace' ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
          }`}
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>Dispatch &amp; Runs</span>
        </button>
        <button
          type="button"
          onClick={() => setView('marketplace')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all ${
            view === 'marketplace' ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
          }`}
        >
          <Store className="w-3.5 h-3.5" />
          <span>Agent Marketplace ({marketplaceAgents.length})</span>
        </button>
      </div>

      {view === 'marketplace' ? (
        <section className="space-y-5">
          <div className="os-card p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold">Specialist Agent Marketplace</h2>
              <p className="text-xs text-muted mt-0.5">
                Install curated domain specialists or create and configure your own custom AI agents.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono text-violet-600 dark:text-cyan-300">
                {marketplaceAgents.length} installed
              </span>
              <button
                type="button"
                onClick={() => {
                  if (customOpen) resetCustomForm();
                  else setCustomOpen(true);
                }}
                className="os-btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {customOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{customOpen ? 'Close Builder' : 'Create Custom Agent'}</span>
              </button>
            </div>
          </div>

          {customOpen && (
            <form onSubmit={handleSaveCustomAgent} className="os-card p-5 space-y-3 border border-cyan-400/30">
              <h3 className="font-display text-sm font-semibold">
                {editingAgentId ? 'Configure Custom Agent' : 'New Custom AI Agent'}
              </h3>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Agent name (e.g., SQL Optimizer)"
                  className="os-input px-3.5 py-2 rounded-xl text-sm"
                  required
                />
                <input
                  type="text"
                  value={cRole}
                  onChange={(e) => setCRole(e.target.value)}
                  placeholder="Role (e.g., Database Performance)"
                  className="os-input px-3.5 py-2 rounded-xl text-sm"
                />
                <input
                  type="text"
                  value={cCategory}
                  onChange={(e) => setCCategory(e.target.value)}
                  placeholder="Category (e.g., Engineering)"
                  className="os-input px-3.5 py-2 rounded-xl text-sm"
                />
              </div>
              <input
                type="text"
                value={cDesc}
                onChange={(e) => setCDesc(e.target.value)}
                placeholder="Short description of what this specialist does..."
                className="os-input w-full px-3.5 py-2 rounded-xl text-sm"
              />
              <textarea
                value={cPrompt}
                onChange={(e) => setCPrompt(e.target.value)}
                placeholder="System prompt instructions (tone, constraints, output format)..."
                rows={3}
                className="os-input w-full px-3.5 py-2 rounded-xl text-sm resize-none"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={resetCustomForm}
                  className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustom || !cName.trim() || !cPrompt.trim()}
                  className="os-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingCustom && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingAgentId ? 'Save Changes' : 'Save Agent'}
                </button>
              </div>
            </form>
          )}

          {customAgents.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted px-1">
                Your Custom Agents ({customAgents.length})
              </h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {customAgents.map((agent) => (
                  <article key={agent.id} className="os-card p-5 flex flex-col justify-between gap-4 border border-violet-400/25">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <GlassIconBadge icon={Cpu} tone="cyan" size="md" />
                        <span className="text-[11px] font-medium px-2.5 py-1 rounded-full os-subpanel text-secondary">
                          {agent.category}
                        </span>
                      </div>
                      <h4 className="font-display text-base font-semibold">{agent.name}</h4>
                      <p className="text-[11px] text-cyan-500 dark:text-cyan-300 font-medium">
                        {agent.role}
                      </p>
                      <p className="text-xs text-muted leading-relaxed">{agent.description}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-3 border-t os-divider">
                      <button
                        type="button"
                        onClick={() => handleLaunchPreset(agent)}
                        className="os-btn-primary flex-1 py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" /> Launch
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditCustomAgent(agent)}
                        aria-label={`Configure ${agent.name}`}
                        className="os-btn-secondary py-2 px-3 rounded-xl text-xs cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovePreset(agent)}
                        aria-label={`Delete ${agent.name}`}
                        className="os-btn-secondary py-2 px-3 rounded-xl text-xs cursor-pointer hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {MARKETPLACE_CATALOG.map((preset) => {
              const installed = installedBySlug.get(preset.slug);
              const isBusy = busySlug === preset.slug;
              return (
                <article
                  key={preset.slug}
                  className="os-card p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <GlassIconBadge icon={preset.icon} tone={preset.tone} size="md" />
                      <span className="text-[11px] font-medium px-2.5 py-1 rounded-full os-subpanel text-secondary">
                        {preset.category}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-base font-semibold">{preset.name}</h3>
                      <p className="text-[11px] text-violet-600 dark:text-cyan-300 font-medium">
                        {preset.role}
                      </p>
                    </div>
                    <p className="text-xs text-muted leading-relaxed">{preset.description}</p>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t os-divider">
                    {installed ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleLaunchPreset(installed)}
                          className="os-btn-primary flex-1 py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Launch
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemovePreset(installed)}
                          aria-label={`Remove ${preset.name}`}
                          className="os-btn-secondary py-2 px-3 rounded-xl text-xs cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleInstallPreset(preset)}
                        className="os-btn-secondary w-full py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>Install Specialist</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
      <>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {AGENT_DEFINITIONS.map((def) => {
          const meta = AGENT_META[def.key];
          const active = selectedAgent === def.key;
          return (
            <button
              key={def.key}
              type="button"
              onClick={() => setSelectedAgent(def.key)}
              className={`text-left p-5 flex flex-col gap-3.5 cursor-pointer transition-all rounded-[20px] border ${
                active
                  ? 'os-nav-active'
                  : 'os-card-interactive'
              }`}
            >
              <GlassIconBadge icon={meta.icon} tone={meta.tone} size="md" />
              <div className="space-y-1 flex-1">
                <h2 className="font-display text-base font-semibold">{def.name}</h2>
                <p className={`text-xs leading-relaxed ${active ? 'text-white/85' : 'text-muted'}`}>
                  {def.description}
                </p>
              </div>
              <span className={`text-xs font-semibold ${active ? 'text-cyan-200' : 'text-violet-600 dark:text-cyan-300'}`}>
                {active ? 'Selected' : 'Select Agent →'}
              </span>
            </button>
          );
        })}
      </div>

      <section className="os-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold">Dispatch Workflow</h2>
            <p className="text-xs text-muted mt-0.5">
              Choose Supervisor auto-routing or pick a specialized agent above.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedAgent('supervisor')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
              selectedAgent === 'supervisor' ? 'os-nav-active' : 'os-btn-secondary'
            }`}
          >
            Auto-Route (Supervisor)
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-400/35 text-xs text-rose-500 dark:text-rose-200">
            {error}
          </div>
        )}

        <div className="os-chat-input-shell">
          <div className="os-chat-input-inner flex flex-col sm:flex-row gap-2 p-2">
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Describe your goal (e.g., Plan a 5-day sprint to finish my ML project and block study hours)..."
              aria-label="Agent goal"
              className="flex-1 bg-transparent px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={running || orchestrating || !goal.trim()}
                onClick={handleOrchestrate}
                title="Uses Gemini function calling to inspect your workspace and propose actions for approval"
                className="os-btn-secondary px-4 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {orchestrating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cpu className="w-4 h-4" />}
                <span>{orchestrating ? 'Orchestrating...' : 'Orchestrate'}</span>
              </button>
              <button
                type="button"
                disabled={running || orchestrating || !goal.trim()}
                onClick={() => handleRun(selectedAgent)}
                className="os-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                <span>{running ? 'Running...' : 'Run Agent'}</span>
              </button>
            </div>
          </div>
        </div>

        {lastCitations.length > 0 && (
          <div className="pt-2 border-t os-divider flex flex-wrap gap-3 text-xs">
            <span className="text-muted font-medium">Web Sources:</span>
            {lastCitations.map((c, idx) => (
              <a
                key={idx}
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-violet-600 dark:text-cyan-300 hover:underline truncate max-w-xs"
              >
                {c.title || c.url}
              </a>
            ))}
          </div>
        )}
      </section>

      {pendingApprovals.length > 0 && (
        <section className="os-card p-6 space-y-4 border-amber-400/35">
          <div className="flex items-center gap-3">
            <GlassIconBadge icon={ShieldCheck} tone="amber" size="sm" />
            <h2 className="font-display text-base font-semibold">
              Approval Queue ({pendingApprovals.length})
            </h2>
          </div>
          <div className="space-y-3">
            {pendingApprovals.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl os-subpanel flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-amber-600 dark:text-amber-300 font-medium capitalize">
                    {item.actionType.replace('_', ' ')} · {item.agentKey} agent
                  </div>
                  <div className="text-sm font-semibold">{item.title}</div>
                  {item.description && <p className="text-xs text-muted">{item.description}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDecision(item, 'rejected')}
                    className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(item, 'approved')}
                    className="os-btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="os-card p-6 space-y-4">
        <h2 className="font-display text-base font-semibold">Recent Runs &amp; Execution Logs</h2>
        {agentRuns.length === 0 ? (
          <p className="text-sm text-muted py-6">No agent executions yet. Run an agent above to see live logs.</p>
        ) : (
          <div className="space-y-4">
            {agentRuns.slice(0, 6).map((run) => (
              <article key={run.id} className="p-4 sm:p-5 rounded-2xl os-subpanel space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold">{run.goal}</div>
                  <span className="text-xs font-mono text-violet-600 dark:text-cyan-300 capitalize">
                    {run.agentKey} · {run.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="os-prose text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{run.output}</ReactMarkdown>
                </div>
                {run.steps && run.steps.length > 0 && (
                  <details className="text-xs text-muted">
                    <summary className="cursor-pointer hover:text-[var(--text-primary)] font-medium">
                      View execution trace ({run.steps.length} steps)
                    </summary>
                    <ol className="mt-2 space-y-1 pl-4 list-decimal">
                      {run.steps.map((s, idx) => (
                        <li key={idx}>
                          <span className="font-mono text-violet-600 dark:text-cyan-300">{s.phase}</span> ({s.agent}): {s.message}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      </>
      )}
    </div>
  );
};
