import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Command,
  Loader2,
  MessageSquare,
  Mic,
  Send,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createEvent, createTask } from '../lib/firestore';
import { createGoal, createInboxItem, createNote } from '../lib/firestoreExtended';
import { describeMicrophoneError, todayIsoDate } from '../utils/validation';
import type { AppRoute, TaskPriority } from '../types/lifeos';

interface VoiceDraft {
  id: string;
  kind: 'task' | 'event' | 'note' | 'inbox' | 'goal';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

interface VoiceTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolTrace?: Array<{ tool: string; detail: string }>;
  drafts?: VoiceDraft[];
}

const VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] as const;

export const VoicePage: React.FC = () => {
  const {
    user,
    profile,
    tasks,
    events,
    goals,
    inboxItems,
    memories,
    setTasks,
    setEvents,
    setNotes,
    setInboxItems,
    setGoals,
    setRoute,
    notify,
  } = useApp();

  const [mode, setMode] = useState<'chat' | 'action'>('chat');
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voice, setVoice] = useState<(typeof VOICES)[number]>('Kore');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setSpeaking(false);
  };

  const speakText = async (text: string) => {
    stopAudio();
    const cleaned = text
      .replace(/```[\s\S]*?```/g, '')
      .replace(/[#*_`]/g, '')
      .trim()
      .slice(0, 1400);
    if (!cleaned) return;
    setSpeaking(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ text: cleaned, voice }),
      });
      const json = await res.json();
      if (!res.ok || !json.audioBase64) throw new Error(json.error || 'Speech synthesis failed.');
      const audio = new Audio(`data:${json.mimeType || 'audio/wav'};base64,${json.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => setSpeaking(false);
      await audio.play();
    } catch (err) {
      setSpeaking(false);
      notify(err instanceof Error ? err.message : 'TTS playback unavailable.', 'error');
    }
  };

  const approveVoiceDraft = async (turnId: string, item: VoiceDraft) => {
    if (!user || approvingId) return;
    setApprovingId(item.id);
    try {
      const p = item.payload;
      if (item.kind === 'task') {
        const obj = {
          title: String(p.title || item.title).slice(0, 180),
          description: String(p.description || ''),
          status: 'todo' as const,
          priority: (['low', 'medium', 'high'].includes(String(p.priority))
            ? String(p.priority)
            : 'medium') as TaskPriority,
          category: String(p.category || 'Voice AI'),
          dueDate: typeof p.dueDate === 'string' ? p.dueDate : undefined,
          source: 'voice_command',
        };
        const id = await createTask(user.uid, obj);
        setTasks((prev) => [{ id, ...obj }, ...prev]);
      } else if (item.kind === 'event') {
        const obj = {
          title: String(p.title || item.title).slice(0, 180),
          description: String(p.description || ''),
          date: typeof p.date === 'string' ? p.date : todayIsoDate(),
          startTime: String(p.startTime || '09:00'),
          endTime: String(p.endTime || '10:00'),
          color: 'violet' as const,
        };
        const id = await createEvent(user.uid, obj);
        setEvents((prev) => [...prev, { id, ...obj }]);
      } else if (item.kind === 'note') {
        const obj = {
          title: String(p.title || item.title).slice(0, 180),
          content: String(p.content || ''),
          tags: Array.isArray(p.tags) ? p.tags.map(String).slice(0, 8) : ['voice'],
          pinned: false,
        };
        const id = await createNote(user.uid, obj);
        setNotes((prev) => [{ id, ...obj }, ...prev]);
      } else if (item.kind === 'inbox') {
        const obj = {
          content: String(p.content || item.title),
          source: 'voice' as const,
          status: 'unprocessed' as const,
          suggestedPriority: (['low', 'medium', 'high'].includes(String(p.suggestedPriority))
            ? String(p.suggestedPriority)
            : 'medium') as TaskPriority,
        };
        const id = await createInboxItem(user.uid, obj);
        setInboxItems((prev) => [{ id, ...obj }, ...prev]);
      } else if (item.kind === 'goal') {
        const obj = {
          title: String(p.title || item.title),
          description: String(p.description || ''),
          category: String(p.category || 'Personal'),
          targetDate: typeof p.targetDate === 'string' ? p.targetDate : undefined,
          status: 'active' as const,
          milestones: [],
        };
        const id = await createGoal(user.uid, obj);
        setGoals((prev) => [{ id, ...obj }, ...prev]);
      }
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId ? { ...t, drafts: (t.drafts || []).filter((d) => d.id !== item.id) } : t
        )
      );
      notify(`Created ${item.kind}: ${item.title}`, 'success');
    } catch {
      notify(`Could not save ${item.kind}.`, 'error');
    } finally {
      setApprovingId(null);
    }
  };

  const discardVoiceDraft = (turnId: string, draftId: string) => {
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId ? { ...t, drafts: (t.drafts || []).filter((d) => d.id !== draftId) } : t
      )
    );
  };

  const runVoiceAction = async (clean: string) => {
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/command/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        instruction: clean,
        todayIso: todayIsoDate(),
        context: {
          tasksCount: tasks.filter((t) => t.status !== 'completed').length,
          eventsCount: events.filter((e) => e.date >= todayIsoDate()).length,
          goalsCount: goals.filter((g) => g.status === 'active').length,
          inboxCount: inboxItems.filter((i) => i.status === 'unprocessed').length,
        },
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Voice command routing failed.');

    const replyText = String(json.reply || 'Command processed.');
    setTurns((prev) => [
      ...prev,
      {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: replyText,
        toolTrace: Array.isArray(json.toolTrace) ? json.toolTrace : [],
        drafts: Array.isArray(json.drafts) ? json.drafts : [],
      },
    ]);
    if (json.navigateTo) {
      setRoute(json.navigateTo as AppRoute);
    }
    if (autoSpeak) void speakText(replyText);
  };

  const askAssistant = async (prompt: string) => {
    const clean = prompt.trim();
    if (!clean || thinking) return;
    setError(null);
    const userTurn: VoiceTurn = { id: `u_${Date.now()}`, role: 'user', text: clean };
    setTurns((prev) => [...prev, userTurn]);
    setDraft('');
    setThinking(true);

    try {
      if (mode === 'action') {
        await runVoiceAction(clean);
        return;
      }

      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          message: clean,
          history: turns.slice(-8).map((t) => ({ role: t.role, content: t.text })),
          model: profile?.aiModel || 'gemini-helium',
          responseStyle: 'concise',
          memories: memories.filter((m) => m.active).slice(0, 8).map((m) => m.content),
          tasksSummary: tasks
            .filter((t) => t.status !== 'completed')
            .slice(0, 8)
            .map((t) => `- [${t.priority}] ${t.title}`)
            .join('\n'),
        }),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'Voice assistant request failed.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let reply = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const frames = buf.split('\n\n');
        buf = frames.pop() || '';
        for (const frame of frames) {
          const line = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          try {
            const payload = JSON.parse(line.slice(6));
            if (typeof payload.text === 'string') reply += payload.text;
            if (typeof payload.message === 'string') throw new Error(payload.message);
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }

      const assistantText = reply.replace(/```lifeos-actions[\s\S]*?```/g, '').trim();
      if (assistantText) {
        setTurns((prev) => [
          ...prev,
          { id: `a_${Date.now()}`, role: 'assistant', text: assistantText },
        ]);
        if (autoSpeak) void speakText(assistantText);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant error.');
    } finally {
      setThinking(false);
    }
  };

  const transcribeBlob = async (blob: Blob, fallbackMime: string) => {
    if (blob.size < 200) return;
    setTranscribing(true);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const res = String(reader.result || '');
          const idx = res.indexOf(',');
          resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        reader.onerror = () => reject(new Error('Failed to read audio clip.'));
        reader.readAsDataURL(blob);
      });
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || fallbackMime }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Transcription failed.');
      const transcript = String(json.transcript || '').trim();
      if (!transcript) {
        setError('Could not detect speech in that audio.');
      } else {
        await askAssistant(transcript);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const handleAudioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setError('Audio file exceeds the 6 MB limit.');
      return;
    }
    void transcribeBlob(file, file.type || 'audio/mp3');
  };

  const startRecording = async () => {
    setError(null);
    stopAudio();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(
        'Microphone recording is not supported in this browser. Upload an audio clip or type your message below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) chunksRef.current.push(evt.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        void transcribeBlob(blob, 'audio/webm');
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(describeMicrophoneError(err, 'type below'));
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Voice AI Assistant"
        subtitle="Talk hands-free with Gemini speech-to-text, natural spoken replies, and approval-gated voice-controlled actions."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl os-glass">
              <button
                type="button"
                onClick={() => setMode('chat')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  mode === 'chat' ? 'os-nav-active' : 'text-muted'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Conversation
              </button>
              <button
                type="button"
                onClick={() => setMode('action')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  mode === 'action' ? 'os-nav-active' : 'text-muted'
                }`}
              >
                <Command className="w-3.5 h-3.5" /> Voice Actions
              </button>
            </div>
            <select
              value={voice}
              onChange={(e) => setVoice(e.target.value as (typeof VOICES)[number])}
              aria-label="Voice persona"
              className="os-input px-3 py-2 rounded-xl text-xs font-medium"
            >
              {VOICES.map((v) => (
                <option key={v} value={v}>
                  Voice: {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAutoSpeak((v) => !v)}
              className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {autoSpeak ? (
                <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              {autoSpeak ? 'Auto-Speak On' : 'Auto-Speak Off'}
            </button>
          </div>
        }
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-4 os-card p-6 flex flex-col items-center text-center gap-5">
          <div className="relative">
            {recording && (
              <span
                aria-hidden="true"
                className="absolute -inset-4 rounded-full bg-cyan-400/25 animate-ping"
              />
            )}
            <button
              type="button"
              onClick={recording ? stopRecording : startRecording}
              disabled={transcribing || thinking}
              aria-label={recording ? 'Stop recording' : 'Start voice recording'}
              className={`relative w-28 h-28 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:opacity-60 border ${
                recording
                  ? 'bg-gradient-to-br from-rose-500 to-violet-600 border-rose-300/60 shadow-[0_0_40px_rgba(244,63,94,0.55)]'
                  : 'bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 border-white/25 shadow-[0_0_40px_rgba(59,130,246,0.45)] hover:scale-105'
              }`}
            >
              {transcribing || thinking ? (
                <Loader2 className="w-10 h-10 text-white animate-spin" />
              ) : recording ? (
                <Square className="w-9 h-9 text-white fill-white" />
              ) : (
                <Mic className="w-10 h-10 text-white" />
              )}
            </button>
          </div>

          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold">
              {recording
                ? 'Listening... click to send'
                : transcribing
                ? 'Transcribing audio...'
                : thinking
                ? mode === 'action'
                  ? 'Routing voice command...'
                  : 'Thinking...'
                : speaking
                ? 'Speaking reply...'
                : mode === 'action'
                ? 'Speak a workspace command'
                : 'Tap to speak'}
            </h2>
            <p className="text-xs text-muted max-w-[240px]">
              {mode === 'action'
                ? 'Say "Create a high-priority task to review Q1 specs tomorrow" or "Schedule a focus block at 3pm". Mutations require your approval.'
                : 'Audio is transcribed server-side with Gemini Transcribe and answered using your active tasks and memories.'}
            </p>
          </div>

          <input
            ref={audioFileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={handleAudioFile}
          />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={recording || transcribing || thinking}
              onClick={() => audioFileRef.current?.click()}
              className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Audio
            </button>
            {speaking && (
              <button
                type="button"
                onClick={stopAudio}
                className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Stop Speaking
              </button>
            )}
          </div>
        </section>

        <section className="lg:col-span-8 os-card p-5 flex flex-col min-h-[440px]">
          {error && (
            <div
              role="alert"
              className="mb-3 p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 text-xs text-rose-500 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          <div className="flex-1 overflow-y-auto space-y-3 mb-4 max-h-[440px] pr-1">
            {turns.length === 0 ? (
              <EmptyGlassState
                icon={mode === 'action' ? Command : Mic}
                title={mode === 'action' ? 'Voice Actions ready' : 'Ready for voice commands'}
                description={
                  mode === 'action'
                    ? 'Speak or type an instruction to draft tasks, calendar blocks, notes, or navigate modules hands-free.'
                    : 'Ask about your priorities today, brainstorm ideas, or practice explaining a concept aloud.'
                }
              />
            ) : (
              turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm space-y-2.5 ${
                      turn.role === 'user'
                        ? 'bg-gradient-to-r from-violet-600/90 to-blue-600/90 text-white border border-white/15'
                        : 'os-subpanel'
                    }`}
                  >
                    {turn.role === 'assistant' ? (
                      <>
                        {turn.toolTrace && turn.toolTrace.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {turn.toolTrace.map((tr, i) => (
                              <span
                                key={i}
                                className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-400/25"
                              >
                                {tr.tool}: {tr.detail}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="os-prose text-sm">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.text}</ReactMarkdown>
                        </div>
                        {turn.drafts && turn.drafts.length > 0 && (
                          <div className="space-y-2 pt-2 border-t os-divider">
                            <div className="text-[11px] font-semibold text-amber-500 dark:text-amber-300">
                              Awaiting your approval
                            </div>
                            {turn.drafts.map((d) => (
                              <div
                                key={d.id}
                                className="p-3 rounded-xl bg-white/[0.04] border border-white/15 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold capitalize">
                                    {d.kind}: {d.title}
                                  </div>
                                  <div className="text-[11px] text-muted">{d.summary}</div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => discardVoiceDraft(turn.id, d.id)}
                                    aria-label={`Discard ${d.title}`}
                                    className="p-1.5 rounded-lg text-muted hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={approvingId === d.id}
                                    onClick={() => approveVoiceDraft(turn.id, d)}
                                    className="os-btn-primary px-3 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    {approvingId === d.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Check className="w-3 h-3" />
                                    )}
                                    Approve
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => speakText(turn.text)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-500 dark:text-cyan-300 hover:underline cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" /> Play audio
                        </button>
                      </>
                    ) : (
                      turn.text
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askAssistant(draft);
            }}
            className="os-chat-input-shell"
          >
            <div className="os-chat-input-inner flex items-center gap-2 p-2">
              <GlassIconBadge icon={mode === 'action' ? Command : Mic} tone="cyan" size="sm" />
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  mode === 'action'
                    ? 'Speak or type a command (e.g., add task finish slides tomorrow)...'
                    : 'Or type a message to hear it answered...'
                }
                aria-label="Voice assistant text prompt"
                className="flex-1 bg-transparent px-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() || thinking}
                className="os-btn-primary p-2.5 rounded-xl cursor-pointer disabled:opacity-50"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
