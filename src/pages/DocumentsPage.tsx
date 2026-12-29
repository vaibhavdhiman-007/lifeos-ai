import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  FileText,
  Loader2,
  MessageSquare,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, GlassIconBadge, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import {
  deleteDocumentAndChunks,
  listDocumentChunks,
  saveIndexedDocument,
} from '../lib/firestore';
import { formatBytes, isAllowedDocumentFile } from '../utils/validation';
import type { Citation, DocumentRecord } from '../types/lifeos';

interface QaEntry {
  question: string;
  answer: string;
  citations: Citation[];
}

export const DocumentsPage: React.FC = () => {
  const { user, documents, setDocuments, setSelectedChatDocId, setRoute, notify } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaHistory, setQaHistory] = useState<QaEntry[]>([]);

  const handleUpload = async (file: File) => {
    if (!user) return;
    setError(null);
    const check = isAllowedDocumentFile(file.name, file.size);
    if (!check.ok) {
      setError(check.error || 'Invalid file.');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/documents/extract', {
        method: 'POST',
        headers: authHeaders,
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Document indexing failed.');
      }

      await saveIndexedDocument(user.uid, data);
      const record: DocumentRecord = {
        id: data.documentId,
        name: data.name,
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        chunkCount: data.chunks.length,
        pageCount: data.pageCount,
        summary: data.summary,
        status: 'indexed',
        vectorBackend: data.vectorBackend,
      };
      setDocuments((prev) => [record, ...prev]);
      setSelectedDoc(record);
      notify(`Indexed "${data.name}" (${data.chunks.length} chunks).`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async (docRec: DocumentRecord) => {
    if (!user) return;
    setDocuments((prev) => prev.filter((d) => d.id !== docRec.id));
    if (selectedDoc?.id === docRec.id) setSelectedDoc(null);
    try {
      await deleteDocumentAndChunks(user.uid, docRec.id);
      const authHeaders = await getAuthHeaders();
      await fetch(`/api/qdrant/documents/${encodeURIComponent(docRec.id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      }).catch(() => {});
      notify('Document and vector index removed.', 'info');
    } catch {
      notify('Could not delete document.', 'error');
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !question.trim() || asking) return;
    setError(null);
    setAsking(true);
    try {
      const chunks = await listDocumentChunks(user.uid, selectedDoc?.id);
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/documents/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          question: question.trim(),
          documentId: selectedDoc?.id,
          chunks,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'RAG query failed.');
      setQaHistory((prev) => [
        ...prev,
        { question: question.trim(), answer: data.answer, citations: data.citations || [] },
      ]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not answer question.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        subtitle="Upload PDF, DOCX, TXT, or MD files for vector indexing and grounded Q&A with page citations."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUpload(f);
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{uploading ? 'Indexing...' : 'Upload Document'}</span>
            </button>
          </>
        }
      />

      {error && (
        <div role="alert" className="os-card p-4 border-rose-400/35 text-sm text-rose-500 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-5 os-card p-5 space-y-3.5">
          <div className="flex items-center justify-between pb-3 border-b os-divider">
            <h2 className="font-display text-base font-semibold">Indexed Library</h2>
            <span className="text-xs font-mono text-muted tabular-nums">{documents.length} files</span>
          </div>

          {documents.length === 0 ? (
            <EmptyGlassState
              icon={FileText}
              title="No documents uploaded yet"
              description="Upload study notes, research PDFs, or reports (max 10 MB) to start semantic Q&A."
              action={
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Choose a File
                </button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {documents.map((d) => {
                const active = selectedDoc?.id === d.id;
                return (
                  <div
                    key={d.id}
                    className={`rounded-2xl p-3.5 border transition-all ${
                      active
                        ? 'bg-gradient-to-br from-violet-500/20 via-blue-500/12 to-cyan-400/10 border-violet-400/45 shadow-[0_6px_24px_rgba(139,92,246,0.2)]'
                        : 'os-subpanel hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <GlassIconBadge icon={FileText} tone={active ? 'cyan' : 'violet'} size="sm" />
                      <button
                        type="button"
                        onClick={() => setSelectedDoc(active ? null : d)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-sm font-semibold truncate">{d.name}</div>
                        <div className="text-xs text-muted font-mono tabular-nums mt-0.5">
                          {formatBytes(d.sizeBytes)} · {d.pageCount}p · {d.chunkCount} chunks
                        </div>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChatDocId(d.id);
                            setRoute('chat');
                          }}
                          aria-label={`Open '${d.name}' in AI Chat`}
                          className="p-1.5 rounded-lg text-muted hover:text-cyan-400 cursor-pointer transition-colors"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(d)}
                          aria-label={`Delete '${d.name}'`}
                          className="p-1.5 rounded-lg text-muted hover:text-rose-400 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {d.summary && <p className="text-xs text-muted mt-2.5 line-clamp-2 leading-relaxed">{d.summary}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 os-card p-5 sm:p-6 flex flex-col min-h-[520px]">
          <div className="pb-3.5 border-b os-divider flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold">Chat with Documents</h2>
              <p className="text-xs text-muted mt-0.5">
                {selectedDoc ? `Searching inside ${selectedDoc.name}` : 'Searching across all uploaded documents'}
              </p>
            </div>
            {selectedDoc && (
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                className="text-xs font-medium text-violet-600 dark:text-cyan-300 hover:underline cursor-pointer"
              >
                Search all
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto py-5 space-y-5">
            {qaHistory.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-sm text-muted py-16 max-w-sm mx-auto">
                Ask a question grounded in your indexed documents. Answers include exact source citations and page numbers.
              </div>
            ) : (
              qaHistory.map((item, idx) => (
                <div key={idx} className="space-y-3">
                  <div className="flex justify-end">
                    <div className="bg-gradient-to-br from-violet-600/90 via-blue-600/85 to-cyan-600/80 border border-white/25 text-white px-4 py-2.5 rounded-2xl text-sm max-w-[85%] shadow-lg">
                      {item.question}
                    </div>
                  </div>
                  <div className="os-subpanel rounded-2xl p-4 space-y-3">
                    <div className="os-prose">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.answer}</ReactMarkdown>
                    </div>
                    {item.citations.length > 0 && (
                      <div className="pt-2.5 border-t os-divider space-y-1.5">
                        <div className="text-xs font-semibold text-secondary">Sources</div>
                        {item.citations.map((c, cIdx) => (
                          <div key={cIdx} className="text-xs text-muted flex flex-wrap gap-1.5">
                            <span className="text-violet-600 dark:text-cyan-300 font-medium">
                              [{cIdx + 1}] {c.documentName} · Page {c.pageNumber ?? 1}
                            </span>
                            {typeof c.score === 'number' && (
                              <span className="font-mono tabular-nums opacity-75">
                                ({Math.round(c.score * 100)}% match)
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAsk} className="pt-3 border-t os-divider">
            <div className="os-chat-input-shell">
              <div className="os-chat-input-inner flex items-center gap-2 px-3 py-1.5">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={documents.length ? 'Ask a question about your documents...' : 'Upload a document first...'}
                  disabled={documents.length === 0 || asking}
                  aria-label="Ask document question"
                  className="flex-1 bg-transparent px-2 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={documents.length === 0 || asking || !question.trim()}
                  aria-label="Submit document question"
                  className="os-btn-primary p-2.5 rounded-xl cursor-pointer disabled:opacity-45"
                >
                  {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
