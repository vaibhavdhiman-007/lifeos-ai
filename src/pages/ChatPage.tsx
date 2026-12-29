import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Copy,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { GlassIconBadge, SkeletonRows } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import {
  addMessage,
  createConversation,
  createEvent,
  createMemory,
  createTask,
  deleteConversation,
  listDocumentChunks,
  listMessages,
} from '../lib/firestore';
import { rankChunksHybrid } from '../utils/rag';
import { todayIsoDate } from '../utils/validation';
import type { Citation, Message, SuggestedAction } from '../types/lifeos';

function parseActionsAndCleanMarkdown(raw: string): {
  cleanText: string;
  actions: SuggestedAction[];
} {
  const regex = /```lifeos-actions\s*([\s\S]*?)```/i;
  const match = raw.match(regex);
  if (!match) return { cleanText: raw, actions: [] };

  let actions: SuggestedAction[] = [];
  try {
    const parsed = JSON.parse(match[1].trim());
    if (Array.isArray(parsed)) {
      actions = parsed.slice(0, 6).map((item, idx) => ({
        id: `act_${Date.now()}_${idx}`,
        actionType:
          item.actionType === 'create_event' || item.actionType === 'save_memory'
            ? item.actionType
            : 'create_task',
        label: String(item.label || item.payload?.title || 'Apply Action').slice(0, 80),
        payload: typeof item.payload === 'object' && item.payload ? item.payload : {},
        applied: false,
      }));
    }
  } catch {
    actions = [];
  }

  return {
    cleanText: raw.replace(regex, '').trim(),
    actions,
  };
}

export const ChatPage: React.FC = () => {
  const {
    user,
    profile,
    memories,
    documents,
    tasks,
    setTasks,
    setEvents,
    setMemories,
    conversations,
    setConversations,
    selectedChatDocId,
    setSelectedChatDocId,
    notify,
  } = useApp();

  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [convSearch, setConvSearch] = useState('');
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [appliedActionIds, setAppliedActionIds] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!activeConvId && conversations.length > 0) {
      setActiveConvId(conversations[0].id);
    }
  }, [conversations, activeConvId]);

  useEffect(() => {
    if (!user || !activeConvId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMsgs(true);
    listMessages(user.uid, activeConvId)
      .then((list) => {
        if (!cancelled) setMessages(list);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load conversation messages.');
      })
      .finally(() => {
        if (!cancelled) setLoadingMsgs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamDraft]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview || '').toLowerCase().includes(q)
    );
  }, [conversations, convSearch]);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === selectedChatDocId) || null,
    [documents, selectedChatDocId]
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      notify('Could not copy message.', 'error');
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleNewChat = async () => {
    if (!user) return;
    setError(null);
    const id = await createConversation(
      user.uid,
      'New Conversation',
      profile?.aiModel || 'gemini-helium',
      activeDoc?.id,
      activeDoc?.name
    );
    setConversations((prev) => [
      {
        id,
        title: 'New Conversation',
        model: profile?.aiModel || 'gemini-helium',
        documentId: activeDoc?.id,
        documentName: activeDoc?.name,
        lastMessagePreview: '',
        messageCount: 0,
      },
      ...prev,
    ]);
    setActiveConvId(id);
    setMessages([]);
  };

  const handleDeleteChat = async (id: string) => {
    if (!user) return;
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
    try {
      await deleteConversation(user.uid, id);
    } catch {
      notify('Could not delete conversation.', 'error');
    }
  };

  const handleApplyAction = async (action: SuggestedAction) => {
    if (!user || appliedActionIds.has(action.id)) return;
    try {
      const p = action.payload;
      if (action.actionType === 'create_task') {
        const title = String(p.title || action.label).slice(0, 180);
        const taskData = {
          title,
          description: String(p.description || '').slice(0, 1000),
          status: 'todo' as const,
          priority: (p.priority === 'high' || p.priority === 'low' ? p.priority : 'medium') as 'low' | 'medium' | 'high',
          category: String(p.category || 'AI Plan').slice(0, 60),
          dueDate: typeof p.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) ? p.dueDate : todayIsoDate(),
          focusMinutes: 45,
          source: 'ai_chat',
        };
        const id = await createTask(user.uid, taskData);
        setTasks((prev) => [{ id, ...taskData }, ...prev]);
        notify(`Added task: ${title}`, 'success');
      } else if (action.actionType === 'create_event') {
        const evtData = {
          title: String(p.title || action.label).slice(0, 180),
          description: String(p.description || '').slice(0, 500),
          date: typeof p.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) ? p.dueDate : todayIsoDate(),
          startTime: typeof p.startTime === 'string' ? p.startTime : '10:00',
          endTime: typeof p.endTime === 'string' ? p.endTime : '11:00',
          color: 'violet' as const,
        };
        const id = await createEvent(user.uid, evtData);
        setEvents((prev) => [...prev, { id, ...evtData }]);
        notify(`Scheduled: ${evtData.title}`, 'success');
      } else if (action.actionType === 'save_memory') {
        const memData = {
          content: String(p.description || p.title || action.label).slice(0, 800),
          category: 'fact' as const,
          importance: 3,
          source: 'AI Chat',
          active: true,
        };
        const id = await createMemory(user.uid, memData);
        setMemories((prev) => [{ id, ...memData }, ...prev]);
        notify('Saved to AI Memory.', 'success');
      }
      setAppliedActionIds((prev) => new Set(prev).add(action.id));
    } catch {
      notify('Could not apply action.', 'error');
    }
  };

  const handleSend = async (e?: React.FormEvent, preset?: string) => {
    e?.preventDefault();
    const text = (preset ?? input).trim();
    if (!user || !text || streaming) return;
    setError(null);
    setInput('');
    setStreaming(true);
    setStreamDraft('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let convId = activeConvId;
      let nextCount = messages.length;
      let isFirstTurn = messages.length === 0;

      if (!convId) {
        convId = await createConversation(
          user.uid,
          text.slice(0, 60),
          profile?.aiModel || 'gemini-helium',
          activeDoc?.id,
          activeDoc?.name
        );
        setConversations((prev) => [
          {
            id: convId!,
            title: text.slice(0, 60),
            model: profile?.aiModel || 'gemini-helium',
            documentId: activeDoc?.id,
            documentName: activeDoc?.name,
            lastMessagePreview: text,
            messageCount: 1,
          },
          ...prev,
        ]);
        setActiveConvId(convId);
        nextCount = 0;
        isFirstTurn = true;
      }

      const userMsg: Message = { id: `tmp_u_${Date.now()}`, role: 'user', content: text };
      setMessages((prev) => [...prev, userMsg]);
      await addMessage(
        user.uid,
        convId,
        { role: 'user', content: text },
        nextCount + 1,
        isFirstTurn ? text.slice(0, 60) : undefined
      );

      let documentContext: Array<{
        documentId?: string;
        documentName: string;
        pageNumber?: number;
        text: string;
        score?: number;
      }> = [];
      if (selectedChatDocId) {
        const chunks = await listDocumentChunks(user.uid, selectedChatDocId);
        const top = rankChunksHybrid(text, [], chunks, { topK: 4, minScore: 0 });
        documentContext = top.map((c) => ({
          documentId: c.documentId,
          documentName: c.documentName,
          pageNumber: c.pageNumber,
          text: c.text.slice(0, 1500),
          score: c.score,
        }));
      }

      const activeMemories =
        profile?.memoryEnabled !== false
          ? memories.filter((m) => m.active).slice(0, 12).map((m) => m.content)
          : [];

      const tasksSummary = tasks
        .filter((t) => t.status !== 'completed')
        .slice(0, 8)
        .map((t) => `- [${t.priority}] ${t.title} (${t.status})`)
        .join('\n');

      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          model: profile?.aiModel || 'gemini-helium',
          responseStyle: profile?.responseStyle || 'balanced',
          memories: activeMemories,
          documentContext,
          tasksSummary: tasksSummary || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({ error: 'Stream failed.' }));
        throw new Error(errBody.error || 'Could not reach AI assistant.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let rawFull = '';
      let finalCitations: Citation[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          const eventLine = part.split('\n').find((l) => l.startsWith('event: '));
          const dataLine = part.split('\n').find((l) => l.startsWith('data: '));
          if (!dataLine) continue;
          const ev = eventLine ? eventLine.slice(7).trim() : 'message';
          let payload: { text?: string; citations?: Citation[]; message?: string } | null = null;
          try {
            payload = JSON.parse(dataLine.slice(6));
          } catch {
            continue;
          }
          if (ev === 'delta' && payload?.text) {
            rawFull += payload.text;
            setStreamDraft(rawFull.replace(/```lifeos-actions[\s\S]*$/i, ''));
          } else if (ev === 'done') {
            finalCitations = payload?.citations || [];
          } else if (ev === 'error') {
            throw new Error(payload?.message || 'AI streaming error.');
          }
        }
      }

      if (!rawFull.trim()) {
        setStreamDraft('');
        return;
      }

      const { cleanText, actions } = parseActionsAndCleanMarkdown(rawFull);
      const savedId = await addMessage(
        user.uid,
        convId,
        {
          role: 'assistant',
          content: cleanText,
          citations: finalCitations,
          suggestedActions: actions,
        },
        nextCount + 2
      );
      const assistantMsg: Message = {
        id: savedId || `tmp_a_${Date.now()}`,
        role: 'assistant',
        content: cleanText,
        citations: finalCitations,
        suggestedActions: actions,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setStreamDraft('');
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                title: isFirstTurn ? text.slice(0, 60) : c.title,
                lastMessagePreview: cleanText.slice(0, 140),
                messageCount: nextCount + 2,
              }
            : c
        )
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        notify('Generation stopped.', 'info');
      } else {
        setError(err instanceof Error ? err.message : 'Chat request failed.');
      }
      setStreamDraft('');
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const prompts = [
    'Create a 7-day study plan for Machine Learning and suggest tasks.',
    'Review my open tasks and tell me what to focus on first today.',
    'Draft a balanced morning deep-work routine I can add to my calendar.',
  ];

  return (
    <div className="h-[calc(100vh-8.25rem)] min-h-[560px] flex gap-4">
      {/* Glass Conversation Sidebar */}
      <aside className="hidden lg:flex flex-col w-72 os-card p-3.5 shrink-0 gap-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="os-btn-primary w-full py-2.5 px-3.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Chat</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={convSearch}
            onChange={(e) => setConvSearch(e.target.value)}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            className="os-input w-full pl-8 pr-3 py-2 rounded-xl text-xs"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
          {filteredConversations.length === 0 ? (
            <p className="text-xs text-muted text-center py-8 px-2">
              {convSearch ? 'No matching chats.' : 'No conversations yet.'}
            </p>
          ) : (
            filteredConversations.map((c) => {
              const active = activeConvId === c.id;
              return (
                <div
                  key={c.id}
                  className={`group flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-xs border transition-colors ${
                    active
                      ? 'bg-gradient-to-r from-violet-500/20 to-blue-500/15 border-violet-400/35 text-[var(--text-primary)]'
                      : 'border-transparent text-secondary hover:bg-white/8'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveConvId(c.id)}
                    className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 text-cyan-400/80" />
                    <span className="truncate font-medium">{c.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteChat(c.id)}
                    aria-label={`Delete conversation '${c.title}'`}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-muted hover:text-rose-400 cursor-pointer transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Glass Chat Area */}
      <section className="flex-1 min-w-0 os-card flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b os-divider flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <GlassIconBadge icon={Sparkles} tone="cyan" size="sm" />
            <div className="min-w-0">
              <h1 className="font-display text-lg font-semibold leading-tight">AI Assistant</h1>
              <p className="text-xs text-muted truncate">
                {profile?.aiModel === 'gemini-3.5-flash-lite'
                  ? 'Gemini 3.5 Flash Lite'
                  : 'Gemini Helium'}
                {activeDoc ? ` · Grounded in ${activeDoc.name}` : ' · Memory & task aware'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedChatDocId || ''}
              onChange={(e) => setSelectedChatDocId(e.target.value || null)}
              aria-label="Ground chat in document"
              className="os-input px-3 py-1.5 rounded-xl text-xs max-w-[200px]"
            >
              <option value="">No document context</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleNewChat}
              className="lg:hidden os-btn-secondary p-2 rounded-xl cursor-pointer"
              aria-label="Start new chat"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {loadingMsgs ? (
            <SkeletonRows rows={4} />
          ) : messages.length === 0 && !streamDraft ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto gap-6 py-8">
              <GlassIconBadge icon={Sparkles} tone="violet" size="lg" />
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold">
                  How can I help you <span className="os-gradient-text">move forward?</span>
                </h2>
                <p className="text-sm text-muted leading-relaxed">
                  Ask for study plans, task prioritization, document-grounded answers, or workflow advice.
                </p>
              </div>
              <div className="grid gap-2.5 w-full">
                {prompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleSend(undefined, p)}
                    className="os-card-interactive px-4 py-3.5 text-left text-xs sm:text-sm text-secondary cursor-pointer"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`group max-w-[88%] sm:max-w-[80%] rounded-[20px] px-4 py-3.5 ${
                      m.role === 'user'
                        ? 'bg-gradient-to-br from-violet-600/90 via-blue-600/85 to-cyan-600/80 border border-white/25 text-white text-sm shadow-[0_10px_28px_rgba(99,102,241,0.28)]'
                        : 'os-subpanel'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                    ) : (
                      <div className="space-y-3">
                        <div className="os-prose">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                        </div>

                        {m.citations && m.citations.length > 0 && (
                          <div className="pt-2.5 border-t os-divider flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                            <span>Sources:</span>
                            {m.citations.map((c, idx) => (
                              <span key={idx} className="text-violet-600 dark:text-cyan-300">
                                {c.documentName} (p.{c.pageNumber ?? 1})
                              </span>
                            ))}
                          </div>
                        )}

                        {m.suggestedActions && m.suggestedActions.length > 0 && (
                          <div className="pt-2.5 border-t os-divider flex flex-wrap gap-2">
                            {m.suggestedActions.map((act) => {
                              const done = appliedActionIds.has(act.id);
                              return (
                                <button
                                  key={act.id}
                                  type="button"
                                  disabled={done}
                                  onClick={() => handleApplyAction(act)}
                                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                    done
                                      ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-300 border border-emerald-400/35'
                                      : 'os-btn-primary'
                                  }`}
                                >
                                  {done && <Check className="w-3.5 h-3.5" />}
                                  <span>{done ? 'Added' : act.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex justify-end opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => handleCopy(m.id, m.content)}
                            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-[var(--text-primary)] cursor-pointer"
                            aria-label="Copy response"
                          >
                            {copiedId === m.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {streamDraft && (
                <div className="flex justify-start">
                  <div className="max-w-[88%] sm:max-w-[80%] rounded-[20px] px-4 py-3.5 os-subpanel os-prose os-stream-cursor">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamDraft}</ReactMarkdown>
                  </div>
                </div>
              )}

              {streaming && !streamDraft && (
                <div className="flex items-center gap-2.5 text-xs text-muted px-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  <span>Thinking...</span>
                </div>
              )}
            </>
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="mx-5 mb-2 px-4 py-2.5 rounded-2xl bg-rose-500/12 border border-rose-400/35 text-xs text-rose-500 dark:text-rose-200">
            {error}
          </div>
        )}

        {/* Glowing Gradient Chat Input */}
        <form onSubmit={(e) => handleSend(e)} className="p-4 border-t os-divider">
          <div className="os-chat-input-shell">
            <div className="os-chat-input-inner flex items-center gap-2 px-3 py-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={activeDoc ? `Ask about ${activeDoc.name} or anything else...` : 'Ask anything...'}
                aria-label="Chat prompt"
                className="flex-1 bg-transparent px-2 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  aria-label="Stop generating"
                  className="px-3.5 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-rose-500/30 transition-colors"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="os-btn-primary p-2.5 rounded-xl cursor-pointer disabled:opacity-45"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </form>
      </section>
    </div>
  );
};
