import { z } from 'zod';

export const ALLOWED_DOC_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md'] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const taskSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required').max(200),
  description: z.string().trim().max(1500).default(''),
  status: z.enum(['todo', 'in_progress', 'completed']).default('todo'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  dueDate: z.string().trim().max(32).optional(),
  category: z.string().trim().min(1).max(64).default('General'),
  focusMinutes: z.number().min(0).max(1440).optional(),
});

export const eventSchema = z.object({
  title: z.string().trim().min(1, 'Event title is required').max(200),
  description: z.string().trim().max(1000).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().trim().min(1).max(16),
  endTime: z.string().trim().min(1).max(16),
  color: z.enum(['violet', 'blue', 'emerald', 'amber', 'rose']).default('violet'),
  location: z.string().trim().max(200).optional(),
});

export const memorySchema = z.object({
  content: z.string().trim().min(2, 'Memory content is required').max(1000),
  category: z.enum(['preference', 'goal', 'fact', 'workflow']).default('fact'),
  importance: z.number().int().min(1).max(5).default(3),
  source: z.string().trim().max(120).default('Manual entry'),
  active: z.boolean().default(true),
});

export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isAllowedDocumentFile(filename: string, sizeBytes: number): { ok: boolean; error?: string } {
  if (sizeBytes <= 0) {
    return { ok: false, error: 'File appears to be empty.' };
  }
  if (sizeBytes > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'File exceeds the 10 MB upload limit.' };
  }
  const lower = filename.toLowerCase();
  const validExt = ALLOWED_DOC_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!validExt) {
    return { ok: false, error: 'Unsupported file type. Upload PDF, DOCX, TXT, or MD files.' };
  }
  return { ok: true };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function describeMicrophoneError(err: unknown, fallbackAction = 'type below'): string {
  const e = err as { name?: string; message?: string } | null;
  const name = e?.name || '';
  const msg = (e?.message || '').toLowerCase();
  const inIframe =
    typeof window !== 'undefined' && (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No microphone was detected on this device. Connect a mic, upload an audio file, or ${fallbackAction}.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `Your microphone is currently busy or unavailable in another app. Close the other app, upload audio, or ${fallbackAction}.`;
  }
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    msg.includes('permission') ||
    msg.includes('policy')
  ) {
    if (msg.includes('policy') || inIframe) {
      return `Microphone access is blocked by browser or embedded frame permissions. Allow Microphone in your browser's site settings (lock icon in the address bar) and reload, or open the app in a new tab. You can also upload an audio clip or ${fallbackAction}.`;
    }
    return `Microphone permission was denied. Click the lock/camera icon in your browser's address bar, set Microphone to Allow, and try again—or upload an audio clip or ${fallbackAction}.`;
  }
  return `Unable to access the microphone. Check your browser permissions, upload an audio clip, or ${fallbackAction}.`;
}

