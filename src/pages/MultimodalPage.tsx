import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CheckSquare, Image as ImageIcon, Loader2, Sparkles, StickyNote, Upload } from 'lucide-react';
import { useApp } from '../components/AppContext';
import { PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import { createTask } from '../lib/firestore';
import { createNote } from '../lib/firestoreExtended';

function resizeImageToBase64(file: File, maxDim = 1400): Promise<{ base64: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable.'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const mimeType: 'image/png' | 'image/jpeg' | 'image/webp' =
          file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, 0.85);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ base64, mimeType, dataUrl });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const MultimodalPage: React.FC = () => {
  const { user, setTasks, setNotes, notify } = useApp();
  const [image, setImage] = useState<{ base64: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; dataUrl: string; name: string } | null>(null);
  const [prompt, setPrompt] = useState('Analyze this image, summarize key details, and extract any actionable follow-up tasks.');
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState('');
  const [extractedTasks, setExtractedTasks] = useState<string[]>([]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      notify('Please upload a PNG, JPEG, or WebP image.', 'error');
      return;
    }
    try {
      const processed = await resizeImageToBase64(file);
      setImage({ ...processed, name: file.name });
      setAnalysis('');
      setExtractedTasks([]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Image processing failed.', 'error');
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!image || !prompt.trim()) return;
    setBusy(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/multimodal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          imageBase64: image.base64,
          mimeType: image.mimeType,
          prompt: prompt.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vision analysis failed.');
      setAnalysis(String(data.analysis || ''));
      setExtractedTasks(Array.isArray(data.extractedTasks) ? data.extractedTasks.map(String) : []);
      notify('Image analyzed.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Analysis failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveAsNote = async () => {
    if (!user || !analysis) return;
    try {
      const obj = {
        title: `Vision Note: ${image?.name || 'Image'}`,
        content: analysis,
        tags: ['multimodal', 'vision'],
        pinned: false,
      };
      const id = await createNote(user.uid, obj);
      setNotes((prev) => [{ id, ...obj }, ...prev]);
      notify('Analysis saved to Smart Notes.', 'success');
    } catch {
      notify('Could not save note.', 'error');
    }
  };

  const addTask = async (title: string) => {
    if (!user) return;
    try {
      const obj = {
        title: title.slice(0, 180),
        description: `Extracted from ${image?.name || 'uploaded image'}.`,
        status: 'todo' as const,
        priority: 'medium' as const,
        category: 'Vision',
        source: 'multimodal',
      };
      const id = await createTask(user.uid, obj);
      setTasks((prev) => [{ id, ...obj }, ...prev]);
      setExtractedTasks((prev) => prev.filter((t) => t !== title));
      notify('Task added.', 'success');
    } catch {
      notify('Could not create task.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Multimodal AI Workspace"
        subtitle="Inspect whiteboards, diagrams, screenshots, or handwritten notes with Gemini vision. Images are processed in memory and never stored as large database blobs."
      />

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAnalyze} className="lg:col-span-5 os-card p-6 space-y-4">
          <label className="block border border-dashed border-white/25 hover:border-cyan-400/60 rounded-2xl p-6 text-center cursor-pointer transition-colors">
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFile} className="hidden" />
            {image ? (
              <div className="space-y-3">
                <img src={image.dataUrl} alt={image.name} className="max-h-60 mx-auto rounded-xl object-contain" />
                <p className="text-xs text-muted truncate">{image.name} (click to replace)</p>
              </div>
            ) : (
              <div className="space-y-2 py-6">
                <Upload className="w-8 h-8 mx-auto text-cyan-400" />
                <div className="text-sm font-semibold">Upload PNG, JPEG, or WebP</div>
                <div className="text-xs text-muted">Automatically resized locally for fast vision analysis</div>
              </div>
            )}
          </label>

          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask a question about this image..."
            className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
          />

          <button
            type="submit"
            disabled={!image || busy || !prompt.trim()}
            className="os-btn-primary w-full py-2.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {busy ? 'Analyzing Image...' : 'Analyze with Gemini Vision'}
          </button>
        </form>

        <section className="lg:col-span-7 os-card p-6 space-y-4 min-h-[320px]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-lg font-semibold">Vision Insights</h2>
            </div>
            {analysis && (
              <button
                type="button"
                onClick={saveAsNote}
                className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <StickyNote className="w-3.5 h-3.5" /> Save as Note
              </button>
            )}
          </div>

          {!analysis ? (
            <div className="py-16 text-center text-sm text-muted">
              Upload an image and click Analyze to view structured insights and extracted tasks here.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="os-prose text-sm">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{analysis}</ReactMarkdown>
              </div>
              {extractedTasks.length > 0 && (
                <div className="pt-4 border-t os-divider space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Extracted Action Items
                  </div>
                  {extractedTasks.map((t) => (
                    <div key={t} className="p-3 rounded-xl os-subpanel flex items-center justify-between gap-3">
                      <span className="text-sm">{t}</span>
                      <button
                        type="button"
                        onClick={() => addTask(t)}
                        className="os-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <CheckSquare className="w-3.5 h-3.5 text-cyan-400" /> Add Task
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
