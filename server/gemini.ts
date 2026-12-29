import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;
let cachedAudioClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Gemini API key is not configured on the server.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

// Audio transcription (gemini-3.5-transcribe) and TTS (gemini-3.8-flash-lite-tts) require v1beta
export function getAudioGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Gemini API key is not configured on the server.');
  }
  if (!cachedAudioClient) {
    cachedAudioClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioClient;
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('not configured')) {
    return { status: 401, message: 'AI service key is missing or invalid. Please check your configuration in Settings > Secrets.' };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return { status: 429, message: 'AI rate limit reached. Please wait a moment and try again.' };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return { status: 404, message: 'Requested AI model could not be found.' };
  }
  return { status: 500, message: raw.slice(0, 260) || 'AI request failed.' };
}

export function extractUrlCitations(steps: unknown): Array<{ url: string; title?: string }> {
  const sources: Array<{ url: string; title?: string }> = [];
  const seen = new Set<string>();
  if (!Array.isArray(steps)) return sources;
  for (const step of steps) {
    if (step && typeof step === 'object' && (step as { type?: string }).type === 'model_output') {
      const content = (step as { content?: unknown[] }).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
          const annotations = (block as { annotations?: unknown[] }).annotations;
          if (!Array.isArray(annotations)) continue;
          for (const ann of annotations) {
            if (
              ann &&
              typeof ann === 'object' &&
              (ann as { type?: string }).type === 'url_citation' &&
              typeof (ann as { url?: string }).url === 'string'
            ) {
              const url = (ann as { url: string }).url;
              if (!seen.has(url)) {
                seen.add(url);
                sources.push({ url, title: (ann as { title?: string }).title });
              }
            }
          }
        }
      }
    }
  }
  return sources;
}
