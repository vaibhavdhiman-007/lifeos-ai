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

const ALLOWED_ROUTES = [
  'dashboard',
  'search',
  'chat',
  'voice',
  'timeline',
  'memory',
  'documents',
  'notes',
  'graph',
  'research',
  'meetings',
  'tasks',
  'calendar',
  'focus',
  'goals',
  'agents',
  'workflows',
  'learning',
  'analytics',
  'finance',
  'inbox',
  'projects',
  'decisions',
  'multimodal',
  'review',
  'timetracker',
  'mission',
  'gamemode',
  'debate',
  'settings',
] as const;

export function registerOsRoutes(opts: {
  requireAuth: RequestHandler;
  aiLimiter: RequestHandler;
}): Router {
  const router = Router();
  const { requireAuth, aiLimiter } = opts;

  // ── Signature Feature: LifeOS AI Command Bar (Gemini Function Calling) ──
  const commandSchema = z.object({
    instruction: z.string().trim().min(2).max(1200),
    currentRoute: z.string().max(40).default('dashboard'),
    todayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    workspaceSnapshot: z
      .object({
        openTasks: z.number().int().min(0).max(9999).default(0),
        overdueTasks: z.number().int().min(0).max(9999).default(0),
        upcomingEvents: z.number().int().min(0).max(9999).default(0),
        unprocessedInbox: z.number().int().min(0).max(9999).default(0),
        activeProjects: z.number().int().min(0).max(9999).default(0),
        activeGoals: z.number().int().min(0).max(9999).default(0),
        topTasks: z.array(z.string().max(140)).max(8).default([]),
      })
      .optional(),
  });

  router.post('/command/route', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = commandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a command of at least 2 characters.' });
      return;
    }
    const { instruction, currentRoute, todayDate, workspaceSnapshot } = parsed.data;
    const today = todayDate || new Date().toISOString().slice(0, 10);

    const tools = [
      {
        type: 'function' as const,
        name: 'navigateToModule',
        description:
          'Navigate the user directly to the most relevant LifeOS module (dashboard, inbox, tasks, calendar, projects, decisions, multimodal, review, timetracker, chat, voice, notes, documents, research, meetings, memory, graph, focus, goals, agents, workflows, learning, analytics, finance, timeline, search, settings).',
        parameters: {
          type: 'object',
          properties: {
            route: { type: 'string', enum: [...ALLOWED_ROUTES] },
            reason: { type: 'string' },
          },
          required: ['route', 'reason'],
        },
      },
      {
        type: 'function' as const,
        name: 'proposeTask',
        description: 'Draft a new task for explicit user approval before saving.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            priority: { type: 'string', enum: ['low', 'medium', 'high'] },
            category: { type: 'string' },
            dueDate: { type: 'string', description: 'Optional YYYY-MM-DD' },
            urgent: { type: 'boolean' },
            important: { type: 'boolean' },
          },
          required: ['title', 'priority'],
        },
      },
      {
        type: 'function' as const,
        name: 'proposeCalendarEvent',
        description: 'Draft a calendar event/time block for user approval before saving.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            date: { type: 'string', description: 'YYYY-MM-DD' },
            startTime: { type: 'string', description: 'HH:MM 24h' },
            endTime: { type: 'string', description: 'HH:MM 24h' },
            description: { type: 'string' },
          },
          required: ['title', 'date', 'startTime', 'endTime'],
        },
      },
      {
        type: 'function' as const,
        name: 'proposeNote',
        description: 'Draft a smart note for user approval before saving.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            content: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'content'],
        },
      },
      {
        type: 'function' as const,
        name: 'proposeInboxItem',
        description: 'Draft a quick Smart Inbox capture for user approval.',
        parameters: {
          type: 'object',
          properties: {
            content: { type: 'string' },
            suggestedPriority: { type: 'string', enum: ['low', 'medium', 'high'] },
          },
          required: ['content'],
        },
      },
      {
        type: 'function' as const,
        name: 'proposeGoal',
        description: 'Draft a personal goal for user approval.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            category: { type: 'string' },
            targetDate: { type: 'string', description: 'Optional YYYY-MM-DD' },
          },
          required: ['title'],
        },
      },
      {
        type: 'function' as const,
        name: 'summarizeWorkspace',
        description: 'Inspect live workspace counts and top open tasks to answer status questions.',
        parameters: {
          type: 'object',
          properties: { focus: { type: 'string' } },
        },
      },
    ];

    try {
      const ai = getGeminiClient();
      const prompt = `Today is ${today}. User is currently on module "${currentRoute}".\nInstruction: ${instruction}\n\nUse the appropriate tool(s). Always call propose* tools instead of claiming an item was already saved. If the user asks to open/go to a page, call navigateToModule.`;

      const turn1 = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are the LifeOS AI Command Bar router. Convert natural-language user instructions into accurate module navigation and approval-gated action drafts using function calling. Be crisp and helpful.',
        input: prompt,
        tools,
        store: false,
      });

      const calls = (turn1.steps ?? []).filter(
        (s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call'
      );

      let navigateTo: string | undefined;
      const drafts: Array<{
        id: string;
        kind: 'task' | 'event' | 'note' | 'inbox' | 'goal';
        title: string;
        summary: string;
        payload: Record<string, unknown>;
      }> = [];
      const toolTrace: Array<{ tool: string; detail: string }> = [];

      if (calls.length > 0) {
        const resultSteps = calls.map((call, idx) => {
          const args = (call.arguments || {}) as Record<string, unknown>;

          if (call.name === 'navigateToModule') {
            const candidate = String(args.route || '');
            if ((ALLOWED_ROUTES as readonly string[]).includes(candidate)) {
              navigateTo = candidate;
              toolTrace.push({ tool: 'navigateToModule', detail: `→ ${candidate}` });
              return {
                type: 'function_result' as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ navigated: true, route: candidate }),
              };
            }
          }

          if (call.name === 'summarizeWorkspace') {
            toolTrace.push({ tool: 'summarizeWorkspace', detail: 'Read live workspace snapshot' });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(workspaceSnapshot || { openTasks: 0, overdueTasks: 0 }),
            };
          }

          if (call.name === 'proposeTask') {
            const title = String(args.title || 'New Task').slice(0, 180);
            const priority = args.priority === 'high' || args.priority === 'low' ? args.priority : 'medium';
            const dueDate =
              typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate)
                ? args.dueDate
                : undefined;
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: 'task',
              title,
              summary: `${priority.toUpperCase()} priority${dueDate ? ` · Due ${dueDate}` : ''}`,
              payload: {
                title,
                description: String(args.description || '').slice(0, 1200),
                priority,
                category: String(args.category || 'Command Bar').slice(0, 60),
                dueDate,
                urgent: Boolean(args.urgent ?? priority === 'high'),
                important: Boolean(args.important ?? true),
              },
            });
            toolTrace.push({ tool: 'proposeTask', detail: title });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'draft_queued_for_approval', title }),
            };
          }

          if (call.name === 'proposeCalendarEvent') {
            const title = String(args.title || 'Focus Block').slice(0, 180);
            const date =
              typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
                ? args.date
                : today;
            const startTime = typeof args.startTime === 'string' ? args.startTime.slice(0, 16) : '09:00';
            const endTime = typeof args.endTime === 'string' ? args.endTime.slice(0, 16) : '10:00';
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: 'event',
              title,
              summary: `${date} · ${startTime}–${endTime}`,
              payload: {
                title,
                date,
                startTime,
                endTime,
                description: String(args.description || '').slice(0, 800),
                color: 'violet',
              },
            });
            toolTrace.push({ tool: 'proposeCalendarEvent', detail: `${title} (${date})` });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'draft_queued_for_approval', title }),
            };
          }

          if (call.name === 'proposeNote') {
            const title = String(args.title || 'Quick Note').slice(0, 180);
            const content = String(args.content || '').slice(0, 12000);
            const tags = Array.isArray(args.tags)
              ? args.tags.map((t) => String(t).slice(0, 32)).slice(0, 8)
              : [];
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: 'note',
              title,
              summary: tags.length ? `Tags: ${tags.join(', ')}` : 'Smart Note draft',
              payload: { title, content, tags },
            });
            toolTrace.push({ tool: 'proposeNote', detail: title });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'draft_queued_for_approval', title }),
            };
          }

          if (call.name === 'proposeInboxItem') {
            const content = String(args.content || instruction).slice(0, 2000);
            const priority =
              args.suggestedPriority === 'high' || args.suggestedPriority === 'low'
                ? args.suggestedPriority
                : 'medium';
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: 'inbox',
              title: content.slice(0, 72),
              summary: `Smart Inbox · ${priority.toUpperCase()}`,
              payload: { content, suggestedPriority: priority },
            });
            toolTrace.push({ tool: 'proposeInboxItem', detail: content.slice(0, 60) });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'draft_queued_for_approval' }),
            };
          }

          if (call.name === 'proposeGoal') {
            const title = String(args.title || 'New Goal').slice(0, 180);
            const targetDate =
              typeof args.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.targetDate)
                ? args.targetDate
                : undefined;
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: 'goal',
              title,
              summary: `${String(args.category || 'Personal')}${targetDate ? ` · Target ${targetDate}` : ''}`,
              payload: {
                title,
                description: String(args.description || '').slice(0, 1200),
                category: String(args.category || 'Personal').slice(0, 60),
                targetDate,
              },
            });
            toolTrace.push({ tool: 'proposeGoal', detail: title });
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'draft_queued_for_approval', title }),
            };
          }

          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ error: `Unsupported tool ${call.name}` }),
          };
        });

        const turn2 = await ai.interactions.create({
          model: 'gemini-helium',
          input: [
            { type: 'user_input', content: [{ type: 'text', text: prompt }] },
            ...(turn1.steps ?? []),
            ...resultSteps,
          ],
          tools,
          store: false,
        });

        res.json({
          reply: (turn2.output_text || 'Command processed. Review any drafted items below.').trim(),
          navigateTo,
          drafts: drafts.slice(0, 6),
          toolTrace,
        });
        return;
      }

      res.json({
        reply: (turn1.output_text || 'Ready. Try asking to create a task, schedule a block, or open a module.').trim(),
        navigateTo,
        drafts: [],
        toolTrace,
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Smart Inbox AI Triage ──
  const triageSchema = z.object({
    content: z.string().trim().min(3).max(4000),
    source: z.string().max(32).default('manual'),
  });

  router.post('/ai/triage-inbox', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = triageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide an inbox item of at least 3 characters.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Triage this captured ${parsed.data.source} item into the best personal OS destination (task, note, memory, event, or archive).\n\nItem:\n${parsed.data.content}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              suggestedCategory: { type: 'string' },
              suggestedPriority: { type: 'string', enum: ['low', 'medium', 'high'] },
              suggestedAction: { type: 'string', enum: ['task', 'note', 'memory', 'event', 'archive'] },
            },
            required: ['summary', 'suggestedCategory', 'suggestedPriority', 'suggestedAction'],
          },
        },
      });
      res.json(
        safeParseJson(interaction.output_text, {
          summary: parsed.data.content.slice(0, 140),
          suggestedCategory: 'General',
          suggestedPriority: 'medium',
          suggestedAction: 'task',
        })
      );
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── AI Decision Journal (Devil's Advocate & Bias Audit) ──
  const decisionSchema = z.object({
    title: z.string().trim().min(2).max(200),
    context: z.string().trim().min(5).max(3000),
    options: z.array(z.string().max(200)).max(10).default([]),
    chosenOption: z.string().max(240).default(''),
    expectedOutcome: z.string().max(1500).default(''),
    confidence: z.number().min(1).max(100).default(70),
  });

  router.post('/ai/decision-analyze', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide decision title and context.' });
      return;
    }
    const d = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are an objective executive decision coach. Perform a concise devil\'s advocate critique, spot potential cognitive biases (sunk cost, confirmation, optimism), identify blind spots, and suggest a pre-mortem guardrail.',
        input: `Decision: ${d.title}\nContext: ${d.context}\nOptions: ${d.options.join(' | ') || 'Not listed'}\nChosen Option: ${d.chosenOption || 'Undecided'}\nExpected Outcome: ${d.expectedOutcome || 'Not stated'}\nSelf-rated Confidence: ${d.confidence}%`,
        store: false,
      });
      res.json({ analysis: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Multimodal AI Workspace (Image Vision Q&A + Task Extraction) ──
  const multimodalSchema = z.object({
    imageBase64: z.string().min(40).max(7_000_000),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    prompt: z.string().trim().min(2).max(2000),
  });

  router.post('/ai/multimodal', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = multimodalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Upload a valid PNG, JPEG, or WebP image with a prompt.' });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            data: parsed.data.imageBase64,
            mime_type: parsed.data.mimeType,
          },
          {
            type: 'text',
            text: `${parsed.data.prompt}\n\nReturn JSON containing a thorough Markdown analysis and up to 5 actionable follow-up tasks if relevant.`,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              analysis: { type: 'string' },
              extractedTasks: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['analysis', 'extractedTasks'],
          },
        },
      });
      res.json(
        safeParseJson(interaction.output_text, {
          analysis: (interaction.output_text || '').trim(),
          extractedTasks: [],
        })
      );
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Weekly AI Executive Review ──
  const weeklyReviewSchema = z.object({
    weekStart: z.string().max(16),
    weekEnd: z.string().max(16),
    completedTasks: z.number().int().min(0),
    openTasks: z.number().int().min(0),
    overdueTasks: z.number().int().min(0),
    focusHours: z.number().min(0),
    trackedHours: z.number().min(0),
    habitLogs: z.number().int().min(0),
    notesCount: z.number().int().min(0),
    meetingsCount: z.number().int().min(0),
    decisionsCount: z.number().int().min(0),
    highlights: z.array(z.string().max(180)).max(20).default([]),
  });

  router.post('/ai/weekly-review', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = weeklyReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid weekly review metrics.' });
      return;
    }
    const m = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are an executive performance coach writing a crisp Weekly AI Review in Markdown strictly grounded in the user\'s real metrics. Include Wins, Friction Points, and 3 Priorities for Next Week.',
        input: `Week: ${m.weekStart} to ${m.weekEnd}\n- Completed Tasks: ${m.completedTasks}\n- Open Tasks: ${m.openTasks} (${m.overdueTasks} overdue)\n- Focus Hours: ${m.focusHours}h\n- Tracked Time: ${m.trackedHours}h\n- Habit Check-ins: ${m.habitLogs}\n- Notes: ${m.notesCount}, Meetings: ${m.meetingsCount}, Decisions: ${m.decisionsCount}\n\nRecent items:\n${m.highlights.join('\n') || 'None'}`,
        store: false,
      });
      res.json({ review: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Smart Calendar Blocks AI Auto-Scheduler ──
  const smartScheduleSchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tasks: z
      .array(
        z.object({
          title: z.string().max(180),
          priority: z.string().max(20),
          dueDate: z.string().max(16).optional(),
        })
      )
      .max(25),
    existingEvents: z
      .array(
        z.object({
          title: z.string().max(180),
          startTime: z.string().max(16),
          endTime: z.string().max(16),
        })
      )
      .max(20),
  });

  router.post('/ai/smart-schedule', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = smartScheduleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid scheduling request.' });
      return;
    }
    const s = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a Smart Calendar architect. Propose up to 4 non-overlapping deep-work focus blocks between 08:00 and 19:00 avoiding existing events. Use HH:MM 24-hour times.',
        input: `Date: ${s.date}\n\nExisting Events:\n${
          s.existingEvents.map((e) => `- ${e.startTime}-${e.endTime}: ${e.title}`).join('\n') || 'None'
        }\n\nOpen Tasks:\n${
          s.tasks.map((t) => `- [${t.priority}] ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ''}`).join('\n') || 'None'
        }`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              blocks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    startTime: { type: 'string' },
                    endTime: { type: 'string' },
                    reason: { type: 'string' },
                  },
                  required: ['title', 'startTime', 'endTime', 'reason'],
                },
              },
            },
            required: ['blocks'],
          },
        },
      });
      res.json(safeParseJson(interaction.output_text, { blocks: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Project Workspace AI Advisor ──
  const projectAdvisorSchema = z.object({
    name: z.string().trim().min(1).max(160),
    description: z.string().max(1500).default(''),
    status: z.string().max(32).default('active'),
    tasks: z
      .array(z.object({ title: z.string(), status: z.string(), priority: z.string() }))
      .max(40)
      .default([]),
  });

  router.post('/ai/project-advisor', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = projectAdvisorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }
    const p = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Provide a crisp project health check and 3 highest-leverage next steps in Markdown for project "${p.name}" (${p.status}):\n${p.description}\n\nLinked tasks:\n${
          p.tasks.map((t) => `- [${t.status}/${t.priority}] ${t.title}`).join('\n') || 'None yet.'
        }`,
        store: false,
      });
      res.json({ advice: (interaction.output_text || '').trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Advanced Learning Suite (Mind Map, Exam Prep, Adaptive, Coding Tutor, Knowledge Gaps) ──
  const advancedLearningSchema = z.object({
    mode: z.enum(['mind_map', 'exam_prep', 'adaptive', 'coding_tutor', 'knowledge_gaps']),
    topic: z.string().trim().min(2).max(500),
    level: z.enum(['beginner', 'intermediate', 'advanced']).default('intermediate'),
    sourceText: z.string().max(12000).optional(),
  });

  router.post('/ai/learning-advanced', requireAuth, aiLimiter, async (req, res: Response) => {
    const parsed = advancedLearningSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid learning request.' });
      return;
    }
    const { mode, topic, level, sourceText } = parsed.data;
    const material = sourceText ? `\n\nReference Material:\n${sourceText}` : '';

    try {
      const ai = getGeminiClient();

      if (mode === 'mind_map') {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: `Generate a structured hierarchical mind map for "${topic}" (${level} level). Create 1 root node (depth 0), 4-5 primary branches (depth 1), and 2-3 leaf concepts per branch (depth 2).${material}`,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      label: { type: 'string' },
                      parentId: { type: 'string' },
                      detail: { type: 'string' },
                      depth: { type: 'integer' },
                    },
                    required: ['id', 'label', 'depth'],
                  },
                },
              },
              required: ['title', 'nodes'],
            },
          },
        });
        res.json({
          mode,
          data: safeParseJson(interaction.output_text, { title: topic, nodes: [] }),
        });
        return;
      }

      const modePrompts: Record<Exclude<typeof mode, 'mind_map'>, string> = {
        exam_prep: `Build a complete Exam Preparation Sheet for "${topic}" (${level} level): High-yield formulas/definitions, 5 likely exam questions with crisp model answers, trap mistakes to avoid, and a rapid 15-minute review checklist.${material}`,
        adaptive: `Create an Adaptive Learning Path for "${topic}" tailored to a ${level} learner: quick diagnostic self-check (3 questions), recommended learning order, interactive practice prompts, and mastery criteria to advance to the next level.${material}`,
        coding_tutor: `Act as an expert AI Coding Tutor for "${topic}" (${level} level): explain the core concept clearly, show a clean well-commented code example, explain time/space complexity or edge cases, and finish with a hands-on debugging or coding exercise with a hint.${material}`,
        knowledge_gaps: `Perform a Knowledge Gap Audit on "${topic}" (${level} level): list prerequisite concepts learners frequently miss, blind spots inside the topic, diagnostic questions to test true understanding, and targeted remediation steps.${material}`,
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: modePrompts[mode],
        store: false,
      });

      res.json({
        mode,
        data: {
          title: `${mode.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}: ${topic}`,
          markdown: (interaction.output_text || '').trim(),
        },
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  return router;
}
