import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import mammoth from 'mammoth';
import { createRequire } from 'module';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { extractUrlCitations, formatGeminiError, getGeminiClient } from './server/gemini.ts';
import {
  isQdrantConfigured,
  qdrantDeleteDocument,
  qdrantSearchChunks,
  qdrantUpsertChunks,
} from './server/qdrant.ts';
import { chunkTextWithPages, compactEmbedding, rankChunksHybrid } from './src/utils/rag.ts';
import { buildStepLog, routeGoalToAgent, shouldRetryAgent } from './src/utils/agents.ts';
import { isAllowedDocumentFile, MAX_UPLOAD_BYTES } from './src/utils/validation.ts';
import { registerExtendedRoutes } from './server/extendedRoutes.ts';
import { registerOsRoutes } from './server/osRoutes.ts';
import { registerInnovationRoutes } from './server/innovationRoutes.ts';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ID = firebaseConfig.projectId;
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

interface AuthedRequest extends Request {
  user?: { uid: string; email?: string };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid) {
      res.status(401).json({ error: 'Invalid authentication token subject.' });
      return;
    }
    req.user = {
      uid,
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token. Please sign in again.' });
  }
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Global security headers (avoid X-Frame-Options because AI Studio renders in an iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again.' },
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI rate limit reached. Please wait a minute.' },
});

app.use('/api', apiLimiter);
app.use('/api', registerExtendedRoutes({ requireAuth, aiLimiter }));
app.use('/api', registerOsRoutes({ requireAuth, aiLimiter }));
app.use('/api', registerInnovationRoutes({ requireAuth, aiLimiter }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    vectorBackend: isQdrantConfigured() ? 'qdrant' : 'firestore',
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Helper: safe embedding batch with graceful fallback when embedding model rejects batch
async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();
  const vectors: number[][] = [];
  const batchSize = 8;
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: slice,
    });
    const embeddings = result.embeddings ?? [];
    for (let j = 0; j < slice.length; j++) {
      const raw = embeddings[j]?.values ?? [];
      vectors.push(compactEmbedding(raw, 256));
    }
  }
  return vectors;
}

// ── Streaming AI Chat Assistant with Memory, RAG Context & Structured Action Suggestions ──
const chatStreamSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) }))
    .max(20)
    .default([]),
  model: z.enum(['gemini-helium', 'gemini-3.5-flash-lite']).default('gemini-helium'),
  responseStyle: z.enum(['concise', 'balanced', 'detailed']).default('balanced'),
  memories: z.array(z.string().max(500)).max(20).default([]),
  documentContext: z
    .array(
      z.object({
        documentId: z.string().max(128).optional(),
        documentName: z.string().max(255),
        pageNumber: z.number().optional(),
        text: z.string().max(2000),
        score: z.number().optional(),
      })
    )
    .max(8)
    .default([]),
  tasksSummary: z.string().max(2000).optional(),
});

app.post('/api/chat/stream', requireAuth, aiLimiter, async (req: AuthedRequest, res: Response) => {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat request.', details: parsed.error.flatten() });
    return;
  }

  const { message, history, model, responseStyle, memories, documentContext, tasksSummary } = parsed.data;

  const styleGuide =
    responseStyle === 'concise'
      ? 'Keep responses sharp, scannable, and brief.'
      : responseStyle === 'detailed'
      ? 'Provide thorough, well-structured explanations with clear markdown tables or bullet points when helpful.'
      : 'Keep responses clear, structured, and practically actionable using concise markdown.';

  const memoryBlock = memories.length
    ? `\n\nActive User Memories (personalize silently when relevant):\n${memories.map((m) => `- ${m}`).join('\n')}`
    : '';

  const docsBlock = documentContext.length
    ? `\n\nRetrieved Document Context (cite as [DocumentName, p.X] when used):\n${documentContext
        .map(
          (d, idx) =>
            `[${idx + 1}] ${d.documentName} (Page ${d.pageNumber ?? 1}):\n${d.text}`
        )
        .join('\n\n')}`
    : '';

  const tasksBlock = tasksSummary ? `\n\nCurrent Workspace Snapshot:\n${tasksSummary}` : '';

  const systemInstruction = `You are LifeOS AI, a personal AI operating system assistant. ${styleGuide}${memoryBlock}${docsBlock}${tasksBlock}

Whenever the user asks to plan, schedule, create tasks, or remember a fact, include a crisp answer (e.g. a Markdown table for study plans or schedules). At the very end of your response, you MAY optionally suggest concrete actions ONLY inside a single fenced block formatted exactly as:
\`\`\`lifeos-actions
[{"actionType":"create_task","label":"Add: Task Title","payload":{"title":"Task Title","description":"Brief detail","priority":"medium","category":"Study","dueDate":"YYYY-MM-DD"}}]
\`\`\`
Allowed actionType values: "create_task", "create_event", "save_memory". Never claim an action is already executed; tell the user they can click to approve/add it.`;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const ai = getGeminiClient();
    const transcript = [
      ...history.map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`),
      `User: ${message}`,
    ].join('\n\n');

    const stream = await ai.interactions.create({
      model,
      input: history.length > 0 ? transcript : message,
      system_instruction: systemInstruction,
      stream: true,
      store: false,
    });

    let fullText = '';
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        sendEvent('delta', { text: event.delta.text });
      }
    }

    const citations = documentContext.map((d) => ({
      documentId: d.documentId,
      documentName: d.documentName,
      pageNumber: d.pageNumber ?? 1,
      excerpt: d.text.slice(0, 180),
      score: d.score,
    }));

    sendEvent('done', {
      fullText,
      citations,
    });
    res.end();
  } catch (error) {
    const mapped = formatGeminiError(error);
    sendEvent('error', { message: mapped.message });
    res.end();
  }
});

// ── Document Upload, Extraction, Chunking & Embedding (RAG Ingestion) ──
app.post(
  '/api/documents/extract',
  requireAuth,
  aiLimiter,
  upload.single('file'),
  async (req: AuthedRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a PDF, DOCX, TXT, or MD file to upload.' });
        return;
      }

      const fileCheck = isAllowedDocumentFile(file.originalname, file.size);
      if (!fileCheck.ok) {
        res.status(400).json({ error: fileCheck.error });
        return;
      }

      const lowerName = file.originalname.toLowerCase();
      let extractedText = '';
      let pageCount = 1;

      if (lowerName.endsWith('.pdf')) {
        const pdfParse = require('pdf-parse') as (
          buf: Buffer
        ) => Promise<{ text: string; numpages?: number }>;
        const pdfData = await pdfParse(file.buffer);
        extractedText = pdfData.text || '';
        pageCount = Math.max(1, pdfData.numpages || 1);
      } else if (lowerName.endsWith('.docx')) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        extractedText = result.value || '';
        pageCount = Math.max(1, Math.ceil(extractedText.length / 2400));
      } else {
        extractedText = file.buffer.toString('utf8');
        pageCount = Math.max(1, Math.ceil(extractedText.length / 2400));
      }

      const chunks = chunkTextWithPages({
        text: extractedText,
        chunkSize: 1000,
        overlap: 160,
        charsPerPage: Math.max(1500, Math.ceil(Math.max(1, extractedText.length) / pageCount)),
      });

      if (chunks.length === 0) {
        res.status(400).json({
          error: 'No readable text could be extracted from this file. Scanned image-only PDFs are not supported.',
        });
        return;
      }

      const cappedChunks = chunks.slice(0, 40);
      const vectors = await embedTexts(cappedChunks.map((c) => c.text));

      const ai = getGeminiClient();
      const preview = cappedChunks
        .slice(0, 3)
        .map((c) => c.text)
        .join('\n\n')
        .slice(0, 3500);

      let summary = '';
      try {
        const summaryRes = await ai.interactions.create({
          model: 'gemini-helium',
          input: `Summarize the key topics of this document in 2 crisp sentences (no preamble):\n\n${preview}`,
          store: false,
          generation_config: { thinking_level: 'low' },
        });
        summary = (summaryRes.output_text || '').trim().slice(0, 1500);
      } catch {
        summary = preview.slice(0, 260);
      }

      const documentId = `doc_${crypto.randomBytes(8).toString('hex')}`;
      const usedQdrant = await qdrantUpsertChunks(
        cappedChunks.map((c, idx) => ({
          id: `${documentId}_${idx}`,
          vector: vectors[idx] || [],
          payload: {
            userId: req.user!.uid,
            documentId,
            documentName: file.originalname,
            chunkIndex: c.chunkIndex,
            pageNumber: c.pageNumber,
            text: c.text,
          },
        }))
      );

      res.json({
        documentId,
        name: file.originalname,
        mimeType: file.mimetype || 'application/octet-stream',
        sizeBytes: file.size,
        pageCount,
        summary,
        vectorBackend: usedQdrant ? 'qdrant' : 'firestore',
        chunks: cappedChunks.map((c, idx) => ({
          chunkIndex: c.chunkIndex,
          pageNumber: c.pageNumber,
          text: c.text,
          embedding: vectors[idx] || [],
        })),
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

// ── Optional Qdrant Cleanup on Document Delete ──
app.delete('/api/qdrant/documents/:docId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const docId = String(req.params.docId || '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
    res.status(400).json({ error: 'Invalid document ID.' });
    return;
  }
  const deleted = await qdrantDeleteDocument(req.user!.uid, docId);
  res.json({ ok: true, qdrantDeleted: deleted });
});

// ── RAG Embedding Query & Grounded Question Answering ──
const docAskSchema = z.object({
  question: z.string().trim().min(2).max(2000),
  documentId: z.string().max(128).optional(),
  chunks: z
    .array(
      z.object({
        id: z.string().max(128),
        documentId: z.string().max(128),
        documentName: z.string().max(255),
        chunkIndex: z.number(),
        pageNumber: z.number(),
        text: z.string().max(4000),
        embedding: z.array(z.number()).max(512).default([]),
      })
    )
    .max(200)
    .default([]),
});

app.post('/api/documents/ask', requireAuth, aiLimiter, async (req: AuthedRequest, res: Response) => {
  const parsed = docAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid document question payload.' });
    return;
  }

  const { question, documentId, chunks } = parsed.data;
  try {
    const [queryEmbedding] = await embedTexts([question]);
    let retrieved: Array<{
      documentId: string;
      documentName: string;
      pageNumber: number;
      text: string;
      score: number;
    }> = [];

    const qdrantHits = await qdrantSearchChunks(req.user!.uid, queryEmbedding, {
      documentId,
      topK: 5,
    });

    if (qdrantHits && qdrantHits.length > 0) {
      retrieved = qdrantHits.map((hit) => ({
        documentId: hit.payload.documentId,
        documentName: hit.payload.documentName,
        pageNumber: hit.payload.pageNumber,
        text: hit.payload.text,
        score: Number(hit.score.toFixed(4)),
      }));
    } else {
      retrieved = rankChunksHybrid(question, queryEmbedding, chunks, {
        documentId,
        topK: 5,
        minScore: 0.01,
      });
    }

    if (retrieved.length === 0) {
      res.json({
        answer: 'I could not find relevant passages in your uploaded documents for that question. Try uploading a document or phrasing your question differently.',
        citations: [],
      });
      return;
    }

    const contextText = retrieved
      .map((r, i) => `Source [${i + 1}] — ${r.documentName} (Page ${r.pageNumber}):\n${r.text}`)
      .join('\n\n---\n\n');

    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a grounded RAG assistant. Answer strictly using the provided document sources. Cite sources inline as [1], [2], etc. If the answer is not present in the sources, state that clearly without guessing.',
      input: `Sources:\n${contextText}\n\nQuestion: ${question}`,
      store: false,
    });

    res.json({
      answer: (interaction.output_text || '').trim(),
      citations: retrieved.map((r) => ({
        documentId: r.documentId,
        documentName: r.documentName,
        pageNumber: r.pageNumber,
        excerpt: r.text.slice(0, 220),
        score: r.score,
      })),
    });
  } catch (error) {
    const mapped = formatGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ── Supervisor Multi-Agent Orchestrator with Tool Grounding & Human Approval Proposals ──
const agentRunSchema = z.object({
  agentKey: z.enum(['planner', 'research', 'document', 'productivity', 'supervisor']),
  goal: z.string().trim().min(3).max(1000),
  maxRetries: z.number().int().min(0).max(3).default(2),
  requiresApproval: z.boolean().default(true),
  context: z
    .object({
      tasksSummary: z.string().max(3000).optional(),
      eventsSummary: z.string().max(2000).optional(),
      memories: z.array(z.string().max(300)).max(15).optional(),
      docSnippets: z
        .array(z.object({ documentName: z.string(), pageNumber: z.number(), text: z.string().max(1500) }))
        .max(6)
        .optional(),
    })
    .optional(),
});

app.post('/api/agents/run', requireAuth, aiLimiter, async (req: AuthedRequest, res: Response) => {
  const parsed = agentRunSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agent run request.' });
    return;
  }

  const { agentKey, goal, maxRetries, requiresApproval, context } = parsed.data;
  const resolvedAgent = agentKey === 'supervisor' ? routeGoalToAgent(goal) : agentKey;
  const steps = [
    buildStepLog(
      'plan',
      'supervisor',
      agentKey === 'supervisor'
        ? `Classified goal and routed execution to the ${resolvedAgent} agent.`
        : `Dispatched request directly to the ${resolvedAgent} agent.`
    ),
  ];

  const ai = getGeminiClient();
  let retryCount = 0;

  while (true) {
    try {
      const memoriesBlock = context?.memories?.length
        ? `\nMemories:\n${context.memories.map((m) => `- ${m}`).join('\n')}`
        : '';
      const tasksBlock = context?.tasksSummary ? `\nOpen Tasks:\n${context.tasksSummary}` : '';
      const eventsBlock = context?.eventsSummary ? `\nUpcoming Schedule:\n${context.eventsSummary}` : '';
      const docsBlock = context?.docSnippets?.length
        ? `\nDocument Excerpts:\n${context.docSnippets
            .map((d) => `[${d.documentName}, p.${d.pageNumber}] ${d.text}`)
            .join('\n\n')}`
        : '';

      if (resolvedAgent === 'research') {
        steps.push(buildStepLog('tool', 'research', 'Invoking Google Search grounding tool for live sources.'));
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are the LifeOS Research Agent. Produce a concise, well-structured research brief with key takeaways, comparisons, and verified facts grounded in search results.',
          input: `Research goal: ${goal}${memoriesBlock}`,
          tools: [{ type: 'google_search' }],
          store: false,
        });
        const citations = extractUrlCitations(interaction.steps);
        steps.push(
          buildStepLog(
            'execute',
            'research',
            `Synthesized briefing with ${citations.length} grounded web source${citations.length === 1 ? '' : 's'}.`
          )
        );
        steps.push(buildStepLog('done', 'supervisor', 'Workflow completed cleanly.'));
        res.json({
          agentKey: resolvedAgent,
          status: 'completed',
          output: (interaction.output_text || '').trim(),
          steps,
          retryCount,
          citations,
          proposedApprovals: [],
        });
        return;
      }

      steps.push(buildStepLog('execute', resolvedAgent, 'Generating structured plan and action proposals.'));

      const roleInstructions: Record<string, string> = {
        planner:
          'You are the LifeOS Planner Agent. Break the goal into clear steps and propose concrete tasks or calendar events for human approval.',
        document:
          'You are the LifeOS Document Agent. Synthesize insights strictly from the provided document excerpts with page citations, and propose helpful follow-up memories or tasks.',
        productivity:
          'You are the LifeOS Productivity Agent. Analyze open tasks and schedule, spot bottlenecks, and suggest high-leverage task or calendar adjustments.',
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: `${roleInstructions[resolvedAgent]}\nAlways return JSON matching the requested schema. Include realistic dates in YYYY-MM-DD format when proposing calendar events.`,
        input: `Goal: ${goal}${memoriesBlock}${tasksBlock}${eventsBlock}${docsBlock}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string', description: 'Markdown formatted execution report.' },
              proposedActions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    actionType: { type: 'string', enum: ['create_task', 'create_event', 'save_memory'] },
                    title: { type: 'string' },
                    description: { type: 'string' },
                    priority: { type: 'string', enum: ['low', 'medium', 'high'] },
                    category: { type: 'string' },
                    dueDate: { type: 'string' },
                    startTime: { type: 'string' },
                    endTime: { type: 'string' },
                  },
                  required: ['actionType', 'title', 'description'],
                },
              },
            },
            required: ['summary', 'proposedActions'],
          },
        },
      });

      const rawJson = (interaction.output_text || '{}').trim();
      const result = JSON.parse(rawJson) as {
        summary?: string;
        proposedActions?: Array<Record<string, unknown>>;
      };

      const proposedApprovals = (result.proposedActions ?? []).slice(0, 5).map((a) => ({
        actionType:
          a.actionType === 'create_event' || a.actionType === 'save_memory'
            ? a.actionType
            : 'create_task',
        title: String(a.title || 'Proposed Action').slice(0, 180),
        description: String(a.description || '').slice(0, 800),
        payload: {
          title: String(a.title || 'Proposed Action').slice(0, 180),
          description: String(a.description || '').slice(0, 800),
          priority: a.priority === 'high' || a.priority === 'low' ? a.priority : 'medium',
          category: String(a.category || 'Agent Plan').slice(0, 60),
          dueDate: typeof a.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.dueDate) ? a.dueDate : undefined,
          startTime: typeof a.startTime === 'string' ? a.startTime.slice(0, 16) : '09:00',
          endTime: typeof a.endTime === 'string' ? a.endTime.slice(0, 16) : '10:00',
        },
      }));

      const needsReview = requiresApproval && proposedApprovals.length > 0;
      steps.push(
        buildStepLog(
          needsReview ? 'approval' : 'done',
          'supervisor',
          needsReview
            ? `Queued ${proposedApprovals.length} consequential action${proposedApprovals.length === 1 ? '' : 's'} for human approval.`
            : 'Agent execution completed without pending actions.'
        )
      );

      res.json({
        agentKey: resolvedAgent,
        status: needsReview ? 'awaiting_approval' : 'completed',
        output: result.summary || 'Completed agent execution.',
        steps,
        retryCount,
        citations: [],
        proposedApprovals,
      });
      return;
    } catch (error) {
      if (shouldRetryAgent(retryCount, maxRetries)) {
        retryCount += 1;
        steps.push(
          buildStepLog('retry', resolvedAgent, `Attempt failed; retrying (${retryCount}/${maxRetries}).`)
        );
        continue;
      }
      const mapped = formatGeminiError(error);
      steps.push(buildStepLog('error', resolvedAgent, mapped.message));
      res.status(mapped.status).json({
        error: mapped.message,
        steps,
        retryCount,
      });
      return;
    }
  }
});

// ── AI Learning Assistant (Notes, Quiz, Flashcards, Explain) ──
const learningSchema = z.object({
  mode: z.enum(['notes', 'quiz', 'flashcards', 'explain']),
  topic: z.string().trim().min(2).max(500),
  style: z.enum(['concise', 'detailed', 'exam-prep']).default('detailed'),
  sourceText: z.string().max(12000).optional(),
  sourceDocName: z.string().max(255).optional(),
});

app.post('/api/learning/generate', requireAuth, aiLimiter, async (req: AuthedRequest, res: Response) => {
  const parsed = learningSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid learning request.' });
    return;
  }

  const { mode, topic, style, sourceText } = parsed.data;
  const material = sourceText ? `\n\nStudy Material:\n${sourceText}` : '';

  try {
    const ai = getGeminiClient();

    if (mode === 'quiz') {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Create a 5-question multiple-choice quiz on "${topic}" (${style} difficulty).${material}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['title', 'questions'],
          },
        },
      });
      res.json({ mode, data: JSON.parse(interaction.output_text || '{}') });
      return;
    }

    if (mode === 'flashcards') {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Create 8 high-retention study flashcards (concise front question/term and clear back answer) on "${topic}".${material}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              cards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    front: { type: 'string' },
                    back: { type: 'string' },
                  },
                  required: ['front', 'back'],
                },
              },
            },
            required: ['title', 'cards'],
          },
        },
      });
      res.json({ mode, data: JSON.parse(interaction.output_text || '{}') });
      return;
    }

    const prompt =
      mode === 'notes'
        ? `Generate structured ${style} study notes in Markdown for "${topic}". Include Key Definitions, Core Concepts, and Quick Summary.${material}`
        : `Explain "${topic}" clearly using first-principles intuition, an everyday analogy, a step-by-step breakdown, and one common misconception to avoid.${material}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      store: false,
    });

    res.json({
      mode,
      data: {
        title: `${mode === 'notes' ? 'Notes' : 'Explanation'}: ${topic}`,
        markdown: (interaction.output_text || '').trim(),
      },
    });
  } catch (error) {
    const mapped = formatGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Express JSON error guard for multer / bad JSON
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ error: 'File exceeds the 10 MB upload limit.' });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : 'Unexpected server error.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`LifeOS AI server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
