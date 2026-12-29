// server.ts
import "dotenv/config";
import express from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import mammoth from "mammoth";
import { createRequire } from "module";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z as z5 } from "zod";
import { createServer as createViteServer } from "vite";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "solid-apex-0drm3",
  appId: "1:52411599537:web:e8c92e7500bb10018a7090",
  apiKey: "AIzaSyA0YH1Ct9HQiNeLSEOmezUHAggqNXSqISI",
  authDomain: "solid-apex-0drm3.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-d0d54215-9f91-47bb-a621-418f972bd1dc",
  storageBucket: "solid-apex-0drm3.firebasestorage.app",
  messagingSenderId: "52411599537",
  measurementId: "",
  oAuthClientId: "52411599537-4e1rafm696rd59ildsrgmci80fktk5kg.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";
var cachedClient = null;
var cachedAudioClient = null;
function getGeminiClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("Gemini API key is not configured on the server.");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient;
}
function getAudioGeminiClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("Gemini API key is not configured on the server.");
  }
  if (!cachedAudioClient) {
    cachedAudioClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedAudioClient;
}
function formatGeminiError(error) {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("not configured")) {
    return { status: 401, message: "AI service key is missing or invalid. Please check your configuration in Settings > Secrets." };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429")) {
    return { status: 429, message: "AI rate limit reached. Please wait a moment and try again." };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return { status: 404, message: "Requested AI model could not be found." };
  }
  return { status: 500, message: raw.slice(0, 260) || "AI request failed." };
}
function extractUrlCitations(steps) {
  const sources = [];
  const seen = /* @__PURE__ */ new Set();
  if (!Array.isArray(steps)) return sources;
  for (const step of steps) {
    if (step && typeof step === "object" && step.type === "model_output") {
      const content = step.content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block && typeof block === "object" && block.type === "text") {
          const annotations = block.annotations;
          if (!Array.isArray(annotations)) continue;
          for (const ann of annotations) {
            if (ann && typeof ann === "object" && ann.type === "url_citation" && typeof ann.url === "string") {
              const url = ann.url;
              if (!seen.has(url)) {
                seen.add(url);
                sources.push({ url, title: ann.title });
              }
            }
          }
        }
      }
    }
  }
  return sources;
}

// server/qdrant.ts
function isQdrantConfigured() {
  return Boolean(process.env.QDRANT_URL && process.env.QDRANT_URL.trim().length > 0);
}
function getBaseUrl() {
  return (process.env.QDRANT_URL || "").trim().replace(/\/+$/, "");
}
function getCollectionName() {
  return (process.env.QDRANT_COLLECTION || "lifeos_chunks").trim();
}
function getHeaders() {
  const headers = { "Content-Type": "application/json" };
  if (process.env.QDRANT_API_KEY) {
    headers["api-key"] = process.env.QDRANT_API_KEY;
  }
  return headers;
}
async function ensureCollection(vectorSize) {
  const base = getBaseUrl();
  const col = encodeURIComponent(getCollectionName());
  const check = await fetch(`${base}/collections/${col}`, { headers: getHeaders() });
  if (check.ok) return;
  await fetch(`${base}/collections/${col}`, {
    method: "PUT",
    headers: getHeaders(),
    body: JSON.stringify({
      vectors: { size: vectorSize, distance: "Cosine" }
    })
  });
}
async function qdrantUpsertChunks(points) {
  if (!isQdrantConfigured() || points.length === 0) return false;
  try {
    await ensureCollection(points[0].vector.length);
    const base = getBaseUrl();
    const col = encodeURIComponent(getCollectionName());
    const res = await fetch(`${base}/collections/${col}/points?wait=true`, {
      method: "PUT",
      headers: getHeaders(),
      body: JSON.stringify({ points })
    });
    return res.ok;
  } catch (err) {
    console.warn("Qdrant upsert skipped:", err instanceof Error ? err.message : err);
    return false;
  }
}
async function qdrantSearchChunks(userId, vector, options) {
  if (!isQdrantConfigured() || vector.length === 0) return null;
  try {
    const base = getBaseUrl();
    const col = encodeURIComponent(getCollectionName());
    const must = [{ key: "userId", match: { value: userId } }];
    if (options?.documentId) {
      must.push({ key: "documentId", match: { value: options.documentId } });
    }
    const res = await fetch(`${base}/collections/${col}/points/search`, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify({
        vector,
        limit: options?.topK ?? 5,
        with_payload: true,
        filter: { must }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data.result) ? data.result : [];
  } catch (err) {
    console.warn("Qdrant search skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}
async function qdrantDeleteDocument(userId, documentId) {
  if (!isQdrantConfigured()) return false;
  try {
    const base = getBaseUrl();
    const col = encodeURIComponent(getCollectionName());
    const res = await fetch(`${base}/collections/${col}/points/delete?wait=true`, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify({
        filter: {
          must: [
            { key: "userId", match: { value: userId } },
            { key: "documentId", match: { value: documentId } }
          ]
        }
      })
    });
    return res.ok;
  } catch (err) {
    console.warn("Qdrant delete skipped:", err instanceof Error ? err.message : err);
    return false;
  }
}

// src/utils/rag.ts
function normalizeDocumentText(raw) {
  return raw.replace(/\r\n/g, "\n").replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}
function chunkTextWithPages({
  text,
  chunkSize = 1100,
  overlap = 180,
  charsPerPage = 2400
}) {
  const cleaned = normalizeDocumentText(text);
  if (!cleaned) return [];
  const safeChunkSize = Math.max(200, Math.min(3600, chunkSize));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeChunkSize * 0.4), overlap));
  const step = Math.max(100, safeChunkSize - safeOverlap);
  const chunks = [];
  let cursor = 0;
  let index = 0;
  while (cursor < cleaned.length && index < 200) {
    let end = Math.min(cleaned.length, cursor + safeChunkSize);
    if (end < cleaned.length) {
      const windowStart = cursor + Math.floor(safeChunkSize * 0.55);
      const paragraphBreak = cleaned.lastIndexOf("\n\n", end);
      const sentenceBreak = cleaned.lastIndexOf(". ", end);
      if (paragraphBreak >= windowStart) {
        end = paragraphBreak;
      } else if (sentenceBreak >= windowStart) {
        end = sentenceBreak + 1;
      }
    }
    const slice = cleaned.slice(cursor, end).trim();
    if (slice.length > 0) {
      chunks.push({
        chunkIndex: index,
        pageNumber: Math.max(1, Math.floor(cursor / charsPerPage) + 1),
        text: slice
      });
      index += 1;
    }
    if (end >= cleaned.length) break;
    cursor = Math.max(cursor + 1, end - safeOverlap);
    if (cursor < step * index && index > 1 && end - safeOverlap <= cursor - 1) {
      cursor = end;
    }
  }
  return chunks;
}
function compactEmbedding(vector, dims = 256) {
  if (!Array.isArray(vector) || vector.length === 0) return [];
  const slice = vector.slice(0, Math.min(dims, vector.length));
  let normSq = 0;
  for (const val of slice) {
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq) || 1;
  return slice.map((val) => Number((val / norm).toFixed(5)));
}
function cosineSimilarity(a, b) {
  if (!a.length || !b.length) return 0;
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return dot / denom;
}
function lexicalScore(query, text) {
  const qTokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  if (!qTokens.length) return 0;
  const lower = text.toLowerCase();
  let matches = 0;
  for (const token of qTokens) {
    if (lower.includes(token)) matches += 1;
  }
  return matches / qTokens.length;
}
function rankChunksHybrid(query, queryEmbedding, chunks, options) {
  const topK = options?.topK ?? 5;
  const minScore = options?.minScore ?? 0.05;
  const filtered = options?.documentId ? chunks.filter((c) => c.documentId === options.documentId) : chunks;
  return filtered.map((chunk) => {
    const vec = queryEmbedding.length && chunk.embedding?.length ? cosineSimilarity(queryEmbedding, chunk.embedding) : 0;
    const lex = lexicalScore(query, chunk.text);
    const score = queryEmbedding.length && chunk.embedding?.length ? vec * 0.78 + lex * 0.22 : lex;
    return { ...chunk, score: Number(score.toFixed(4)) };
  }).filter((c) => c.score >= minScore).sort((a, b) => b.score - a.score).slice(0, topK);
}

// src/utils/agents.ts
function shouldRetryAgent(retryCount, maxRetries) {
  return retryCount < Math.max(0, Math.min(5, maxRetries));
}
function routeGoalToAgent(goal) {
  const text = goal.toLowerCase();
  if (/(document|pdf|notes|file|paper|report|cite|upload|rag)/.test(text)) {
    return "document";
  }
  if (/(research|compare|latest|search|trend|news|benchmark|market|what is)/.test(text)) {
    return "research";
  }
  if (/(audit|workload|overdue|focus|habit|productivity|review my week|bottleneck|balance)/.test(text)) {
    return "productivity";
  }
  return "planner";
}
function buildStepLog(phase, agent, message, timestamp = (/* @__PURE__ */ new Date()).toISOString()) {
  return { timestamp, phase, agent, message: message.slice(0, 400) };
}

// src/utils/validation.ts
import { z } from "zod";
var ALLOWED_DOC_EXTENSIONS = [".pdf", ".docx", ".txt", ".md"];
var MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
var taskSchema = z.object({
  title: z.string().trim().min(1, "Task title is required").max(200),
  description: z.string().trim().max(1500).default(""),
  status: z.enum(["todo", "in_progress", "completed"]).default("todo"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  dueDate: z.string().trim().max(32).optional(),
  category: z.string().trim().min(1).max(64).default("General"),
  focusMinutes: z.number().min(0).max(1440).optional()
});
var eventSchema = z.object({
  title: z.string().trim().min(1, "Event title is required").max(200),
  description: z.string().trim().max(1e3).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  startTime: z.string().trim().min(1).max(16),
  endTime: z.string().trim().min(1).max(16),
  color: z.enum(["violet", "blue", "emerald", "amber", "rose"]).default("violet"),
  location: z.string().trim().max(200).optional()
});
var memorySchema = z.object({
  content: z.string().trim().min(2, "Memory content is required").max(1e3),
  category: z.enum(["preference", "goal", "fact", "workflow"]).default("fact"),
  importance: z.number().int().min(1).max(5).default(3),
  source: z.string().trim().max(120).default("Manual entry"),
  active: z.boolean().default(true)
});
function isAllowedDocumentFile(filename, sizeBytes) {
  if (sizeBytes <= 0) {
    return { ok: false, error: "File appears to be empty." };
  }
  if (sizeBytes > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "File exceeds the 10 MB upload limit." };
  }
  const lower = filename.toLowerCase();
  const validExt = ALLOWED_DOC_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!validExt) {
    return { ok: false, error: "Unsupported file type. Upload PDF, DOCX, TXT, or MD files." };
  }
  return { ok: true };
}

// server/extendedRoutes.ts
import { Router } from "express";
import { z as z2 } from "zod";
function safeParseJson(raw, fallback) {
  try {
    return JSON.parse((raw || "").trim());
  } catch {
    return fallback;
  }
}
function registerExtendedRoutes(opts) {
  const router = Router();
  const { requireAuth: requireAuth2, aiLimiter: aiLimiter2 } = opts;
  const briefingSchema = z2.object({
    date: z2.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tasksSummary: z2.string().max(4e3).default(""),
    eventsSummary: z2.string().max(3e3).default(""),
    habitsSummary: z2.string().max(2e3).default(""),
    goalsSummary: z2.string().max(2e3).default(""),
    memories: z2.array(z2.string().max(400)).max(15).default([]),
    focusMinutesToday: z2.number().min(0).max(1440).default(0),
    pendingApprovals: z2.number().int().min(0).max(100).default(0)
  });
  router.post("/ai/briefing", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = briefingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid briefing request." });
      return;
    }
    const d = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are the LifeOS AI Daily Command Center. Return JSON matching the schema. Produce an energizing, realistic, strictly data-grounded daily briefing with zero invented items.",
        input: `Date: ${d.date}
Focus minutes logged today: ${d.focusMinutesToday}
Pending agent approvals: ${d.pendingApprovals}

Open Tasks:
${d.tasksSummary || "None"}

Events:
${d.eventsSummary || "None"}

Habits:
${d.habitsSummary || "None"}

Goals:
${d.goalsSummary || "None"}

Memories:
${d.memories.join("\n") || "None"}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              briefing: { type: "string", description: "Concise Markdown briefing with top priorities, schedule advice, and momentum check." },
              focusPriority: { type: "string", description: "Single most important action for today." }
            },
            required: ["briefing", "focusPriority"]
          }
        }
      });
      const json = safeParseJson(interaction.output_text, {
        briefing: (interaction.output_text || "").trim(),
        focusPriority: ""
      });
      res.json(json);
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const transcribeSchema = z2.object({
    audioBase64: z2.string().min(20).max(8e6),
    mimeType: z2.string().regex(/^audio\/[a-zA-Z0-9.+-]+$/).default("audio/webm")
  });
  router.post("/voice/transcribe", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = transcribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid audio payload." });
      return;
    }
    try {
      const audioAi = getAudioGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
          { type: "audio", data: parsed.data.audioBase64, mime_type: parsed.data.mimeType },
          { type: "text", text: "Transcribe this audio accurately without extra commentary." }
        ],
        store: false
      });
      res.json({ transcript: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const ttsSchema = z2.object({
    text: z2.string().trim().min(1).max(1600),
    voice: z2.enum(["Kore", "Puck", "Charon", "Fenrir", "Zephyr"]).default("Kore")
  });
  router.post("/voice/tts", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = ttsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid speech synthesis request." });
      return;
    }
    try {
      const audioAi = getAudioGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text: parsed.data.text,
            annotations: [{ type: "speech_metadata", style: "Clear, calm, helpful assistant" }]
          }
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [{ language: "en-US", voice: parsed.data.voice }]
        },
        store: false
      });
      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: "No audio returned by speech model." });
        return;
      }
      res.json({ audioBase64: audio.data, mimeType: audio.mime_type || "audio/wav" });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const summarizeNoteSchema = z2.object({
    title: z2.string().trim().min(1).max(200),
    content: z2.string().trim().min(10).max(16e3)
  });
  router.post("/ai/summarize-note", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = summarizeNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Add at least 10 characters to summarize this note." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Summarize the note "${parsed.data.title}" and extract tags plus actionable next steps.

${parsed.data.content}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              tags: { type: "array", items: { type: "string" } },
              actionItems: { type: "array", items: { type: "string" } }
            },
            required: ["summary", "tags", "actionItems"]
          }
        }
      });
      res.json(safeParseJson(interaction.output_text, { summary: "", tags: [], actionItems: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const meetingSchema = z2.object({
    title: z2.string().trim().min(1).max(200),
    transcript: z2.string().trim().min(20).max(24e3)
  });
  router.post("/ai/meeting-extract", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = meetingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Provide a meeting transcript of at least 20 characters." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Analyze this meeting transcript titled "${parsed.data.title}" and extract a clear executive summary, key decisions, and concrete action items.

${parsed.data.transcript}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              decisions: { type: "array", items: { type: "string" } },
              actionItems: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    owner: { type: "string" },
                    priority: { type: "string", enum: ["low", "medium", "high"] }
                  },
                  required: ["title", "priority"]
                }
              }
            },
            required: ["summary", "decisions", "actionItems"]
          }
        }
      });
      res.json(safeParseJson(interaction.output_text, { summary: "", decisions: [], actionItems: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const goalCoachSchema = z2.object({
    title: z2.string().trim().min(2).max(200),
    description: z2.string().max(1500).default(""),
    category: z2.string().max(64).default("Personal"),
    targetDate: z2.string().max(16).optional(),
    existingMilestones: z2.array(z2.string().max(200)).max(20).default([])
  });
  router.post("/ai/goal-coach", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = goalCoachSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid goal coach request." });
      return;
    }
    const g = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `You are an empathetic, pragmatic Goal Coach. For goal "${g.title}" (${g.category}, target ${g.targetDate || "flexible"}): ${g.description}
Existing milestones: ${g.existingMilestones.join("; ") || "None"}
Suggest 5 realistic milestones and a concise coaching plan.`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              advice: { type: "string" },
              milestones: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    dueDate: { type: "string" }
                  },
                  required: ["title"]
                }
              }
            },
            required: ["advice", "milestones"]
          }
        }
      });
      res.json(safeParseJson(interaction.output_text, { advice: "", milestones: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const researchSchema = z2.object({
    query: z2.string().trim().min(3).max(600),
    collection: z2.string().max(80).default("General"),
    savedNotes: z2.string().max(3e3).optional()
  });
  router.post("/ai/research", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = researchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a research topic of at least 3 characters." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are the LifeOS Research Workspace synthesizer. Produce a clear, structured briefing in Markdown with key findings, open questions, and comparisons grounded in search results.",
        input: `Research topic (${parsed.data.collection}): ${parsed.data.query}${parsed.data.savedNotes ? `

Existing user notes:
${parsed.data.savedNotes}` : ""}`,
        tools: [{ type: "google_search" }],
        store: false
      });
      const sources = extractUrlCitations(interaction.steps);
      res.json({
        synthesis: (interaction.output_text || "").trim(),
        sources
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const workflowRunSchema = z2.object({
    name: z2.string().trim().min(1).max(160),
    requiresApproval: z2.boolean().default(true),
    steps: z2.array(
      z2.object({
        id: z2.string().max(64),
        type: z2.enum(["trigger", "ai_prompt", "condition", "action_task", "action_memory"]),
        label: z2.string().max(120),
        config: z2.string().max(1500)
      })
    ).min(1).max(16),
    workspaceContext: z2.string().max(5e3).default("")
  });
  router.post("/ai/workflow-run", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = workflowRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid workflow definition." });
      return;
    }
    const wf = parsed.data;
    try {
      const ai = getGeminiClient();
      const pipeline = wf.steps.map((s, idx) => `${idx + 1}. [${s.type}] ${s.label}: ${s.config}`).join("\n");
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are the LifeOS Workflow Automation engine. Execute the workflow pipeline step-by-step against the provided workspace context. Never claim external actions already happened; emit proposedActions for any action_task or action_memory nodes so the user can approve them.",
        input: `Workflow: ${wf.name}

Pipeline:
${pipeline}

Workspace Context:
${wf.workspaceContext || "No workspace items provided."}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              output: { type: "string" },
              trace: { type: "array", items: { type: "string" } },
              proposedActions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    actionType: { type: "string", enum: ["create_task", "save_memory"] },
                    title: { type: "string" },
                    description: { type: "string" }
                  },
                  required: ["actionType", "title", "description"]
                }
              }
            },
            required: ["output", "trace", "proposedActions"]
          }
        }
      });
      res.json(safeParseJson(interaction.output_text, { output: "", trace: [], proposedActions: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const presentationSchema = z2.object({
    topic: z2.string().trim().min(2).max(300),
    slidesCount: z2.number().int().min(3).max(10).default(6),
    sourceText: z2.string().max(12e3).optional()
  });
  router.post("/ai/presentation", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = presentationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid presentation request." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Create a clean ${parsed.data.slidesCount}-slide presentation deck on "${parsed.data.topic}". Each slide needs a crisp title, 3-4 concise bullet points, and brief speaker notes.${parsed.data.sourceText ? `

Reference material:
${parsed.data.sourceText}` : ""}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string" },
              slides: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    bullets: { type: "array", items: { type: "string" } },
                    speakerNotes: { type: "string" }
                  },
                  required: ["title", "bullets", "speakerNotes"]
                }
              }
            },
            required: ["title", "slides"]
          }
        }
      });
      res.json(safeParseJson(interaction.output_text, { title: parsed.data.topic, slides: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const studyPlanSchema = z2.object({
    subject: z2.string().trim().min(2).max(300),
    days: z2.number().int().min(3).max(14).default(7),
    minutesPerDay: z2.number().int().min(15).max(360).default(60),
    examDate: z2.string().max(16).optional(),
    sourceText: z2.string().max(1e4).optional()
  });
  router.post("/ai/study-plan", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = studyPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid study plan request." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Build a ${parsed.data.days}-day spaced-repetition study and revision schedule for "${parsed.data.subject}" (${parsed.data.minutesPerDay} min/day${parsed.data.examDate ? `, target date ${parsed.data.examDate}` : ""}).${parsed.data.sourceText ? `

Source notes:
${parsed.data.sourceText}` : ""}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string" },
              schedule: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    day: { type: "string" },
                    topic: { type: "string" },
                    activities: { type: "array", items: { type: "string" } },
                    durationMinutes: { type: "integer" },
                    reviewFocus: { type: "string" }
                  },
                  required: ["day", "topic", "activities", "durationMinutes", "reviewFocus"]
                }
              }
            },
            required: ["title", "schedule"]
          }
        }
      });
      res.json(safeParseJson(interaction.output_text, { title: parsed.data.subject, schedule: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const financeInsightSchema = z2.object({
    month: z2.string().max(16),
    currency: z2.enum(["INR", "USD"]).default("INR"),
    totalIncome: z2.number(),
    totalExpenses: z2.number(),
    savingsRate: z2.number(),
    categories: z2.array(z2.object({ category: z2.string(), spent: z2.number(), limit: z2.number() })).max(20)
  });
  router.post("/ai/finance-insight", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = financeInsightSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid finance summary." });
      return;
    }
    const f = parsed.data;
    const isInr = f.currency !== "USD";
    const fmt = (n) => isInr ? `\u20B9${n.toLocaleString("en-IN")}` : `$${n.toLocaleString("en-US")}`;
    try {
      const ai = getGeminiClient();
      const catText = f.categories.map((c) => `- ${c.category}: ${fmt(c.spent)} spent${c.limit > 0 ? ` / ${fmt(c.limit)} budget` : ""}`).join("\n");
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Provide 3 concise, practical personal finance recommendations in Markdown (using ${isInr ? "Indian Rupees (\u20B9)" : "USD ($)"}) based only on this data for ${f.month}:
Income: ${fmt(f.totalIncome)}
Expenses: ${fmt(f.totalExpenses)}
Savings Rate: ${f.savingsRate}%

By category:
${catText || "No expenses yet."}`,
        store: false
      });
      res.json({ insight: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const predictSchema = z2.object({
    readinessScore: z2.number(),
    projectedCompletions7d: z2.number(),
    burnoutRisk: z2.string(),
    overdueCount: z2.number(),
    habitConsistencyPct: z2.number(),
    focusHours7d: z2.number(),
    highPriorityOpen: z2.number()
  });
  router.post("/ai/predict-productivity", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = predictSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid predictive metrics." });
      return;
    }
    const m = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Act as a personal productivity strategist. Based strictly on these metrics:
- Readiness Score: ${m.readinessScore}/100
- Projected 7-Day Completions: ${m.projectedCompletions7d}
- Workload Risk: ${m.burnoutRisk}
- Overdue Tasks: ${m.overdueCount}
- High Priority Open: ${m.highPriorityOpen}
- 7-Day Habit Consistency: ${m.habitConsistencyPct}%
- 7-Day Focus Hours: ${m.focusHours7d}h

Write a crisp 7-day forecast with 3 concrete adjustments in Markdown.`,
        store: false
      });
      res.json({ forecast: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const orchestrateSchema = z2.object({
    goal: z2.string().trim().min(3).max(1e3),
    tasks: z2.array(z2.object({ title: z2.string(), status: z2.string(), priority: z2.string(), dueDate: z2.string().optional() })).max(30).default([]),
    events: z2.array(z2.object({ title: z2.string(), date: z2.string(), startTime: z2.string() })).max(20).default([]),
    memories: z2.array(z2.string().max(300)).max(15).default([])
  });
  router.post("/agents/orchestrate", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = orchestrateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid orchestration request." });
      return;
    }
    const { goal, tasks, events, memories } = parsed.data;
    const tools = [
      {
        type: "function",
        name: "proposeTask",
        description: "Queue a new task for human approval before adding it to the user task board.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            priority: { type: "string", enum: ["low", "medium", "high"] },
            category: { type: "string" },
            dueDate: { type: "string" }
          },
          required: ["title", "description", "priority"]
        }
      },
      {
        type: "function",
        name: "proposeCalendarEvent",
        description: "Queue a calendar block for human approval before scheduling.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            date: { type: "string" },
            startTime: { type: "string" },
            endTime: { type: "string" }
          },
          required: ["title", "date", "startTime", "endTime"]
        }
      },
      {
        type: "function",
        name: "inspectWorkspace",
        description: "Read current user tasks, events, and memories to ground planning.",
        parameters: { type: "object", properties: { scope: { type: "string", enum: ["all", "tasks", "events"] } } }
      }
    ];
    try {
      const ai = getGeminiClient();
      const userPrompt = `Goal: ${goal}
Use inspectWorkspace first if helpful, then call proposeTask or proposeCalendarEvent for concrete steps that need user approval. Never claim actions are already saved.`;
      const turn1 = await ai.interactions.create({
        model: "gemini-helium",
        input: userPrompt,
        tools,
        store: false
      });
      const calls = (turn1.steps ?? []).filter(
        (s) => s.type === "function_call"
      );
      const proposedApprovals = [];
      const trace = [
        { phase: "plan", agent: "supervisor", message: "Started Gemini function-calling orchestration.", timestamp: (/* @__PURE__ */ new Date()).toISOString() }
      ];
      if (calls.length > 0) {
        const resultSteps = calls.map((call) => {
          const args = call.arguments || {};
          if (call.name === "inspectWorkspace") {
            trace.push({ phase: "tool", agent: "productivity", message: "Read workspace tasks, schedule, and memories.", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ tasks: tasks.slice(0, 15), events: events.slice(0, 10), memories: memories.slice(0, 8) })
            };
          }
          if (call.name === "proposeTask") {
            const title = String(args.title || "New Task").slice(0, 180);
            const description = String(args.description || "").slice(0, 800);
            const priority = args.priority === "high" || args.priority === "low" ? args.priority : "medium";
            const dueDate = typeof args.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate) ? args.dueDate : void 0;
            proposedApprovals.push({
              actionType: "create_task",
              title,
              description,
              payload: { title, description, priority, category: String(args.category || "Orchestrator").slice(0, 60), dueDate }
            });
            trace.push({ phase: "approval", agent: "planner", message: `Proposed task: "${title}"`, timestamp: (/* @__PURE__ */ new Date()).toISOString() });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "queued_for_human_approval", title })
            };
          }
          if (call.name === "proposeCalendarEvent") {
            const title = String(args.title || "Scheduled Block").slice(0, 180);
            const description = String(args.description || "").slice(0, 800);
            const dueDate = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : void 0;
            const startTime = typeof args.startTime === "string" ? args.startTime.slice(0, 16) : "09:00";
            const endTime = typeof args.endTime === "string" ? args.endTime.slice(0, 16) : "10:00";
            proposedApprovals.push({
              actionType: "create_event",
              title,
              description,
              payload: { title, description, dueDate, startTime, endTime }
            });
            trace.push({ phase: "approval", agent: "planner", message: `Proposed event: "${title}" (${startTime}\u2013${endTime})`, timestamp: (/* @__PURE__ */ new Date()).toISOString() });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "queued_for_human_approval", title })
            };
          }
          return {
            type: "function_result",
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ error: `Unknown tool ${call.name}` })
          };
        });
        const turn2 = await ai.interactions.create({
          model: "gemini-helium",
          input: [
            { type: "user_input", content: [{ type: "text", text: userPrompt }] },
            ...turn1.steps ?? [],
            ...resultSteps
          ],
          tools,
          store: false
        });
        trace.push({
          phase: proposedApprovals.length > 0 ? "approval" : "done",
          agent: "supervisor",
          message: `Completed with ${proposedApprovals.length} queued action${proposedApprovals.length === 1 ? "" : "s"}.`,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
        res.json({
          agentKey: "supervisor",
          status: proposedApprovals.length > 0 ? "awaiting_approval" : "completed",
          output: (turn2.output_text || "Orchestration plan ready for review.").trim(),
          steps: trace,
          proposedApprovals: proposedApprovals.slice(0, 6)
        });
        return;
      }
      res.json({
        agentKey: "supervisor",
        status: "completed",
        output: (turn1.output_text || "No actions proposed.").trim(),
        steps: trace,
        proposedApprovals: []
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  return router;
}

// server/osRoutes.ts
import { Router as Router2 } from "express";
import { z as z3 } from "zod";
function safeParseJson2(raw, fallback) {
  try {
    return JSON.parse((raw || "").trim());
  } catch {
    return fallback;
  }
}
var ALLOWED_ROUTES = [
  "dashboard",
  "search",
  "chat",
  "voice",
  "timeline",
  "memory",
  "documents",
  "notes",
  "graph",
  "research",
  "meetings",
  "tasks",
  "calendar",
  "focus",
  "goals",
  "agents",
  "workflows",
  "learning",
  "analytics",
  "finance",
  "inbox",
  "projects",
  "decisions",
  "multimodal",
  "review",
  "timetracker",
  "mission",
  "gamemode",
  "debate",
  "settings"
];
function registerOsRoutes(opts) {
  const router = Router2();
  const { requireAuth: requireAuth2, aiLimiter: aiLimiter2 } = opts;
  const commandSchema = z3.object({
    instruction: z3.string().trim().min(2).max(1200),
    currentRoute: z3.string().max(40).default("dashboard"),
    todayDate: z3.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    workspaceSnapshot: z3.object({
      openTasks: z3.number().int().min(0).max(9999).default(0),
      overdueTasks: z3.number().int().min(0).max(9999).default(0),
      upcomingEvents: z3.number().int().min(0).max(9999).default(0),
      unprocessedInbox: z3.number().int().min(0).max(9999).default(0),
      activeProjects: z3.number().int().min(0).max(9999).default(0),
      activeGoals: z3.number().int().min(0).max(9999).default(0),
      topTasks: z3.array(z3.string().max(140)).max(8).default([])
    }).optional()
  });
  router.post("/command/route", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = commandSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a command of at least 2 characters." });
      return;
    }
    const { instruction, currentRoute, todayDate, workspaceSnapshot } = parsed.data;
    const today = todayDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const tools = [
      {
        type: "function",
        name: "navigateToModule",
        description: "Navigate the user directly to the most relevant LifeOS module (dashboard, inbox, tasks, calendar, projects, decisions, multimodal, review, timetracker, chat, voice, notes, documents, research, meetings, memory, graph, focus, goals, agents, workflows, learning, analytics, finance, timeline, search, settings).",
        parameters: {
          type: "object",
          properties: {
            route: { type: "string", enum: [...ALLOWED_ROUTES] },
            reason: { type: "string" }
          },
          required: ["route", "reason"]
        }
      },
      {
        type: "function",
        name: "proposeTask",
        description: "Draft a new task for explicit user approval before saving.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            priority: { type: "string", enum: ["low", "medium", "high"] },
            category: { type: "string" },
            dueDate: { type: "string", description: "Optional YYYY-MM-DD" },
            urgent: { type: "boolean" },
            important: { type: "boolean" }
          },
          required: ["title", "priority"]
        }
      },
      {
        type: "function",
        name: "proposeCalendarEvent",
        description: "Draft a calendar event/time block for user approval before saving.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            date: { type: "string", description: "YYYY-MM-DD" },
            startTime: { type: "string", description: "HH:MM 24h" },
            endTime: { type: "string", description: "HH:MM 24h" },
            description: { type: "string" }
          },
          required: ["title", "date", "startTime", "endTime"]
        }
      },
      {
        type: "function",
        name: "proposeNote",
        description: "Draft a smart note for user approval before saving.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            content: { type: "string" },
            tags: { type: "array", items: { type: "string" } }
          },
          required: ["title", "content"]
        }
      },
      {
        type: "function",
        name: "proposeInboxItem",
        description: "Draft a quick Smart Inbox capture for user approval.",
        parameters: {
          type: "object",
          properties: {
            content: { type: "string" },
            suggestedPriority: { type: "string", enum: ["low", "medium", "high"] }
          },
          required: ["content"]
        }
      },
      {
        type: "function",
        name: "proposeGoal",
        description: "Draft a personal goal for user approval.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            category: { type: "string" },
            targetDate: { type: "string", description: "Optional YYYY-MM-DD" }
          },
          required: ["title"]
        }
      },
      {
        type: "function",
        name: "summarizeWorkspace",
        description: "Inspect live workspace counts and top open tasks to answer status questions.",
        parameters: {
          type: "object",
          properties: { focus: { type: "string" } }
        }
      }
    ];
    try {
      const ai = getGeminiClient();
      const prompt = `Today is ${today}. User is currently on module "${currentRoute}".
Instruction: ${instruction}

Use the appropriate tool(s). Always call propose* tools instead of claiming an item was already saved. If the user asks to open/go to a page, call navigateToModule.`;
      const turn1 = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are the LifeOS AI Command Bar router. Convert natural-language user instructions into accurate module navigation and approval-gated action drafts using function calling. Be crisp and helpful.",
        input: prompt,
        tools,
        store: false
      });
      const calls = (turn1.steps ?? []).filter(
        (s) => s.type === "function_call"
      );
      let navigateTo;
      const drafts = [];
      const toolTrace = [];
      if (calls.length > 0) {
        const resultSteps = calls.map((call, idx) => {
          const args = call.arguments || {};
          if (call.name === "navigateToModule") {
            const candidate = String(args.route || "");
            if (ALLOWED_ROUTES.includes(candidate)) {
              navigateTo = candidate;
              toolTrace.push({ tool: "navigateToModule", detail: `\u2192 ${candidate}` });
              return {
                type: "function_result",
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ navigated: true, route: candidate })
              };
            }
          }
          if (call.name === "summarizeWorkspace") {
            toolTrace.push({ tool: "summarizeWorkspace", detail: "Read live workspace snapshot" });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(workspaceSnapshot || { openTasks: 0, overdueTasks: 0 })
            };
          }
          if (call.name === "proposeTask") {
            const title = String(args.title || "New Task").slice(0, 180);
            const priority = args.priority === "high" || args.priority === "low" ? args.priority : "medium";
            const dueDate = typeof args.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate) ? args.dueDate : void 0;
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: "task",
              title,
              summary: `${priority.toUpperCase()} priority${dueDate ? ` \xB7 Due ${dueDate}` : ""}`,
              payload: {
                title,
                description: String(args.description || "").slice(0, 1200),
                priority,
                category: String(args.category || "Command Bar").slice(0, 60),
                dueDate,
                urgent: Boolean(args.urgent ?? priority === "high"),
                important: Boolean(args.important ?? true)
              }
            });
            toolTrace.push({ tool: "proposeTask", detail: title });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "draft_queued_for_approval", title })
            };
          }
          if (call.name === "proposeCalendarEvent") {
            const title = String(args.title || "Focus Block").slice(0, 180);
            const date = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : today;
            const startTime = typeof args.startTime === "string" ? args.startTime.slice(0, 16) : "09:00";
            const endTime = typeof args.endTime === "string" ? args.endTime.slice(0, 16) : "10:00";
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: "event",
              title,
              summary: `${date} \xB7 ${startTime}\u2013${endTime}`,
              payload: {
                title,
                date,
                startTime,
                endTime,
                description: String(args.description || "").slice(0, 800),
                color: "violet"
              }
            });
            toolTrace.push({ tool: "proposeCalendarEvent", detail: `${title} (${date})` });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "draft_queued_for_approval", title })
            };
          }
          if (call.name === "proposeNote") {
            const title = String(args.title || "Quick Note").slice(0, 180);
            const content = String(args.content || "").slice(0, 12e3);
            const tags = Array.isArray(args.tags) ? args.tags.map((t) => String(t).slice(0, 32)).slice(0, 8) : [];
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: "note",
              title,
              summary: tags.length ? `Tags: ${tags.join(", ")}` : "Smart Note draft",
              payload: { title, content, tags }
            });
            toolTrace.push({ tool: "proposeNote", detail: title });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "draft_queued_for_approval", title })
            };
          }
          if (call.name === "proposeInboxItem") {
            const content = String(args.content || instruction).slice(0, 2e3);
            const priority = args.suggestedPriority === "high" || args.suggestedPriority === "low" ? args.suggestedPriority : "medium";
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: "inbox",
              title: content.slice(0, 72),
              summary: `Smart Inbox \xB7 ${priority.toUpperCase()}`,
              payload: { content, suggestedPriority: priority }
            });
            toolTrace.push({ tool: "proposeInboxItem", detail: content.slice(0, 60) });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "draft_queued_for_approval" })
            };
          }
          if (call.name === "proposeGoal") {
            const title = String(args.title || "New Goal").slice(0, 180);
            const targetDate = typeof args.targetDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.targetDate) ? args.targetDate : void 0;
            drafts.push({
              id: `draft_${Date.now()}_${idx}`,
              kind: "goal",
              title,
              summary: `${String(args.category || "Personal")}${targetDate ? ` \xB7 Target ${targetDate}` : ""}`,
              payload: {
                title,
                description: String(args.description || "").slice(0, 1200),
                category: String(args.category || "Personal").slice(0, 60),
                targetDate
              }
            });
            toolTrace.push({ tool: "proposeGoal", detail: title });
            return {
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: "draft_queued_for_approval", title })
            };
          }
          return {
            type: "function_result",
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ error: `Unsupported tool ${call.name}` })
          };
        });
        const turn2 = await ai.interactions.create({
          model: "gemini-helium",
          input: [
            { type: "user_input", content: [{ type: "text", text: prompt }] },
            ...turn1.steps ?? [],
            ...resultSteps
          ],
          tools,
          store: false
        });
        res.json({
          reply: (turn2.output_text || "Command processed. Review any drafted items below.").trim(),
          navigateTo,
          drafts: drafts.slice(0, 6),
          toolTrace
        });
        return;
      }
      res.json({
        reply: (turn1.output_text || "Ready. Try asking to create a task, schedule a block, or open a module.").trim(),
        navigateTo,
        drafts: [],
        toolTrace
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const triageSchema = z3.object({
    content: z3.string().trim().min(3).max(4e3),
    source: z3.string().max(32).default("manual")
  });
  router.post("/ai/triage-inbox", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = triageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Provide an inbox item of at least 3 characters." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Triage this captured ${parsed.data.source} item into the best personal OS destination (task, note, memory, event, or archive).

Item:
${parsed.data.content}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              suggestedCategory: { type: "string" },
              suggestedPriority: { type: "string", enum: ["low", "medium", "high"] },
              suggestedAction: { type: "string", enum: ["task", "note", "memory", "event", "archive"] }
            },
            required: ["summary", "suggestedCategory", "suggestedPriority", "suggestedAction"]
          }
        }
      });
      res.json(
        safeParseJson2(interaction.output_text, {
          summary: parsed.data.content.slice(0, 140),
          suggestedCategory: "General",
          suggestedPriority: "medium",
          suggestedAction: "task"
        })
      );
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const decisionSchema = z3.object({
    title: z3.string().trim().min(2).max(200),
    context: z3.string().trim().min(5).max(3e3),
    options: z3.array(z3.string().max(200)).max(10).default([]),
    chosenOption: z3.string().max(240).default(""),
    expectedOutcome: z3.string().max(1500).default(""),
    confidence: z3.number().min(1).max(100).default(70)
  });
  router.post("/ai/decision-analyze", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Provide decision title and context." });
      return;
    }
    const d = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are an objective executive decision coach. Perform a concise devil's advocate critique, spot potential cognitive biases (sunk cost, confirmation, optimism), identify blind spots, and suggest a pre-mortem guardrail.",
        input: `Decision: ${d.title}
Context: ${d.context}
Options: ${d.options.join(" | ") || "Not listed"}
Chosen Option: ${d.chosenOption || "Undecided"}
Expected Outcome: ${d.expectedOutcome || "Not stated"}
Self-rated Confidence: ${d.confidence}%`,
        store: false
      });
      res.json({ analysis: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const multimodalSchema = z3.object({
    imageBase64: z3.string().min(40).max(7e6),
    mimeType: z3.enum(["image/png", "image/jpeg", "image/webp"]),
    prompt: z3.string().trim().min(2).max(2e3)
  });
  router.post("/ai/multimodal", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = multimodalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Upload a valid PNG, JPEG, or WebP image with a prompt." });
      return;
    }
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: [
          {
            type: "image",
            data: parsed.data.imageBase64,
            mime_type: parsed.data.mimeType
          },
          {
            type: "text",
            text: `${parsed.data.prompt}

Return JSON containing a thorough Markdown analysis and up to 5 actionable follow-up tasks if relevant.`
          }
        ],
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              analysis: { type: "string" },
              extractedTasks: {
                type: "array",
                items: { type: "string" }
              }
            },
            required: ["analysis", "extractedTasks"]
          }
        }
      });
      res.json(
        safeParseJson2(interaction.output_text, {
          analysis: (interaction.output_text || "").trim(),
          extractedTasks: []
        })
      );
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const weeklyReviewSchema = z3.object({
    weekStart: z3.string().max(16),
    weekEnd: z3.string().max(16),
    completedTasks: z3.number().int().min(0),
    openTasks: z3.number().int().min(0),
    overdueTasks: z3.number().int().min(0),
    focusHours: z3.number().min(0),
    trackedHours: z3.number().min(0),
    habitLogs: z3.number().int().min(0),
    notesCount: z3.number().int().min(0),
    meetingsCount: z3.number().int().min(0),
    decisionsCount: z3.number().int().min(0),
    highlights: z3.array(z3.string().max(180)).max(20).default([])
  });
  router.post("/ai/weekly-review", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = weeklyReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid weekly review metrics." });
      return;
    }
    const m = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are an executive performance coach writing a crisp Weekly AI Review in Markdown strictly grounded in the user's real metrics. Include Wins, Friction Points, and 3 Priorities for Next Week.",
        input: `Week: ${m.weekStart} to ${m.weekEnd}
- Completed Tasks: ${m.completedTasks}
- Open Tasks: ${m.openTasks} (${m.overdueTasks} overdue)
- Focus Hours: ${m.focusHours}h
- Tracked Time: ${m.trackedHours}h
- Habit Check-ins: ${m.habitLogs}
- Notes: ${m.notesCount}, Meetings: ${m.meetingsCount}, Decisions: ${m.decisionsCount}

Recent items:
${m.highlights.join("\n") || "None"}`,
        store: false
      });
      res.json({ review: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const smartScheduleSchema = z3.object({
    date: z3.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tasks: z3.array(
      z3.object({
        title: z3.string().max(180),
        priority: z3.string().max(20),
        dueDate: z3.string().max(16).optional()
      })
    ).max(25),
    existingEvents: z3.array(
      z3.object({
        title: z3.string().max(180),
        startTime: z3.string().max(16),
        endTime: z3.string().max(16)
      })
    ).max(20)
  });
  router.post("/ai/smart-schedule", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = smartScheduleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid scheduling request." });
      return;
    }
    const s = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are a Smart Calendar architect. Propose up to 4 non-overlapping deep-work focus blocks between 08:00 and 19:00 avoiding existing events. Use HH:MM 24-hour times.",
        input: `Date: ${s.date}

Existing Events:
${s.existingEvents.map((e) => `- ${e.startTime}-${e.endTime}: ${e.title}`).join("\n") || "None"}

Open Tasks:
${s.tasks.map((t) => `- [${t.priority}] ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ""}`).join("\n") || "None"}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              blocks: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    startTime: { type: "string" },
                    endTime: { type: "string" },
                    reason: { type: "string" }
                  },
                  required: ["title", "startTime", "endTime", "reason"]
                }
              }
            },
            required: ["blocks"]
          }
        }
      });
      res.json(safeParseJson2(interaction.output_text, { blocks: [] }));
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const projectAdvisorSchema = z3.object({
    name: z3.string().trim().min(1).max(160),
    description: z3.string().max(1500).default(""),
    status: z3.string().max(32).default("active"),
    tasks: z3.array(z3.object({ title: z3.string(), status: z3.string(), priority: z3.string() })).max(40).default([])
  });
  router.post("/ai/project-advisor", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = projectAdvisorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid project payload." });
      return;
    }
    const p = parsed.data;
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `Provide a crisp project health check and 3 highest-leverage next steps in Markdown for project "${p.name}" (${p.status}):
${p.description}

Linked tasks:
${p.tasks.map((t) => `- [${t.status}/${t.priority}] ${t.title}`).join("\n") || "None yet."}`,
        store: false
      });
      res.json({ advice: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const advancedLearningSchema = z3.object({
    mode: z3.enum(["mind_map", "exam_prep", "adaptive", "coding_tutor", "knowledge_gaps"]),
    topic: z3.string().trim().min(2).max(500),
    level: z3.enum(["beginner", "intermediate", "advanced"]).default("intermediate"),
    sourceText: z3.string().max(12e3).optional()
  });
  router.post("/ai/learning-advanced", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = advancedLearningSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid learning request." });
      return;
    }
    const { mode, topic, level, sourceText } = parsed.data;
    const material = sourceText ? `

Reference Material:
${sourceText}` : "";
    try {
      const ai = getGeminiClient();
      if (mode === "mind_map") {
        const interaction2 = await ai.interactions.create({
          model: "gemini-helium",
          input: `Generate a structured hierarchical mind map for "${topic}" (${level} level). Create 1 root node (depth 0), 4-5 primary branches (depth 1), and 2-3 leaf concepts per branch (depth 2).${material}`,
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                title: { type: "string" },
                nodes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      label: { type: "string" },
                      parentId: { type: "string" },
                      detail: { type: "string" },
                      depth: { type: "integer" }
                    },
                    required: ["id", "label", "depth"]
                  }
                }
              },
              required: ["title", "nodes"]
            }
          }
        });
        res.json({
          mode,
          data: safeParseJson2(interaction2.output_text, { title: topic, nodes: [] })
        });
        return;
      }
      const modePrompts = {
        exam_prep: `Build a complete Exam Preparation Sheet for "${topic}" (${level} level): High-yield formulas/definitions, 5 likely exam questions with crisp model answers, trap mistakes to avoid, and a rapid 15-minute review checklist.${material}`,
        adaptive: `Create an Adaptive Learning Path for "${topic}" tailored to a ${level} learner: quick diagnostic self-check (3 questions), recommended learning order, interactive practice prompts, and mastery criteria to advance to the next level.${material}`,
        coding_tutor: `Act as an expert AI Coding Tutor for "${topic}" (${level} level): explain the core concept clearly, show a clean well-commented code example, explain time/space complexity or edge cases, and finish with a hands-on debugging or coding exercise with a hint.${material}`,
        knowledge_gaps: `Perform a Knowledge Gap Audit on "${topic}" (${level} level): list prerequisite concepts learners frequently miss, blind spots inside the topic, diagnostic questions to test true understanding, and targeted remediation steps.${material}`
      };
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: modePrompts[mode],
        store: false
      });
      res.json({
        mode,
        data: {
          title: `${mode.replace("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}: ${topic}`,
          markdown: (interaction.output_text || "").trim()
        }
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  return router;
}

// server/innovationRoutes.ts
import { Router as Router3 } from "express";
import { z as z4 } from "zod";
function safeParseJson3(raw, fallback) {
  try {
    return JSON.parse((raw || "").trim());
  } catch {
    return fallback;
  }
}
function registerInnovationRoutes(opts) {
  const router = Router3();
  const { requireAuth: requireAuth2, aiLimiter: aiLimiter2 } = opts;
  const missionBriefSchema = z4.object({
    openTasks: z4.number().int().min(0).max(9999),
    inProgressTasks: z4.number().int().min(0).max(9999),
    overdueTasks: z4.number().int().min(0).max(9999),
    highPriorityOpen: z4.number().int().min(0).max(9999),
    activeProjects: z4.number().int().min(0).max(9999),
    pendingApprovals: z4.number().int().min(0).max(9999),
    runningAgents: z4.number().int().min(0).max(9999),
    failedRuns: z4.number().int().min(0).max(9999),
    enabledWorkflows: z4.number().int().min(0).max(9999),
    pausedWorkflows: z4.number().int().min(0).max(9999),
    topBlockers: z4.array(z4.string().max(200)).max(10).default([])
  });
  router.post("/ai/mission-brief", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = missionBriefSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid mission telemetry payload." });
      return;
    }
    const m = parsed.data;
    try {
      const ai = getGeminiClient();
      const blockers = m.topBlockers.length ? m.topBlockers.map((b) => `- ${b}`).join("\n") : "- None explicitly flagged.";
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are the LifeOS Mission Control tactical advisor. Write crisp, operational Markdown briefings grounded strictly in the provided telemetry. No fluff.",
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
        store: false
      });
      res.json({ brief: (interaction.output_text || "").trim() });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  const debateSchema = z4.object({
    topic: z4.string().trim().min(4).max(300),
    context: z4.string().trim().max(2e3).default(""),
    agentAName: z4.string().trim().min(1).max(64).default("Advocate"),
    agentAStance: z4.string().trim().min(2).max(240).default("Argue constructively in favor with concrete evidence and upside."),
    agentBName: z4.string().trim().min(1).max(64).default("Critic"),
    agentBStance: z4.string().trim().min(2).max(240).default("Challenge assumptions, stress-test risks, and highlight trade-offs."),
    rounds: z4.number().int().min(1).max(3).default(2)
  });
  router.post("/ai/debate-run", requireAuth2, aiLimiter2, async (req, res) => {
    const parsed = debateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Provide a clear debate topic (at least 4 characters)." });
      return;
    }
    const d = parsed.data;
    const contextBlock = d.context ? `

Context provided by user:
${d.context}` : "";
    try {
      const ai = getGeminiClient();
      const debateInteraction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: "You are an impartial multi-agent debate orchestrator. Generate a sharp, intellectually honest debate between two distinct thinkers who directly rebut each other across rounds. Keep each turn concise (3-5 crisp sentences), concrete, and free of filler.",
        input: `Debate Topic: "${d.topic}"${contextBlock}

Agent A: ${d.agentAName}
Stance: ${d.agentAStance}

Agent B: ${d.agentBName}
Stance: ${d.agentBStance}

Conduct exactly ${d.rounds} round(s). In each round, ${d.agentAName} speaks first (rebutting prior points from Round 2+), then ${d.agentBName} responds directly with counterarguments.`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              rounds: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    round: { type: "integer" },
                    agentAArgument: { type: "string" },
                    agentBArgument: { type: "string" }
                  },
                  required: ["round", "agentAArgument", "agentBArgument"]
                }
              },
              synthesis: {
                type: "object",
                properties: {
                  verdict: { type: "string" },
                  consensus: { type: "array", items: { type: "string" } },
                  tradeoffs: { type: "array", items: { type: "string" } },
                  risks: { type: "array", items: { type: "string" } },
                  recommendation: { type: "string" },
                  confidence: { type: "integer" }
                },
                required: ["verdict", "consensus", "tradeoffs", "risks", "recommendation", "confidence"]
              }
            },
            required: ["rounds", "synthesis"]
          }
        }
      });
      const result = safeParseJson3(debateInteraction.output_text, {
        rounds: [],
        synthesis: {
          verdict: "Unable to parse structured synthesis.",
          consensus: [],
          tradeoffs: [],
          risks: [],
          recommendation: "Retry the debate with a more specific prompt.",
          confidence: 50
        }
      });
      const cleanRounds = (Array.isArray(result.rounds) ? result.rounds : []).slice(0, 3).map((r, idx) => ({
        round: typeof r.round === "number" ? r.round : idx + 1,
        agentAArgument: String(r.agentAArgument || "").trim().slice(0, 2500),
        agentBArgument: String(r.agentBArgument || "").trim().slice(0, 2500)
      }));
      if (cleanRounds.length === 0) {
        res.status(502).json({ error: "The debate model returned an empty transcript. Please try again." });
        return;
      }
      const syn = result.synthesis || {};
      res.json({
        topic: d.topic,
        context: d.context,
        agentAName: d.agentAName,
        agentAStance: d.agentAStance,
        agentBName: d.agentBName,
        agentBStance: d.agentBStance,
        rounds: cleanRounds,
        synthesis: {
          verdict: String(syn.verdict || "").trim().slice(0, 1e3),
          consensus: (Array.isArray(syn.consensus) ? syn.consensus : []).map((s) => String(s).slice(0, 400)).slice(0, 8),
          tradeoffs: (Array.isArray(syn.tradeoffs) ? syn.tradeoffs : []).map((s) => String(s).slice(0, 400)).slice(0, 8),
          risks: (Array.isArray(syn.risks) ? syn.risks : []).map((s) => String(s).slice(0, 400)).slice(0, 8),
          recommendation: String(syn.recommendation || "").trim().slice(0, 1500),
          confidence: Math.max(1, Math.min(100, Math.round(Number(syn.confidence) || 70)))
        }
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
  return router;
}

// server.ts
var require2 = createRequire(import.meta.url);
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PROJECT_ID = firebase_applet_config_default.projectId;
var FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Missing authentication token." });
    return;
  }
  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID
    });
    const uid = typeof payload.sub === "string" ? payload.sub : "";
    if (!uid) {
      res.status(401).json({ error: "Invalid authentication token subject." });
      return;
    }
    req.user = {
      uid,
      email: typeof payload.email === "string" ? payload.email : void 0
    };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session token. Please sign in again." });
  }
}
var app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "10mb" }));
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
var apiLimiter = rateLimit({
  windowMs: 60 * 1e3,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please slow down and try again." }
});
var aiLimiter = rateLimit({
  windowMs: 60 * 1e3,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "AI rate limit reached. Please wait a minute." }
});
app.use("/api", apiLimiter);
app.use("/api", registerExtendedRoutes({ requireAuth, aiLimiter }));
app.use("/api", registerOsRoutes({ requireAuth, aiLimiter }));
app.use("/api", registerInnovationRoutes({ requireAuth, aiLimiter }));
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES }
});
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    vectorBackend: isQdrantConfigured() ? "qdrant" : "firestore",
    aiConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
});
async function embedTexts(texts) {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();
  const vectors = [];
  const batchSize = 8;
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const result = await ai.models.embedContent({
      model: "gemini-embedding-2",
      contents: slice
    });
    const embeddings = result.embeddings ?? [];
    for (let j = 0; j < slice.length; j++) {
      const raw = embeddings[j]?.values ?? [];
      vectors.push(compactEmbedding(raw, 256));
    }
  }
  return vectors;
}
var chatStreamSchema = z5.object({
  message: z5.string().trim().min(1).max(4e3),
  history: z5.array(z5.object({ role: z5.enum(["user", "assistant"]), content: z5.string().max(8e3) })).max(20).default([]),
  model: z5.enum(["gemini-helium", "gemini-3.5-flash-lite"]).default("gemini-helium"),
  responseStyle: z5.enum(["concise", "balanced", "detailed"]).default("balanced"),
  memories: z5.array(z5.string().max(500)).max(20).default([]),
  documentContext: z5.array(
    z5.object({
      documentId: z5.string().max(128).optional(),
      documentName: z5.string().max(255),
      pageNumber: z5.number().optional(),
      text: z5.string().max(2e3),
      score: z5.number().optional()
    })
  ).max(8).default([]),
  tasksSummary: z5.string().max(2e3).optional()
});
app.post("/api/chat/stream", requireAuth, aiLimiter, async (req, res) => {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat request.", details: parsed.error.flatten() });
    return;
  }
  const { message, history, model, responseStyle, memories, documentContext, tasksSummary } = parsed.data;
  const styleGuide = responseStyle === "concise" ? "Keep responses sharp, scannable, and brief." : responseStyle === "detailed" ? "Provide thorough, well-structured explanations with clear markdown tables or bullet points when helpful." : "Keep responses clear, structured, and practically actionable using concise markdown.";
  const memoryBlock = memories.length ? `

Active User Memories (personalize silently when relevant):
${memories.map((m) => `- ${m}`).join("\n")}` : "";
  const docsBlock = documentContext.length ? `

Retrieved Document Context (cite as [DocumentName, p.X] when used):
${documentContext.map(
    (d, idx) => `[${idx + 1}] ${d.documentName} (Page ${d.pageNumber ?? 1}):
${d.text}`
  ).join("\n\n")}` : "";
  const tasksBlock = tasksSummary ? `

Current Workspace Snapshot:
${tasksSummary}` : "";
  const systemInstruction = `You are LifeOS AI, a personal AI operating system assistant. ${styleGuide}${memoryBlock}${docsBlock}${tasksBlock}

Whenever the user asks to plan, schedule, create tasks, or remember a fact, include a crisp answer (e.g. a Markdown table for study plans or schedules). At the very end of your response, you MAY optionally suggest concrete actions ONLY inside a single fenced block formatted exactly as:
\`\`\`lifeos-actions
[{"actionType":"create_task","label":"Add: Task Title","payload":{"title":"Task Title","description":"Brief detail","priority":"medium","category":"Study","dueDate":"YYYY-MM-DD"}}]
\`\`\`
Allowed actionType values: "create_task", "create_event", "save_memory". Never claim an action is already executed; tell the user they can click to approve/add it.`;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const sendEvent = (event, data) => {
    res.write(`event: ${event}
data: ${JSON.stringify(data)}

`);
  };
  try {
    const ai = getGeminiClient();
    const transcript = [
      ...history.map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.content}`),
      `User: ${message}`
    ].join("\n\n");
    const stream = await ai.interactions.create({
      model,
      input: history.length > 0 ? transcript : message,
      system_instruction: systemInstruction,
      stream: true,
      store: false
    });
    let fullText = "";
    for await (const event of stream) {
      if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
        fullText += event.delta.text;
        sendEvent("delta", { text: event.delta.text });
      }
    }
    const citations = documentContext.map((d) => ({
      documentId: d.documentId,
      documentName: d.documentName,
      pageNumber: d.pageNumber ?? 1,
      excerpt: d.text.slice(0, 180),
      score: d.score
    }));
    sendEvent("done", {
      fullText,
      citations
    });
    res.end();
  } catch (error) {
    const mapped = formatGeminiError(error);
    sendEvent("error", { message: mapped.message });
    res.end();
  }
});
app.post(
  "/api/documents/extract",
  requireAuth,
  aiLimiter,
  upload.single("file"),
  async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "Please select a PDF, DOCX, TXT, or MD file to upload." });
        return;
      }
      const fileCheck = isAllowedDocumentFile(file.originalname, file.size);
      if (!fileCheck.ok) {
        res.status(400).json({ error: fileCheck.error });
        return;
      }
      const lowerName = file.originalname.toLowerCase();
      let extractedText = "";
      let pageCount = 1;
      if (lowerName.endsWith(".pdf")) {
        const pdfParse = require2("pdf-parse");
        const pdfData = await pdfParse(file.buffer);
        extractedText = pdfData.text || "";
        pageCount = Math.max(1, pdfData.numpages || 1);
      } else if (lowerName.endsWith(".docx")) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        extractedText = result.value || "";
        pageCount = Math.max(1, Math.ceil(extractedText.length / 2400));
      } else {
        extractedText = file.buffer.toString("utf8");
        pageCount = Math.max(1, Math.ceil(extractedText.length / 2400));
      }
      const chunks = chunkTextWithPages({
        text: extractedText,
        chunkSize: 1e3,
        overlap: 160,
        charsPerPage: Math.max(1500, Math.ceil(Math.max(1, extractedText.length) / pageCount))
      });
      if (chunks.length === 0) {
        res.status(400).json({
          error: "No readable text could be extracted from this file. Scanned image-only PDFs are not supported."
        });
        return;
      }
      const cappedChunks = chunks.slice(0, 40);
      const vectors = await embedTexts(cappedChunks.map((c) => c.text));
      const ai = getGeminiClient();
      const preview = cappedChunks.slice(0, 3).map((c) => c.text).join("\n\n").slice(0, 3500);
      let summary = "";
      try {
        const summaryRes = await ai.interactions.create({
          model: "gemini-helium",
          input: `Summarize the key topics of this document in 2 crisp sentences (no preamble):

${preview}`,
          store: false,
          generation_config: { thinking_level: "low" }
        });
        summary = (summaryRes.output_text || "").trim().slice(0, 1500);
      } catch {
        summary = preview.slice(0, 260);
      }
      const documentId = `doc_${crypto.randomBytes(8).toString("hex")}`;
      const usedQdrant = await qdrantUpsertChunks(
        cappedChunks.map((c, idx) => ({
          id: `${documentId}_${idx}`,
          vector: vectors[idx] || [],
          payload: {
            userId: req.user.uid,
            documentId,
            documentName: file.originalname,
            chunkIndex: c.chunkIndex,
            pageNumber: c.pageNumber,
            text: c.text
          }
        }))
      );
      res.json({
        documentId,
        name: file.originalname,
        mimeType: file.mimetype || "application/octet-stream",
        sizeBytes: file.size,
        pageCount,
        summary,
        vectorBackend: usedQdrant ? "qdrant" : "firestore",
        chunks: cappedChunks.map((c, idx) => ({
          chunkIndex: c.chunkIndex,
          pageNumber: c.pageNumber,
          text: c.text,
          embedding: vectors[idx] || []
        }))
      });
    } catch (error) {
      const mapped = formatGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  }
);
app.delete("/api/qdrant/documents/:docId", requireAuth, async (req, res) => {
  const docId = String(req.params.docId || "");
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
    res.status(400).json({ error: "Invalid document ID." });
    return;
  }
  const deleted = await qdrantDeleteDocument(req.user.uid, docId);
  res.json({ ok: true, qdrantDeleted: deleted });
});
var docAskSchema = z5.object({
  question: z5.string().trim().min(2).max(2e3),
  documentId: z5.string().max(128).optional(),
  chunks: z5.array(
    z5.object({
      id: z5.string().max(128),
      documentId: z5.string().max(128),
      documentName: z5.string().max(255),
      chunkIndex: z5.number(),
      pageNumber: z5.number(),
      text: z5.string().max(4e3),
      embedding: z5.array(z5.number()).max(512).default([])
    })
  ).max(200).default([])
});
app.post("/api/documents/ask", requireAuth, aiLimiter, async (req, res) => {
  const parsed = docAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid document question payload." });
    return;
  }
  const { question, documentId, chunks } = parsed.data;
  try {
    const [queryEmbedding] = await embedTexts([question]);
    let retrieved = [];
    const qdrantHits = await qdrantSearchChunks(req.user.uid, queryEmbedding, {
      documentId,
      topK: 5
    });
    if (qdrantHits && qdrantHits.length > 0) {
      retrieved = qdrantHits.map((hit) => ({
        documentId: hit.payload.documentId,
        documentName: hit.payload.documentName,
        pageNumber: hit.payload.pageNumber,
        text: hit.payload.text,
        score: Number(hit.score.toFixed(4))
      }));
    } else {
      retrieved = rankChunksHybrid(question, queryEmbedding, chunks, {
        documentId,
        topK: 5,
        minScore: 0.01
      });
    }
    if (retrieved.length === 0) {
      res.json({
        answer: "I could not find relevant passages in your uploaded documents for that question. Try uploading a document or phrasing your question differently.",
        citations: []
      });
      return;
    }
    const contextText = retrieved.map((r, i) => `Source [${i + 1}] \u2014 ${r.documentName} (Page ${r.pageNumber}):
${r.text}`).join("\n\n---\n\n");
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: "You are a grounded RAG assistant. Answer strictly using the provided document sources. Cite sources inline as [1], [2], etc. If the answer is not present in the sources, state that clearly without guessing.",
      input: `Sources:
${contextText}

Question: ${question}`,
      store: false
    });
    res.json({
      answer: (interaction.output_text || "").trim(),
      citations: retrieved.map((r) => ({
        documentId: r.documentId,
        documentName: r.documentName,
        pageNumber: r.pageNumber,
        excerpt: r.text.slice(0, 220),
        score: r.score
      }))
    });
  } catch (error) {
    const mapped = formatGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
var agentRunSchema = z5.object({
  agentKey: z5.enum(["planner", "research", "document", "productivity", "supervisor"]),
  goal: z5.string().trim().min(3).max(1e3),
  maxRetries: z5.number().int().min(0).max(3).default(2),
  requiresApproval: z5.boolean().default(true),
  context: z5.object({
    tasksSummary: z5.string().max(3e3).optional(),
    eventsSummary: z5.string().max(2e3).optional(),
    memories: z5.array(z5.string().max(300)).max(15).optional(),
    docSnippets: z5.array(z5.object({ documentName: z5.string(), pageNumber: z5.number(), text: z5.string().max(1500) })).max(6).optional()
  }).optional()
});
app.post("/api/agents/run", requireAuth, aiLimiter, async (req, res) => {
  const parsed = agentRunSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid agent run request." });
    return;
  }
  const { agentKey, goal, maxRetries, requiresApproval, context } = parsed.data;
  const resolvedAgent = agentKey === "supervisor" ? routeGoalToAgent(goal) : agentKey;
  const steps = [
    buildStepLog(
      "plan",
      "supervisor",
      agentKey === "supervisor" ? `Classified goal and routed execution to the ${resolvedAgent} agent.` : `Dispatched request directly to the ${resolvedAgent} agent.`
    )
  ];
  const ai = getGeminiClient();
  let retryCount = 0;
  while (true) {
    try {
      const memoriesBlock = context?.memories?.length ? `
Memories:
${context.memories.map((m) => `- ${m}`).join("\n")}` : "";
      const tasksBlock = context?.tasksSummary ? `
Open Tasks:
${context.tasksSummary}` : "";
      const eventsBlock = context?.eventsSummary ? `
Upcoming Schedule:
${context.eventsSummary}` : "";
      const docsBlock = context?.docSnippets?.length ? `
Document Excerpts:
${context.docSnippets.map((d) => `[${d.documentName}, p.${d.pageNumber}] ${d.text}`).join("\n\n")}` : "";
      if (resolvedAgent === "research") {
        steps.push(buildStepLog("tool", "research", "Invoking Google Search grounding tool for live sources."));
        const interaction2 = await ai.interactions.create({
          model: "gemini-helium",
          system_instruction: "You are the LifeOS Research Agent. Produce a concise, well-structured research brief with key takeaways, comparisons, and verified facts grounded in search results.",
          input: `Research goal: ${goal}${memoriesBlock}`,
          tools: [{ type: "google_search" }],
          store: false
        });
        const citations = extractUrlCitations(interaction2.steps);
        steps.push(
          buildStepLog(
            "execute",
            "research",
            `Synthesized briefing with ${citations.length} grounded web source${citations.length === 1 ? "" : "s"}.`
          )
        );
        steps.push(buildStepLog("done", "supervisor", "Workflow completed cleanly."));
        res.json({
          agentKey: resolvedAgent,
          status: "completed",
          output: (interaction2.output_text || "").trim(),
          steps,
          retryCount,
          citations,
          proposedApprovals: []
        });
        return;
      }
      steps.push(buildStepLog("execute", resolvedAgent, "Generating structured plan and action proposals."));
      const roleInstructions = {
        planner: "You are the LifeOS Planner Agent. Break the goal into clear steps and propose concrete tasks or calendar events for human approval.",
        document: "You are the LifeOS Document Agent. Synthesize insights strictly from the provided document excerpts with page citations, and propose helpful follow-up memories or tasks.",
        productivity: "You are the LifeOS Productivity Agent. Analyze open tasks and schedule, spot bottlenecks, and suggest high-leverage task or calendar adjustments."
      };
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: `${roleInstructions[resolvedAgent]}
Always return JSON matching the requested schema. Include realistic dates in YYYY-MM-DD format when proposing calendar events.`,
        input: `Goal: ${goal}${memoriesBlock}${tasksBlock}${eventsBlock}${docsBlock}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: { type: "string", description: "Markdown formatted execution report." },
              proposedActions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    actionType: { type: "string", enum: ["create_task", "create_event", "save_memory"] },
                    title: { type: "string" },
                    description: { type: "string" },
                    priority: { type: "string", enum: ["low", "medium", "high"] },
                    category: { type: "string" },
                    dueDate: { type: "string" },
                    startTime: { type: "string" },
                    endTime: { type: "string" }
                  },
                  required: ["actionType", "title", "description"]
                }
              }
            },
            required: ["summary", "proposedActions"]
          }
        }
      });
      const rawJson = (interaction.output_text || "{}").trim();
      const result = JSON.parse(rawJson);
      const proposedApprovals = (result.proposedActions ?? []).slice(0, 5).map((a) => ({
        actionType: a.actionType === "create_event" || a.actionType === "save_memory" ? a.actionType : "create_task",
        title: String(a.title || "Proposed Action").slice(0, 180),
        description: String(a.description || "").slice(0, 800),
        payload: {
          title: String(a.title || "Proposed Action").slice(0, 180),
          description: String(a.description || "").slice(0, 800),
          priority: a.priority === "high" || a.priority === "low" ? a.priority : "medium",
          category: String(a.category || "Agent Plan").slice(0, 60),
          dueDate: typeof a.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.dueDate) ? a.dueDate : void 0,
          startTime: typeof a.startTime === "string" ? a.startTime.slice(0, 16) : "09:00",
          endTime: typeof a.endTime === "string" ? a.endTime.slice(0, 16) : "10:00"
        }
      }));
      const needsReview = requiresApproval && proposedApprovals.length > 0;
      steps.push(
        buildStepLog(
          needsReview ? "approval" : "done",
          "supervisor",
          needsReview ? `Queued ${proposedApprovals.length} consequential action${proposedApprovals.length === 1 ? "" : "s"} for human approval.` : "Agent execution completed without pending actions."
        )
      );
      res.json({
        agentKey: resolvedAgent,
        status: needsReview ? "awaiting_approval" : "completed",
        output: result.summary || "Completed agent execution.",
        steps,
        retryCount,
        citations: [],
        proposedApprovals
      });
      return;
    } catch (error) {
      if (shouldRetryAgent(retryCount, maxRetries)) {
        retryCount += 1;
        steps.push(
          buildStepLog("retry", resolvedAgent, `Attempt failed; retrying (${retryCount}/${maxRetries}).`)
        );
        continue;
      }
      const mapped = formatGeminiError(error);
      steps.push(buildStepLog("error", resolvedAgent, mapped.message));
      res.status(mapped.status).json({
        error: mapped.message,
        steps,
        retryCount
      });
      return;
    }
  }
});
var learningSchema = z5.object({
  mode: z5.enum(["notes", "quiz", "flashcards", "explain"]),
  topic: z5.string().trim().min(2).max(500),
  style: z5.enum(["concise", "detailed", "exam-prep"]).default("detailed"),
  sourceText: z5.string().max(12e3).optional(),
  sourceDocName: z5.string().max(255).optional()
});
app.post("/api/learning/generate", requireAuth, aiLimiter, async (req, res) => {
  const parsed = learningSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid learning request." });
    return;
  }
  const { mode, topic, style, sourceText } = parsed.data;
  const material = sourceText ? `

Study Material:
${sourceText}` : "";
  try {
    const ai = getGeminiClient();
    if (mode === "quiz") {
      const interaction2 = await ai.interactions.create({
        model: "gemini-helium",
        input: `Create a 5-question multiple-choice quiz on "${topic}" (${style} difficulty).${material}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string" },
              questions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    question: { type: "string" },
                    options: { type: "array", items: { type: "string" } },
                    correctIndex: { type: "integer" },
                    explanation: { type: "string" }
                  },
                  required: ["question", "options", "correctIndex", "explanation"]
                }
              }
            },
            required: ["title", "questions"]
          }
        }
      });
      res.json({ mode, data: JSON.parse(interaction2.output_text || "{}") });
      return;
    }
    if (mode === "flashcards") {
      const interaction2 = await ai.interactions.create({
        model: "gemini-helium",
        input: `Create 8 high-retention study flashcards (concise front question/term and clear back answer) on "${topic}".${material}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string" },
              cards: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    front: { type: "string" },
                    back: { type: "string" }
                  },
                  required: ["front", "back"]
                }
              }
            },
            required: ["title", "cards"]
          }
        }
      });
      res.json({ mode, data: JSON.parse(interaction2.output_text || "{}") });
      return;
    }
    const prompt = mode === "notes" ? `Generate structured ${style} study notes in Markdown for "${topic}". Include Key Definitions, Core Concepts, and Quick Summary.${material}` : `Explain "${topic}" clearly using first-principles intuition, an everyday analogy, a step-by-step breakdown, and one common misconception to avoid.${material}`;
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: prompt,
      store: false
    });
    res.json({
      mode,
      data: {
        title: `${mode === "notes" ? "Notes" : "Explanation"}: ${topic}`,
        markdown: (interaction.output_text || "").trim()
      }
    });
  } catch (error) {
    const mapped = formatGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
app.use((err, _req, res, _next) => {
  if (err && typeof err === "object" && "code" in err && err.code === "LIMIT_FILE_SIZE") {
    res.status(400).json({ error: "File exceeds the 10 MB upload limit." });
    return;
  }
  res.status(500).json({ error: err instanceof Error ? err.message : "Unexpected server error." });
});
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  const port = Number(process.env.PORT || 3e3);
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }
  app.listen(port, "0.0.0.0", () => {
    console.log(`LifeOS AI server listening on http://localhost:${port}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
