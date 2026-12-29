import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { formatGeminiError, getGeminiClient } from './gemini.ts';

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  try {
    return JSON.parse((raw || '').trim()) as T;
  } catch {
    return fallback;
  }
}

export function registerInnovationRoutes(opts: {
  requireAuth: RequestHandler;
  aiLimiter: RequestHandler;
}): Router {
  const router = Router();
  const { requireAuth, aiLimiter } = opts;

  // ── 1. Mission Control: AI Tactical Situation Brief ──
  const missionBriefSchema = z.object({
    openTasks: z.number().int().min(0).max(9999),
    inProgressTasks: z.number().int().min(0).max(9999),
    overdueTasks: z.number().int().min(0).max(9999),
    highPriorityOpen: z.number().int().min(0).max(9999),
    activeProjects: z.number().int().min(0).max(9999),
    pendingApprovals: z.number().int().min(0).max(9999),
    runningAgents: z.number().int().min(0).max(9999),
    failedRuns: z.number().int().min(0).max(9999),
    enabledWorkflows: z.number().int().min(0).max(9999),
    pausedWorkflows: z.number().int().min(0).max(9999),
    topBlockers: z.array(z.string().max(200)).max(10).default([]),
  });

  router.post('/ai/mission-brief', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = missionBriefSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid mission telemetry payload.' });
      return;
    }
    const m = parsed.data;
    try {
      const ai = getGeminiClient();
      const blockers = m.topBlockers.length
        ? m.topBlockers.map((b) => `- ${b}`).join('\n')
        : '- None explicitly flagged.';
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are the LifeOS Mission Control tactical advisor. Write crisp, operational Markdown briefings grounded strictly in the provided telemetry. No fluff.',
        input: `Live Workspace Telemetry:
- Open Tasks: ${m.openTasks} (${m.inProgressTasks} in progress, ${m.highPriorityOpen} high priority, ${m.overdueTasks} overdue)
- Active Projects: ${m.activeProjects}
- AI Agents: ${m.runningAgents} running, ${m.pendingApprovals} awaiting approval, ${m.failedRuns} failed runs
- Automations: ${m.enabledWorkflows} active, ${m.pausedWorkflows} paused

Key Signals / Blockers:
${blockers}

Produce:
1. **Operational Status** (1 crisp sentence)
2. **Immediate Priorities** (3 specific action bullets)
3. **Risk Watch** (1 concise note on overdue tasks, approvals, or automation gaps)`,
        store: false,
      });
      res.json({ brief: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── 2. AI Debate Room: Multi-Round Two-Agent Debate + Balanced Synthesis ──
  const debateSchema = z.object({
    topic: z.string().trim().min(4).max(300),
    context: z.string().trim().max(2000).default(''),
    agentAName: z.string().trim().min(1).max(64).default('Advocate'),
    agentAStance: z.string().trim().min(2).max(240).default('Argue constructively in favor with concrete evidence and upside.'),
    agentBName: z.string().trim().min(1).max(64).default('Critic'),
    agentBStance: z.string().trim().min(2).max(240).default('Challenge assumptions, stress-test risks, and highlight trade-offs.'),
    rounds: z.number().int().min(1).max(3).default(2),
  });

  router.post('/ai/debate-run', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = debateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a clear debate topic (at least 4 characters).' });
      return;
    }
    const d = parsed.data;
    const contextBlock = d.context ? `\n\nContext provided by user:\n${d.context}` : '';

    try {
      const ai = getGeminiClient();

      // Step 1: Generate alternating multi-round debate transcript via structured JSON
      const debateInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are an impartial multi-agent debate orchestrator. Generate a sharp, intellectually honest debate between two distinct thinkers who directly rebut each other across rounds. Keep each turn concise (3-5 crisp sentences), concrete, and free of filler.',
        input: `Debate Topic: "${d.topic}"${contextBlock}

Agent A: ${d.agentAName}
Stance: ${d.agentAStance}

Agent B: ${d.agentBName}
Stance: ${d.agentBStance}

Conduct exactly ${d.rounds} round(s). In each round, ${d.agentAName} speaks first (rebutting prior points from Round 2+), then ${d.agentBName} responds directly with counterarguments.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              rounds: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    round: { type: 'integer' },
                    agentAArgument: { type: 'string' },
                    agentBArgument: { type: 'string' },
                  },
                  required: ['round', 'agentAArgument', 'agentBArgument'],
                },
              },
              synthesis: {
                type: 'object',
                properties: {
                  verdict: { type: 'string' },
                  consensus: { type: 'array', items: { type: 'string' } },
                  tradeoffs: { type: 'array', items: { type: 'string' } },
                  risks: { type: 'array', items: { type: 'string' } },
                  recommendation: { type: 'string' },
                  confidence: { type: 'integer' },
                },
                required: ['verdict', 'consensus', 'tradeoffs', 'risks', 'recommendation', 'confidence'],
              },
            },
            required: ['rounds', 'synthesis'],
          },
        },
      });

      const result = safeParseJson<{
        rounds: Array<{ round: number; agentAArgument: string; agentBArgument: string }>;
        synthesis: {
          verdict: string;
          consensus: string[];
          tradeoffs: string[];
          risks: string[];
          recommendation: string;
          confidence: number;
        };
      }>(debateInteraction.output_text, {
        rounds: [],
        synthesis: {
          verdict: 'Unable to parse structured synthesis.',
          consensus: [],
          tradeoffs: [],
          risks: [],
          recommendation: 'Retry the debate with a more specific prompt.',
          confidence: 50,
        },
      });

      const cleanRounds = (Array.isArray(result.rounds) ? result.rounds : [])
        .slice(0, 3)
        .map((r, idx) => ({
          round: typeof r.round === 'number' ? r.round : idx + 1,
          agentAArgument: String(r.agentAArgument || '').trim().slice(0, 2500),
          agentBArgument: String(r.agentBArgument || '').trim().slice(0, 2500),
        }));

      if (cleanRounds.length === 0) {
        res.status(502).json({ error: 'The debate model returned an empty transcript. Please try again.' });
        return;
      }

      const syn = result.synthesis || ({} as typeof result.synthesis);
      res.json({
        topic: d.topic,
        context: d.context,
        agentAName: d.agentAName,
        agentAStance: d.agentAStance,
        agentBName: d.agentBName,
        agentBStance: d.agentBStance,
        rounds: cleanRounds,
        synthesis: {
          verdict: String(syn.verdict || '').trim().slice(0, 1000),
          consensus: (Array.isArray(syn.consensus) ? syn.consensus : []).map((s) => String(s).slice(0, 400)).slice(0, 8),
          tradeoffs: (Array.isArray(syn.tradeoffs) ? syn.tradeoffs : []).map((s) => String(s).slice(0, 400)).slice(0, 8),
          risks: (Array.isArray(syn.risks) ? syn.risks : []).map((s) => String(s).slice(0, 400)).slice(0, 8),
          recommendation: String(syn.recommendation || '').trim().slice(0, 1500),
          confidence: Math.max(1, Math.min(100, Math.round(Number(syn.confidence) || 70))),
        },
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  return router;
}
