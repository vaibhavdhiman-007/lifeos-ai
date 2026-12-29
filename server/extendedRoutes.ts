import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  extractUrlCitations,
  formatGeminiError,
  getAudioGeminiClient,
  getGeminiClient,
} from './gemini.ts';

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  try {
    return JSON.parse((raw || '').trim()) as T;
  } catch {
    return fallback;
  }
}

export function registerExtendedRoutes(opts: {
  requireAuth: RequestHandler;
  aiLimiter: RequestHandler;
}): Router {
  const router = Router();
  const { requireAuth, aiLimiter } = opts;

  // 1. AI Daily Command Center Briefing
  const briefingSchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tasksSummary: z.string().max(4000).default(''),
    eventsSummary: z.string().max(3000).default(''),
    habitsSummary: z.string().max(2000).default(''),
    goalsSummary: z.string().max(2000).default(''),
    memories: z.array(z.string().max(400)).max(15).default([]),
    focusMinutesToday: z.number().min(0).max(1440).default(0),
    pendingApprovals: z.number().int().min(0).max(100).default(0),
  });

  router.post('/ai/briefing', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = briefingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid briefing request.' });
      return;
    }
    const d = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are the LifeOS AI Daily Command Center. Return JSON matching the schema. Produce an energizing, realistic, strictly data-grounded daily briefing with zero invented items.',
        input: `Date: ${d.date}\nFocus minutes logged today: ${d.focusMinutesToday}\nPending agent approvals: ${d.pendingApprovals}\n\nOpen Tasks:\n${d.tasksSummary || 'None'}\n\nEvents:\n${d.eventsSummary || 'None'}\n\nHabits:\n${d.habitsSummary || 'None'}\n\nGoals:\n${d.goalsSummary || 'None'}\n\nMemories:\n${d.memories.join('\n') || 'None'}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              briefing: { type: 'string', description: 'Concise Markdown briefing with top priorities, schedule advice, and momentum check.' },
              focusPriority: { type: 'string', description: 'Single most important action for today.' },
            },
            required: ['briefing', 'focusPriority'],
          },
        },
      });
      const json = safeParseJson(interaction.output_text, {
        briefing: (interaction.output_text || '').trim(),
        focusPriority: '',
      });
      res.json(json);
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 2. Voice Transcription (gemini-3.5-transcribe on v1beta)
  const transcribeSchema = z.object({
    audioBase64: z.string().min(20).max(8_000_000),
    mimeType: z.string().regex(/^audio\/[a-zA-Z0-9.+-]+$/).default('audio/webm'),
  });

  router.post('/voice/transcribe', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = transcribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid audio payload.' });
      return;
    }
    try {
      const audioAi = getAudioGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          { type: 'audio', data: parsed.data.audioBase64, mime_type: parsed.data.mimeType },
          { type: 'text', text: 'Transcribe this audio accurately without extra commentary.' },
        ],
        store: false,
      });
      res.json({ transcript: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 3. Voice Text-to-Speech (gemini-3.8-flash-lite-tts on v1beta -> WAV base64)
  const ttsSchema = z.object({
    text: z.string().trim().min(1).max(1600),
    voice: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).default('Kore'),
  });

  router.post('/voice/tts', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = ttsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid speech synthesis request.' });
      return;
    }
    try {
      const audioAi = getAudioGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: parsed.data.text,
            annotations: [{ type: 'speech_metadata', style: 'Clear, calm, helpful assistant' }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'en-US', voice: parsed.data.voice }],
        },
        store: false,
      });
      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio returned by speech model.' });
        return;
      }
      res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav' });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 4. Smart Note Summarization & Action Extraction
  const summarizeNoteSchema = z.object({
    title: z.string().trim().min(1).max(200),
    content: z.string().trim().min(10).max(16000),
  });

  router.post('/ai/summarize-note', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = summarizeNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Add at least 10 characters to summarize this note.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Summarize the note "${parsed.data.title}" and extract tags plus actionable next steps.\n\n${parsed.data.content}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
              actionItems: { type: 'array', items: { type: 'string' } },
            },
            required: ['summary', 'tags', 'actionItems'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { summary: '', tags: [], actionItems: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 5. Meeting Transcript Summarizer & Action Item Extractor
  const meetingSchema = z.object({
    title: z.string().trim().min(1).max(200),
    transcript: z.string().trim().min(20).max(24000),
  });

  router.post('/ai/meeting-extract', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = meetingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a meeting transcript of at least 20 characters.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Analyze this meeting transcript titled "${parsed.data.title}" and extract a clear executive summary, key decisions, and concrete action items.\n\n${parsed.data.transcript}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              decisions: { type: 'array', items: { type: 'string' } },
              actionItems: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    owner: { type: 'string' },
                    priority: { type: 'string', enum: ['low', 'medium', 'high'] },
                  },
                  required: ['title', 'priority'],
                },
              },
            },
            required: ['summary', 'decisions', 'actionItems'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { summary: '', decisions: [], actionItems: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 6. AI Goal Coach (milestones + strategy)
  const goalCoachSchema = z.object({
    title: z.string().trim().min(2).max(200),
    description: z.string().max(1500).default(''),
    category: z.string().max(64).default('Personal'),
    targetDate: z.string().max(16).optional(),
    existingMilestones: z.array(z.string().max(200)).max(20).default([]),
  });

  router.post('/ai/goal-coach', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = goalCoachSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid goal coach request.' });
      return;
    }
    const g = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `You are an empathetic, pragmatic Goal Coach. For goal "${g.title}" (${g.category}, target ${g.targetDate || 'flexible'}): ${g.description}\nExisting milestones: ${g.existingMilestones.join('; ') || 'None'}\nSuggest 5 realistic milestones and a concise coaching plan.`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              advice: { type: 'string' },
              milestones: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    dueDate: { type: 'string' },
                  },
                  required: ['title'],
                },
              },
            },
            required: ['advice', 'milestones'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { advice: '', milestones: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 7. AI Research Workspace (Live Google Search Grounding)
  const researchSchema = z.object({
    query: z.string().trim().min(3).max(600),
    collection: z.string().max(80).default('General'),
    savedNotes: z.string().max(3000).optional(),
  });

  router.post('/ai/research', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = researchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a research topic of at least 3 characters.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are the LifeOS Research Workspace synthesizer. Produce a clear, structured briefing in Markdown with key findings, open questions, and comparisons grounded in search results.',
        input: `Research topic (${parsed.data.collection}): ${parsed.data.query}${
          parsed.data.savedNotes ? `\n\nExisting user notes:\n${parsed.data.savedNotes}` : ''
        }`,
        tools: [{ type: 'google_search' }],
        store: false,
      });
      const sources = extractUrlCitations(interaction.steps);
      res.json({
        synthesis: (interaction.output_text || '').trim(),
        sources,
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 8. Visual Workflow Automation Runner
  const workflowRunSchema = z.object({
    name: z.string().trim().min(1).max(160),
    requiresApproval: z.boolean().default(true),
    steps: z
      .array(
        z.object({
          id: z.string().max(64),
          type: z.enum(['trigger', 'ai_prompt', 'condition', 'action_task', 'action_memory']),
          label: z.string().max(120),
          config: z.string().max(1500),
        })
      )
      .min(1)
      .max(16),
    workspaceContext: z.string().max(5000).default(''),
  });

  router.post('/ai/workflow-run', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = workflowRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid workflow definition.' });
      return;
    }
    const wf = parsed.data;
    try {
      const ai = getGeminiClient();
      const pipeline = wf.steps
        .map((s, idx) => `${idx + 1}. [${s.type}] ${s.label}: ${s.config}`)
        .join('\n');
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are the LifeOS Workflow Automation engine. Execute the workflow pipeline step-by-step against the provided workspace context. Never claim external actions already happened; emit proposedActions for any action_task or action_memory nodes so the user can approve them.',
        input: `Workflow: ${wf.name}\n\nPipeline:\n${pipeline}\n\nWorkspace Context:\n${wf.workspaceContext || 'No workspace items provided.'}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              output: { type: 'string' },
              trace: { type: 'array', items: { type: 'string' } },
              proposedActions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    actionType: { type: 'string', enum: ['create_task', 'save_memory'] },
                    title: { type: 'string' },
                    description: { type: 'string' },
                  },
                  required: ['actionType', 'title', 'description'],
                },
              },
            },
            required: ['output', 'trace', 'proposedActions'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { output: '', trace: [], proposedActions: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 9. Presentation Deck & AI Study Planner Generator
  const presentationSchema = z.object({
    topic: z.string().trim().min(2).max(300),
    slidesCount: z.number().int().min(3).max(10).default(6),
    sourceText: z.string().max(12000).optional(),
  });

  router.post('/ai/presentation', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = presentationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid presentation request.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Create a clean ${parsed.data.slidesCount}-slide presentation deck on "${parsed.data.topic}". Each slide needs a crisp title, 3-4 concise bullet points, and brief speaker notes.${
          parsed.data.sourceText ? `\n\nReference material:\n${parsed.data.sourceText}` : ''
        }`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              slides: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    bullets: { type: 'array', items: { type: 'string' } },
                    speakerNotes: { type: 'string' },
                  },
                  required: ['title', 'bullets', 'speakerNotes'],
                },
              },
            },
            required: ['title', 'slides'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { title: parsed.data.topic, slides: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const studyPlanSchema = z.object({
    subject: z.string().trim().min(2).max(300),
    days: z.number().int().min(3).max(14).default(7),
    minutesPerDay: z.number().int().min(15).max(360).default(60),
    examDate: z.string().max(16).optional(),
    sourceText: z.string().max(10000).optional(),
  });

  router.post('/ai/study-plan', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = studyPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid study plan request.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Build a ${parsed.data.days}-day spaced-repetition study and revision schedule for "${parsed.data.subject}" (${parsed.data.minutesPerDay} min/day${parsed.data.examDate ? `, target date ${parsed.data.examDate}` : ''}).${
          parsed.data.sourceText ? `\n\nSource notes:\n${parsed.data.sourceText}` : ''
        }`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              schedule: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    day: { type: 'string' },
                    topic: { type: 'string' },
                    activities: { type: 'array', items: { type: 'string' } },
                    durationMinutes: { type: 'integer' },
                    reviewFocus: { type: 'string' },
                  },
                  required: ['day', 'topic', 'activities', 'durationMinutes', 'reviewFocus'],
                },
              },
            },
            required: ['title', 'schedule'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { title: parsed.data.subject, schedule: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 10. Finance AI Budget Insight
  const financeInsightSchema = z.object({
    month: z.string().max(16),
    currency: z.enum(['INR', 'USD']).default('INR'),
    totalIncome: z.number(),
    totalExpenses: z.number(),
    savingsRate: z.number(),
    categories: z
      .array(z.object({ category: z.string(), spent: z.number(), limit: z.number() }))
      .max(20),
  });

  router.post('/ai/finance-insight', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = financeInsightSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid finance summary.' });
      return;
    }
    const f = parsed.data;
    const isInr = f.currency !== 'USD';
    const fmt = (n: number) =>
      isInr ? `₹${n.toLocaleString('en-IN')}` : `$${n.toLocaleString('en-US')}`;
    try {
      const ai = getGeminiClient();
      const catText = f.categories
        .map((c) => `- ${c.category}: ${fmt(c.spent)} spent${c.limit > 0 ? ` / ${fmt(c.limit)} budget` : ''}`)
        .join('\n');
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Provide 3 concise, practical personal finance recommendations in Markdown (using ${isInr ? 'Indian Rupees (₹)' : 'USD ($)'}) based only on this data for ${f.month}:\nIncome: ${fmt(f.totalIncome)}\nExpenses: ${fmt(f.totalExpenses)}\nSavings Rate: ${f.savingsRate}%\n\nBy category:\n${catText || 'No expenses yet.'}`,
        store: false,
      });
      res.json({ insight: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 11. Predictive Productivity Forecast
  const predictSchema = z.object({
    readinessScore: z.number(),
    projectedCompletions7d: z.number(),
    burnoutRisk: z.string(),
    overdueCount: z.number(),
    habitConsistencyPct: z.number(),
    focusHours7d: z.number(),
    highPriorityOpen: z.number(),
  });

  router.post('/ai/predict-productivity', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = predictSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid predictive metrics.' });
      return;
    }
    const m = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Act as a personal productivity strategist. Based strictly on these metrics:\n- Readiness Score: ${m.readinessScore}/100\n- Projected 7-Day Completions: ${m.projectedCompletions7d}\n- Workload Risk: ${m.burnoutRisk}\n- Overdue Tasks: ${m.overdueCount}\n- High Priority Open: ${m.highPriorityOpen}\n- 7-Day Habit Consistency: ${m.habitConsistencyPct}%\n- 7-Day Focus Hours: ${m.focusHours7d}h\n\nWrite a crisp 7-day forecast with 3 concrete adjustments in Markdown.`,
        store: false,
      });
      res.json({ forecast: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 12. Gemini Function-Calling Autonomous Task Orchestrator
  const orchestrateSchema = z.object({
    goal: z.string().trim().min(3).max(1000),
    tasks: z.array(z.object({ title: z.string(), status: z.string(), priority: z.string(), dueDate: z.string().optional() })).max(30).default([]),
    events: z.array(z.object({ title: z.string(), date: z.string(), startTime: z.string() })).max(20).default([]),
    memories: z.array(z.string().max(300)).max(15).default([]),
  });

  router.post('/agents/orchestrate', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = orchestrateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid orchestration request.' });
      return;
    }
    const { goal, tasks, events, memories } = parsed.data;
    const tools = [
      {
        type: 'function' as const,
        name: 'proposeTask',
        description: 'Queue a new task for human approval before adding it to the user task board.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            priority: { type: 'string', enum: ['low', 'medium', 'high'] },
            category: { type: 'string' },
            dueDate: { type: 'string' },
          },
          required: ['title', 'description', 'priority'],
        },
      },
      {
        type: 'function' as const,
        name: 'proposeCalendarEvent',
        description: 'Queue a calendar block for human approval before scheduling.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            date: { type: 'string' },
            startTime: { type: 'string' },
            endTime: { type: 'string' },
          },
          required: ['title', 'date', 'startTime', 'endTime'],
        },
      },
      {
        type: 'function' as const,
        name: 'inspectWorkspace',
        description: 'Read current user tasks, events, and memories to ground planning.',
        parameters: { type: 'object', properties: { scope: { type: 'string', enum: ['all', 'tasks', 'events'] } } },
      },
    ];

    try {
      const ai = getGeminiClient();
      const userPrompt = `Goal: ${goal}\nUse inspectWorkspace first if helpful, then call proposeTask or proposeCalendarEvent for concrete steps that need user approval. Never claim actions are already saved.`;
      const turn1 = await ai.interactions.create({
        model: 'gemini-helium',
        input: userPrompt,
        tools,
        store: false,
      });

      const calls = (turn1.steps ?? []).filter(
        (s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call'
      );

      const proposedApprovals: Array<{
        actionType: 'create_task' | 'create_event';
        title: string;
        description: string;
        payload: Record<string, unknown>;
      }> = [];
      const trace: Array<{ phase: string; agent: string; message: string; timestamp: string }> = [
        { phase: 'plan', agent: 'supervisor', message: 'Started Gemini function-calling orchestration.', timestamp: new Date().toISOString() },
      ];

      if (calls.length > 0) {
        const resultSteps = calls.map((call) => {
          const args = (call.arguments || {}) as Record<string, unknown>;
          if (call.name === 'inspectWorkspace') {
            trace.push({ phase: 'tool', agent: 'productivity', message: 'Read workspace tasks, schedule, and memories.', timestamp: new Date().toISOString() });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ tasks: tasks.slice(0, 15), events: events.slice(0, 10), memories: memories.slice(0, 8) }),
            };
          }
          if (call.name === 'proposeTask') {
            const title = String(args.title || 'New Task').slice(0, 180);
            const description = String(args.description || '').slice(0, 800);
            const priority = args.priority === 'high' || args.priority === 'low' ? args.priority : 'medium';
            const dueDate = typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate) ? args.dueDate : undefined;
            proposedApprovals.push({
              actionType: 'create_task',
              title,
              description,
              payload: { title, description, priority, category: String(args.category || 'Orchestrator').slice(0, 60), dueDate },
            });
            trace.push({ phase: 'approval', agent: 'planner', message: `Proposed task: "${title}"`, timestamp: new Date().toISOString() });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'queued_for_human_approval', title }),
            };
          }
          if (call.name === 'proposeCalendarEvent') {
            const title = String(args.title || 'Scheduled Block').slice(0, 180);
            const description = String(args.description || '').slice(0, 800);
            const dueDate = typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : undefined;
            const startTime = typeof args.startTime === 'string' ? args.startTime.slice(0, 16) : '09:00';
            const endTime = typeof args.endTime === 'string' ? args.endTime.slice(0, 16) : '10:00';
            proposedApprovals.push({
              actionType: 'create_event',
              title,
              description,
              payload: { title, description, dueDate, startTime, endTime },
            });
            trace.push({ phase: 'approval', agent: 'planner', message: `Proposed event: "${title}" (${startTime}–${endTime})`, timestamp: new Date().toISOString() });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'queued_for_human_approval', title }),
            };
          }
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ error: `Unknown tool ${call.name}` }),
          };
        });

        const turn2 = await ai.interactions.create({
          model: 'gemini-helium',
          input: [
            { type: 'user_input', content: [{ type: 'text', text: userPrompt }] },
            ...(turn1.steps ?? []),
            ...resultSteps,
          ],
          tools,
          store: false,
        });

        trace.push({
          phase: proposedApprovals.length > 0 ? 'approval' : 'done',
          agent: 'supervisor',
          message: `Completed with ${proposedApprovals.length} queued action${proposedApprovals.length === 1 ? '' : 's'}.`,
          timestamp: new Date().toISOString(),
        });

        res.json({
          agentKey: 'supervisor',
          status: proposedApprovals.length > 0 ? 'awaiting_approval' : 'completed',
          output: (turn2.output_text || 'Orchestration plan ready for review.').trim(),
          steps: trace,
          proposedApprovals: proposedApprovals.slice(0, 6),
        });
        return;
      }

      res.json({
        agentKey: 'supervisor',
        status: 'completed',
        output: (turn1.output_text || 'No actions proposed.').trim(),
        steps: trace,
        proposedApprovals: [],
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  return router;
}
