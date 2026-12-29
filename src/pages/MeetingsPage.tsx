import React, { useRef, useState } from 'react';
import { CheckSquare, Clock, Loader2, Mic, Sparkles, Square, Trash2, Upload } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createTask } from '../lib/firestore';
import { createMeeting, deleteMeeting, updateMeeting } from '../lib/firestoreExtended';
import { describeMicrophoneError, todayIsoDate } from '../utils/validation';
import type { MeetingActionItem, MeetingItem } from '../types/lifeos';

export const MeetingsPage: React.FC = () => {
  const { user, meetings, setMeetings, setTasks, notify } = useApp();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [transcript, setTranscript] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const transcribeBase64 = async (audioBase64: string, mimeType: string) => {
    setTranscribing(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ audioBase64, mimeType }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Transcription failed.');
      const text = String(json.transcript || '').trim();
      setTranscript((prev) => (prev ? `${prev}\n\n${text}` : text));
      notify('Meeting audio transcribed.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Transcription error.', 'error');
    } finally {
      setTranscribing(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      notify('Audio recording unavailable in this browser. Paste a transcript instead.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          const idx = dataUrl.indexOf(',');
          void transcribeBase64(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl, blob.type || 'audio/webm');
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (err) {
      notify(describeMicrophoneError(err, 'paste a transcript instead'), 'error');
    }
  };

  const handleAudioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      notify('Audio file exceeds 6 MB limit.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || '');
      const idx = dataUrl.indexOf(',');
      void transcribeBase64(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl, file.type || 'audio/mp3');
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim() || transcript.trim().length < 20) {
      notify('Add a title and transcript (20+ characters).', 'error');
      return;
    }
    setAnalyzing(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/meeting-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ title: title.trim(), transcript }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not analyze meeting.');

      const decisions = Array.isArray(json.decisions) ? json.decisions.map(String).slice(0, 20) : [];
      const actionItems: MeetingActionItem[] = Array.isArray(json.actionItems)
        ? json.actionItems.slice(0, 20).map((a: { title?: string; owner?: string; priority?: string }, idx: number) => ({
            id: `act_${Date.now()}_${idx}`,
            title: String(a.title || 'Follow up').slice(0, 180),
            owner: a.owner ? String(a.owner).slice(0, 80) : undefined,
            priority: a.priority === 'high' || a.priority === 'low' ? a.priority : 'medium',
            addedToTasks: false,
          }))
        : [];
      const summary = String(json.summary || '').slice(0, 4000);

      const id = await createMeeting(user.uid, {
        title: title.trim(),
        date,
        transcript,
        summary,
        decisions,
        actionItems,
      });
      setMeetings((prev) => [{ id, title: title.trim(), date, transcript, summary, decisions, actionItems }, ...prev]);
      setTitle('');
      setTranscript('');
      notify('Meeting summary and action items saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Analysis failed.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAddActionToTask = async (meeting: MeetingItem, item: MeetingActionItem) => {
    if (!user || item.addedToTasks) return;
    try {
      const taskId = await createTask(user.uid, {
        title: item.title,
        description: `From meeting: ${meeting.title}${item.owner ? ` (Owner: ${item.owner})` : ''}`,
        status: 'todo',
        priority: item.priority,
        category: 'Meetings',
        dueDate: todayIsoDate(),
        source: 'meeting_assistant',
      });
      setTasks((prev) => [
        {
          id: taskId,
          title: item.title,
          description: `From meeting: ${meeting.title}`,
          status: 'todo',
          priority: item.priority,
          category: 'Meetings',
          dueDate: todayIsoDate(),
        },
        ...prev,
      ]);
      const nextItems = meeting.actionItems.map((a) => (a.id === item.id ? { ...a, addedToTasks: true } : a));
      await updateMeeting(user.uid, meeting.id, { actionItems: nextItems });
      setMeetings((prev) => prev.map((m) => (m.id === meeting.id ? { ...m, actionItems: nextItems } : m)));
      notify('Added action item to Tasks.', 'success');
    } catch {
      notify('Could not create task.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    const snap = meetings;
    setMeetings((prev) => prev.filter((m) => m.id !== id));
    await deleteMeeting(user.uid, id).catch(() => setMeetings(snap));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Meeting Assistant"
        subtitle="Record or upload meeting audio for Gemini transcription, then extract decisions and push action items to Tasks."
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <form onSubmit={handleAnalyze} className="lg:col-span-5 os-card p-5 space-y-4">
          <h2 className="font-display text-base font-semibold">Capture &amp; Analyze Meeting</h2>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Meeting title (e.g., Sprint Planning)" className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm" required />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm" />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={toggleRecording}
              disabled={transcribing}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                recording ? 'bg-rose-500/25 border border-rose-400/50 text-rose-200' : 'os-btn-secondary'
              }`}
            >
              {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5 text-cyan-400" />}
              {recording ? 'Stop Recording' : 'Record Audio'}
            </button>
            <input ref={fileRef} type="file" accept="audio/*" onChange={handleAudioFile} className="hidden" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={transcribing}
              className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {transcribing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {transcribing ? 'Transcribing...' : 'Upload Audio'}
            </button>
          </div>

          <textarea
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Record audio above or paste meeting transcript notes here..."
            rows={8}
            className="os-input w-full p-3.5 rounded-2xl text-sm leading-relaxed resize-y"
            required
          />

          <button type="submit" disabled={analyzing} className="os-btn-primary w-full py-3 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
            {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {analyzing ? 'Extracting Insights...' : 'Summarize & Extract Action Items'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          {meetings.length === 0 ? (
            <div className="os-card p-6">
              <EmptyGlassState icon={Clock} title="No meetings saved yet" description="Capture or paste a transcript on the left to extract summaries, decisions, and tasks." />
            </div>
          ) : (
            meetings.map((m) => (
              <article key={m.id} className="os-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <GlassIconBadge icon={Clock} tone="rose" size="sm" />
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold truncate">{m.title}</h3>
                      <p className="text-xs text-muted font-mono">{m.date}</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => handleDelete(m.id)} aria-label={`Delete '${m.title}'`} className="p-1.5 text-muted hover:text-rose-400 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm text-secondary leading-relaxed">{m.summary}</p>
                {m.decisions.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-cyan-600 dark:text-cyan-300">Key Decisions</div>
                    <ul className="list-disc pl-5 text-xs text-secondary space-y-1">
                      {m.decisions.map((d, idx) => <li key={idx}>{d}</li>)}
                    </ul>
                  </div>
                )}
                {m.actionItems.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-violet-600 dark:text-violet-300">Action Items</div>
                    {m.actionItems.map((act) => (
                      <div key={act.id} className="p-2.5 rounded-xl os-subpanel flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{act.title}</div>
                          <div className="text-[11px] text-muted capitalize">{act.priority}{act.owner ? ` · ${act.owner}` : ''}</div>
                        </div>
                        <button
                          type="button"
                          disabled={act.addedToTasks}
                          onClick={() => handleAddActionToTask(m, act)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                            act.addedToTasks ? 'bg-emerald-500/15 text-emerald-400 cursor-default' : 'os-btn-secondary'
                          }`}
                        >
                          <CheckSquare className="w-3 h-3" /> {act.addedToTasks ? 'Added' : 'Add Task'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
