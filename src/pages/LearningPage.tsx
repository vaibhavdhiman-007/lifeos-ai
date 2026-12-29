import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BrainCircuit,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Compass,
  Download,
  GraduationCap,
  Loader2,
  Network,
  Presentation,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react';
import { useApp } from '../components/AppContext';
import { EmptyGlassState, PageHeader } from '../components/GlassUI';
import { getAuthHeaders } from '../lib/firebase';
import {
  createTask,
  deleteLearningItem,
  listDocumentChunks,
  saveLearningItem,
  updateLearningItemContent,
} from '../lib/firestore';
import { scheduleSm2Card } from '../utils/osEnhancements';
import { todayIsoDate } from '../utils/validation';
import type {
  Flashcard,
  MindMapNode,
  PresentationSlide,
  QuizQuestion,
  StudyPlanDay,
} from '../types/lifeos';

type LearnTab =
  | 'notes'
  | 'quiz'
  | 'flashcards'
  | 'explain'
  | 'presentation'
  | 'study_plan'
  | 'mind_map'
  | 'exam_prep'
  | 'adaptive'
  | 'coding_tutor'
  | 'knowledge_gaps';

type AdvancedMode = 'mind_map' | 'exam_prep' | 'adaptive' | 'coding_tutor' | 'knowledge_gaps';
type LearnLevel = 'beginner' | 'intermediate' | 'advanced';

const ADVANCED_MODES: ReadonlySet<LearnTab> = new Set([
  'mind_map',
  'exam_prep',
  'adaptive',
  'coding_tutor',
  'knowledge_gaps',
]);

const TAB_LABELS: Array<{ id: LearnTab; label: string }> = [
  { id: 'notes', label: 'Notes' },
  { id: 'quiz', label: 'Quiz' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'explain', label: 'Explain' },
  { id: 'presentation', label: 'Presentation' },
  { id: 'study_plan', label: 'Study Plan' },
  { id: 'mind_map', label: 'Mind Map' },
  { id: 'exam_prep', label: 'Exam Prep' },
  { id: 'adaptive', label: 'Adaptive' },
  { id: 'coding_tutor', label: 'Coding Tutor' },
  { id: 'knowledge_gaps', label: 'Gap Detector' },
];

const MODE_LABELS: Record<LearnTab, string> = {
  notes: 'Create Notes',
  quiz: 'Create Quiz',
  flashcards: 'Create Flashcards',
  explain: 'Explain Concept',
  presentation: 'Create Presentation',
  study_plan: 'Create Study Plan',
  mind_map: 'AI Mind Map Generator',
  exam_prep: 'Exam Preparation Mode',
  adaptive: 'Adaptive Learning Path',
  coding_tutor: 'AI Coding Tutor',
  knowledge_gaps: 'Knowledge Gap Detector',
};

const SM2_BUTTONS: Array<{
  quality: 'again' | 'hard' | 'good' | 'easy';
  label: string;
  cls: string;
}> = [
  {
    quality: 'again',
    label: 'Again',
    cls: 'bg-rose-500/15 border border-rose-400/40 text-rose-600 dark:text-rose-200 hover:bg-rose-500/25',
  },
  {
    quality: 'hard',
    label: 'Hard',
    cls: 'bg-amber-500/15 border border-amber-400/40 text-amber-700 dark:text-amber-200 hover:bg-amber-500/25',
  },
  {
    quality: 'good',
    label: 'Good',
    cls: 'bg-emerald-500/15 border border-emerald-400/40 text-emerald-700 dark:text-emerald-200 hover:bg-emerald-500/25',
  },
  {
    quality: 'easy',
    label: 'Easy',
    cls: 'bg-cyan-500/15 border border-cyan-400/40 text-cyan-700 dark:text-cyan-200 hover:bg-cyan-500/25',
  },
];

export const LearningPage: React.FC = () => {
  const { user, documents, learningItems, setLearningItems, setTasks, notify } = useApp();
  const [tab, setTab] = useState<LearnTab>('notes');
  const [topic, setTopic] = useState('');
  const [docId, setDocId] = useState('');
  const [style, setStyle] = useState<'detailed' | 'concise' | 'exam-prep'>('detailed');
  const [level, setLevel] = useState<LearnLevel>('intermediate');
  const [slidesCount, setSlidesCount] = useState(6);
  const [planDays, setPlanDays] = useState(7);
  const [minutesPerDay, setMinutesPerDay] = useState(60);
  const [examDate, setExamDate] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [markdownResult, setMarkdownResult] = useState('');
  const [quizResult, setQuizResult] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [showScore, setShowScore] = useState(false);
  const [mockActive, setMockActive] = useState(false);
  const [mockSecondsLeft, setMockSecondsLeft] = useState(0);

  useEffect(() => {
    if (!mockActive || showScore) return;
    const id = window.setInterval(() => {
      setMockSecondsLeft((prev) => {
        if (prev <= 1) {
          setMockActive(false);
          setShowScore(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [mockActive, showScore]);

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [activeDeckTitle, setActiveDeckTitle] = useState('');
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const [slides, setSlides] = useState<PresentationSlide[]>([]);
  const [deckTitle, setDeckTitle] = useState('');
  const [slideIdx, setSlideIdx] = useState(0);

  const [studySchedule, setStudySchedule] = useState<StudyPlanDay[]>([]);
  const [planTitle, setPlanTitle] = useState('');
  const [addedDays, setAddedDays] = useState<Record<number, boolean>>({});

  const [mindMapTitle, setMindMapTitle] = useState('');
  const [mindMapNodes, setMindMapNodes] = useState<MindMapNode[]>([]);
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});

  const today = todayIsoDate();

  const dueCardsCount = useMemo(
    () => cards.filter((c) => !c.nextReviewDate || c.nextReviewDate <= today).length,
    [cards, today]
  );

  const mindMapTree = useMemo(() => {
    const byParent = new Map<string, MindMapNode[]>();
    const nodeIds = new Set(mindMapNodes.map((n) => n.id));
    const roots: MindMapNode[] = [];

    for (const node of mindMapNodes) {
      if (!node.parentId || node.depth === 0 || !nodeIds.has(node.parentId)) {
        roots.push(node);
      } else {
        const list = byParent.get(node.parentId) ?? [];
        list.push(node);
        byParent.set(node.parentId, list);
      }
    }

    return { roots, byParent };
  }, [mindMapNodes]);

  const toggleNode = (id: string) => {
    setCollapsedNodes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderMindMapNode = (node: MindMapNode, depth = 0): React.ReactNode => {
    const children = mindMapTree.byParent.get(node.id) ?? [];
    const isCollapsed = Boolean(collapsedNodes[node.id]);
    const toneCls =
      depth === 0
        ? 'border-violet-400/50 bg-violet-500/12'
        : depth === 1
        ? 'border-cyan-400/35 bg-cyan-500/8'
        : 'border-white/15 bg-white/[0.03]';

    return (
      <div key={node.id} className={depth > 0 ? 'ml-4 sm:ml-6 border-l border-white/15 pl-3.5 mt-2.5' : 'mt-2'}>
        <div className={`rounded-2xl border p-3.5 ${toneCls}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono uppercase tracking-wider text-violet-600 dark:text-cyan-300">
                  {depth === 0 ? 'Root' : depth === 1 ? 'Branch' : 'Concept'}
                </span>
                <span className={`font-display font-semibold ${depth === 0 ? 'text-base' : 'text-sm'}`}>
                  {node.label}
                </span>
              </div>
              {node.detail && <p className="text-xs text-secondary leading-relaxed">{node.detail}</p>}
            </div>
            {children.length > 0 && (
              <button
                type="button"
                onClick={() => toggleNode(node.id)}
                aria-label={isCollapsed ? `Expand ${node.label}` : `Collapse ${node.label}`}
                className="p-1 rounded-lg hover:bg-white/10 text-muted cursor-pointer shrink-0"
              >
                {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>
        {!isCollapsed && children.length > 0 && (
          <div className="space-y-1">{children.map((child) => renderMindMapNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const handleRateCard = async (quality: 'again' | 'hard' | 'good' | 'easy') => {
    if (!user || cards.length === 0) return;
    const current = cards[cardIdx];
    if (!current) return;
    const updated = scheduleSm2Card(current, quality, today);
    const nextCards = cards.map((c, i) => (i === cardIdx ? updated : c));
    setCards(nextCards);
    setFlipped(false);

    const nextIdx = (cardIdx + 1) % nextCards.length;
    setCardIdx(nextIdx);

    if (activeDeckId) {
      const nextContent = { title: activeDeckTitle || 'Flashcards', cards: nextCards };
      setLearningItems((prev) =>
        prev.map((item) => (item.id === activeDeckId ? { ...item, content: nextContent } : item))
      );
      try {
        await updateLearningItemContent(user.uid, activeDeckId, nextContent);
        notify(
          `Scheduled next review in ${updated.intervalDays} day${updated.intervalDays === 1 ? '' : 's'}.`,
          'success'
        );
      } catch {
        notify('Updated card locally, but could not sync schedule.', 'error');
      }
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const selectedDoc = documents.find((d) => d.id === docId);
    const effectiveTopic = topic.trim() || selectedDoc?.name || '';
    if (!effectiveTopic) {
      setError('Enter a topic or pick one of your uploaded documents.');
      return;
    }

    setError(null);
    setGenerating(true);
    try {
      let sourceText = '';
      if (selectedDoc) {
        const chunks = await listDocumentChunks(user.uid, selectedDoc.id);
        sourceText = chunks
          .sort((a, b) => a.chunkIndex - b.chunkIndex)
          .slice(0, 8)
          .map((c) => c.text)
          .join('\n\n')
          .slice(0, 10000);
      }

      const authHeaders = await getAuthHeaders();

      if (ADVANCED_MODES.has(tab)) {
        const advMode = tab as AdvancedMode;
        const res = await fetch('/api/ai/learning-advanced', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            mode: advMode,
            topic: effectiveTopic,
            level,
            sourceText: sourceText || undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not generate advanced learning material.');

        const data = (json.data || {}) as Record<string, unknown>;
        const title = String(data.title || `${MODE_LABELS[advMode]}: ${effectiveTopic}`).slice(0, 200);

        if (advMode === 'mind_map') {
          const nodes = Array.isArray(data.nodes) ? (data.nodes as MindMapNode[]) : [];
          setMindMapTitle(title);
          setMindMapNodes(nodes);
          setCollapsedNodes({});
        } else {
          setMarkdownResult(String(data.markdown || ''));
        }

        const savedId = await saveLearningItem(user.uid, {
          kind: advMode,
          title,
          sourceDocName: selectedDoc?.name,
          style: level,
          content: data,
        });
        setLearningItems((prev) => [
          {
            id: savedId,
            kind: advMode,
            title,
            sourceDocName: selectedDoc?.name,
            style: level,
            content: data,
          },
          ...prev,
        ]);
        notify(`${MODE_LABELS[advMode]} generated and saved.`, 'success');
        return;
      }

      if (tab === 'presentation') {
        const res = await fetch('/api/ai/presentation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            topic: effectiveTopic,
            slidesCount,
            sourceText: sourceText || undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not generate presentation deck.');

        const deckSlides = (json.slides || []) as PresentationSlide[];
        const title = String(json.title || effectiveTopic).slice(0, 200);
        setSlides(deckSlides);
        setDeckTitle(title);
        setSlideIdx(0);

        const savedId = await saveLearningItem(user.uid, {
          kind: 'presentation',
          title,
          sourceDocName: selectedDoc?.name,
          content: { title, slides: deckSlides },
        });
        setLearningItems((prev) => [
          {
            id: savedId,
            kind: 'presentation',
            title,
            sourceDocName: selectedDoc?.name,
            content: { title, slides: deckSlides },
          },
          ...prev,
        ]);
        notify('Presentation deck generated and saved.', 'success');
        return;
      }

      if (tab === 'study_plan') {
        const res = await fetch('/api/ai/study-plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            subject: effectiveTopic,
            days: planDays,
            minutesPerDay,
            examDate: examDate || undefined,
            sourceText: sourceText || undefined,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Could not generate study plan.');

        const schedule = (json.schedule || []) as StudyPlanDay[];
        const title = String(json.title || `${effectiveTopic} (${planDays}-Day Plan)`).slice(0, 200);
        setStudySchedule(schedule);
        setPlanTitle(title);
        setAddedDays({});

        const savedId = await saveLearningItem(user.uid, {
          kind: 'study_plan',
          title,
          sourceDocName: selectedDoc?.name,
          content: { title, schedule },
        });
        setLearningItems((prev) => [
          {
            id: savedId,
            kind: 'study_plan',
            title,
            sourceDocName: selectedDoc?.name,
            content: { title, schedule },
          },
          ...prev,
        ]);
        notify('Revision schedule created and saved.', 'success');
        return;
      }

      const res = await fetch('/api/learning/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          mode: tab,
          topic: effectiveTopic,
          style,
          sourceText: sourceText || undefined,
          sourceDocName: selectedDoc?.name,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate study material.');

      const title = String(json.data?.title || `${tab}: ${effectiveTopic}`).slice(0, 200);
      if (tab === 'quiz') {
        const qs = (json.data?.questions || []) as QuizQuestion[];
        setQuizResult(qs);
        setAnswers({});
        setShowScore(false);
      } else if (tab === 'flashcards') {
        const deck = (json.data?.cards || []) as Flashcard[];
        setCards(deck);
        setActiveDeckTitle(title);
        setCardIdx(0);
        setFlipped(false);
      } else {
        setMarkdownResult(json.data?.markdown || '');
      }

      const savedId = await saveLearningItem(user.uid, {
        kind: tab,
        title,
        sourceDocName: selectedDoc?.name,
        style,
        content: json.data || {},
      });
      if (tab === 'flashcards') setActiveDeckId(savedId);

      setLearningItems((prev) => [
        {
          id: savedId,
          kind: tab,
          title,
          sourceDocName: selectedDoc?.name,
          style,
          content: json.data || {},
        },
        ...prev,
      ]);
      notify('Study material generated and saved.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const loadSaved = (item: (typeof learningItems)[number]) => {
    setTab(item.kind);
    setError(null);
    if (item.kind === 'quiz') {
      setQuizResult(((item.content.questions as QuizQuestion[]) || []));
      setAnswers({});
      setShowScore(false);
    } else if (item.kind === 'flashcards') {
      setCards(((item.content.cards as Flashcard[]) || []));
      setActiveDeckId(item.id);
      setActiveDeckTitle(item.title);
      setCardIdx(0);
      setFlipped(false);
    } else if (item.kind === 'presentation') {
      setSlides(((item.content.slides as PresentationSlide[]) || []));
      setDeckTitle(String(item.content.title || item.title));
      setSlideIdx(0);
    } else if (item.kind === 'study_plan') {
      setStudySchedule(((item.content.schedule as StudyPlanDay[]) || []));
      setPlanTitle(String(item.content.title || item.title));
      setAddedDays({});
    } else if (item.kind === 'mind_map') {
      setMindMapTitle(String(item.content.title || item.title));
      setMindMapNodes(((item.content.nodes as MindMapNode[]) || []));
      setCollapsedNodes({});
    } else {
      setMarkdownResult(String(item.content.markdown || ''));
    }
  };

  const handleDeleteSaved = async (id: string) => {
    if (!user) return;
    if (activeDeckId === id) setActiveDeckId(null);
    setLearningItems((prev) => prev.filter((i) => i.id !== id));
    await deleteLearningItem(user.uid, id).catch(() => {});
  };

  const downloadDeckMarkdown = () => {
    if (slides.length === 0) return;
    const md = [
      `# ${deckTitle || 'Presentation Deck'}`,
      ...slides.map(
        (s, idx) =>
          `\n---\n\n## Slide ${idx + 1}: ${s.title}\n\n${s.bullets.map((b) => `- ${b}`).join('\n')}\n\n> **Speaker Notes:** ${s.speakerNotes}`
      ),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(deckTitle || 'presentation').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Downloaded presentation Markdown.', 'success');
  };

  const addDayToTasks = async (day: StudyPlanDay, idx: number) => {
    if (!user || addedDays[idx]) return;
    try {
      const taskData = {
        title: `Study ${day.day}: ${day.topic}`.slice(0, 180),
        description: `${day.activities.map((a) => `• ${a}`).join('\n')}\n\nReview focus: ${day.reviewFocus}`.slice(0, 1200),
        status: 'todo' as const,
        priority: 'medium' as const,
        category: 'Study Plan',
        dueDate: todayIsoDate(),
        focusMinutes: day.durationMinutes || 60,
        source: 'study_plan',
      };
      const id = await createTask(user.uid, taskData);
      setTasks((prev) => [{ id, ...taskData }, ...prev]);
      setAddedDays((prev) => ({ ...prev, [idx]: true }));
      notify(`Added "${day.day}: ${day.topic}" to tasks.`, 'success');
    } catch {
      notify('Could not add study session to tasks.', 'error');
    }
  };

  const quizScore = quizResult.reduce(
    (sum, q, idx) => (answers[idx] === q.correctIndex ? sum + 1 : sum),
    0
  );

  const isMarkdownTab =
    tab === 'notes' ||
    tab === 'explain' ||
    tab === 'exam_prep' ||
    tab === 'adaptive' ||
    tab === 'coding_tutor' ||
    tab === 'knowledge_gaps';

  const markdownEmptyMeta =
    tab === 'exam_prep'
      ? {
          icon: BrainCircuit,
          title: 'Exam preparation sheets ready',
          desc: 'Get high-yield formulas, likely exam questions with model answers, trap mistakes, and a rapid review checklist.',
        }
      : tab === 'adaptive'
      ? {
          icon: Compass,
          title: 'Adaptive learning paths ready',
          desc: 'Receive a diagnostic check, tailored learning sequence, and mastery criteria matched to your current level.',
        }
      : tab === 'coding_tutor'
      ? {
          icon: Code2,
          title: 'AI Coding Tutor ready',
          desc: 'Explore concepts with commented code, complexity analysis, edge cases, and a hands-on exercise.',
        }
      : tab === 'knowledge_gaps'
      ? {
          icon: ShieldAlert,
          title: 'Knowledge Gap Detector ready',
          desc: 'Surface hidden prerequisites, common blind spots, diagnostic questions, and targeted remediation steps.',
        }
      : {
          icon: GraduationCap,
          title: tab === 'notes' ? 'Structured notes ready' : 'Concept breakdowns ready',
          desc: `Generated ${tab === 'notes' ? 'study notes' : 'explanations'} will appear here.`,
        };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Learning Assistant"
        subtitle="Turn documents or any topic into notes, quizzes, SM-2 flashcards, mind maps, exam prep, coding tutorials, and gap audits."
      />

      <div className="inline-flex items-center gap-1 p-1 rounded-2xl os-glass flex-wrap">
        {TAB_LABELS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setError(null);
            }}
            className={`px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium cursor-pointer transition-all ${
              tab === t.id ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <form onSubmit={handleGenerate} className="lg:col-span-5 os-card p-6 space-y-4">
          <h2 className="font-display text-base font-semibold">{MODE_LABELS[tab]}</h2>

          {error && (
            <p className="text-xs text-rose-500 dark:text-rose-200 bg-rose-500/12 border border-rose-400/35 rounded-xl px-3.5 py-2">
              {error}
            </p>
          )}

          <div>
            <label htmlFor="learn-doc" className="block text-xs font-medium text-secondary mb-1">
              Source Document (optional)
            </label>
            <select
              id="learn-doc"
              value={docId}
              onChange={(e) => setDocId(e.target.value)}
              className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            >
              <option value="">Any topic (no document)</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="learn-topic" className="block text-xs font-medium text-secondary mb-1">
              {tab === 'study_plan' ? 'Subject or Exam Topic' : 'Topic or Focus Area'}
            </label>
            <input
              id="learn-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={
                tab === 'mind_map'
                  ? 'e.g., Distributed Systems Consensus'
                  : tab === 'coding_tutor'
                  ? 'e.g., Dynamic Programming Memoization in TypeScript'
                  : tab === 'exam_prep'
                  ? 'e.g., Operating Systems Virtual Memory'
                  : tab === 'knowledge_gaps'
                  ? 'e.g., Transformer Attention Mechanism'
                  : tab === 'presentation'
                  ? 'e.g., Retrieval-Augmented Generation Architecture'
                  : tab === 'study_plan'
                  ? 'e.g., Machine Learning Midterm'
                  : 'e.g., Gradient Descent & Backpropagation'
              }
              className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
            />
          </div>

          {ADVANCED_MODES.has(tab) && (
            <div>
              <label htmlFor="learn-level" className="block text-xs font-medium text-secondary mb-1">
                Mastery Level
              </label>
              <select
                id="learn-level"
                value={level}
                onChange={(e) => setLevel(e.target.value as LearnLevel)}
                className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
          )}

          {tab === 'presentation' && (
            <div>
              <label htmlFor="learn-slides" className="block text-xs font-medium text-secondary mb-1">
                Slide Count ({slidesCount})
              </label>
              <input
                id="learn-slides"
                type="range"
                min={3}
                max={10}
                value={slidesCount}
                onChange={(e) => setSlidesCount(Number(e.target.value))}
                className="w-full accent-violet-500"
              />
              <div className="flex justify-between text-[11px] text-muted mt-0.5">
                <span>3 slides</span>
                <span>10 slides</span>
              </div>
            </div>
          )}

          {tab === 'study_plan' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="learn-days" className="block text-xs font-medium text-secondary mb-1">
                  Days (3–14)
                </label>
                <input
                  id="learn-days"
                  type="number"
                  min={3}
                  max={14}
                  value={planDays}
                  onChange={(e) => setPlanDays(Math.max(3, Math.min(14, Number(e.target.value) || 7)))}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="learn-mins" className="block text-xs font-medium text-secondary mb-1">
                  Minutes / Day
                </label>
                <input
                  id="learn-mins"
                  type="number"
                  min={15}
                  max={360}
                  step={15}
                  value={minutesPerDay}
                  onChange={(e) =>
                    setMinutesPerDay(Math.max(15, Math.min(360, Number(e.target.value) || 60)))
                  }
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="learn-exam" className="block text-xs font-medium text-secondary mb-1">
                  Target / Exam Date (optional)
                </label>
                <input
                  id="learn-exam"
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
            </div>
          )}

          {!ADVANCED_MODES.has(tab) && tab !== 'presentation' && tab !== 'study_plan' && (
            <div>
              <label htmlFor="learn-style" className="block text-xs font-medium text-secondary mb-1">
                Style / Depth
              </label>
              <select
                id="learn-style"
                value={style}
                onChange={(e) => setStyle(e.target.value as 'detailed' | 'concise' | 'exam-prep')}
                className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
              >
                <option value="detailed">Detailed</option>
                <option value="concise">Concise</option>
                <option value="exam-prep">Exam Prep</option>
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={generating}
            className="os-btn-primary w-full py-3 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>
              {generating
                ? 'Generating...'
                : tab === 'notes'
                ? 'Generate Notes'
                : tab === 'quiz'
                ? 'Generate Quiz'
                : tab === 'flashcards'
                ? 'Create SM-2 Deck'
                : tab === 'presentation'
                ? 'Generate Slide Deck'
                : tab === 'study_plan'
                ? 'Build Revision Schedule'
                : tab === 'mind_map'
                ? 'Generate Mind Map'
                : tab === 'exam_prep'
                ? 'Build Exam Sheet'
                : tab === 'adaptive'
                ? 'Generate Adaptive Path'
                : tab === 'coding_tutor'
                ? 'Launch Coding Lesson'
                : tab === 'knowledge_gaps'
                ? 'Detect Knowledge Gaps'
                : 'Explain Concept'}
            </span>
          </button>

          {learningItems.length > 0 && (
            <div className="pt-4 border-t os-divider space-y-2">
              <div className="text-xs font-semibold text-secondary">Saved Study Library</div>
              <div className="max-h-60 overflow-y-auto space-y-1">
                {learningItems.slice(0, 20).map((item) => (
                  <div key={item.id} className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => loadSaved(item)}
                      className="flex-1 text-left truncate py-1.5 px-2.5 rounded-xl hover:bg-white/10 cursor-pointer"
                    >
                      <span className="capitalize text-violet-600 dark:text-cyan-300 mr-1.5">
                        {item.kind.replace('_', ' ')}:
                      </span>
                      {item.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSaved(item.id)}
                      aria-label={`Delete '${item.title}'`}
                      className="p-1 text-muted hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        <section className="lg:col-span-7 os-card p-6 min-h-[420px]">
          {isMarkdownTab &&
            (markdownResult ? (
              <div className="os-prose">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdownResult}</ReactMarkdown>
              </div>
            ) : (
              <EmptyGlassState
                icon={markdownEmptyMeta.icon}
                title={markdownEmptyMeta.title}
                description={markdownEmptyMeta.desc}
              />
            ))}

          {tab === 'mind_map' &&
            (mindMapNodes.length > 0 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold">{mindMapTitle}</h3>
                    <p className="text-xs text-muted mt-0.5">
                      {mindMapNodes.length} structured nodes · Click arrows to collapse or expand branches.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCollapsedNodes({})}
                    className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs cursor-pointer"
                  >
                    Expand All
                  </button>
                </div>
                <div>{mindMapTree.roots.map((root) => renderMindMapNode(root, 0))}</div>
              </div>
            ) : (
              <EmptyGlassState
                icon={Network}
                title="AI Mind Map Generator"
                description="Generate an interactive hierarchical concept map with primary branches and detailed leaf nodes."
              />
            ))}

          {tab === 'quiz' &&
            (quizResult.length > 0 ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl os-subpanel">
                  <div className="flex items-center gap-2 text-xs">
                    <Timer className={`w-4 h-4 ${mockActive ? 'text-amber-400 animate-pulse' : 'text-cyan-400'}`} />
                    <span className="font-semibold">
                      {mockActive
                        ? `Mock Test Active · ${Math.floor(mockSecondsLeft / 60)}:${String(mockSecondsLeft % 60).padStart(2, '0')}`
                        : showScore
                        ? `Exam Complete · ${Math.round((quizScore / quizResult.length) * 100)}%`
                        : 'Practice or Timed Mock Test'}
                    </span>
                  </div>
                  {!showScore && (
                    <button
                      type="button"
                      onClick={() => {
                        if (mockActive) {
                          setMockActive(false);
                          setShowScore(true);
                        } else {
                          setAnswers({});
                          setMockSecondsLeft(quizResult.length * 60);
                          setMockActive(true);
                        }
                      }}
                      className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      {mockActive ? 'Submit Mock Exam' : `Start Timed Test (${quizResult.length} min)`}
                    </button>
                  )}
                </div>
                {quizResult.map((q, idx) => (
                  <div key={idx} className="space-y-2.5 pb-4 border-b os-divider last:border-b-0">
                    <p className="text-sm font-semibold">
                      {idx + 1}. {q.question}
                    </p>
                    <div className="grid gap-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = answers[idx] === optIdx;
                        const isCorrect = optIdx === q.correctIndex;
                        let styleCls = 'os-subpanel hover:border-white/25';
                        if (showScore) {
                          if (isCorrect)
                            styleCls =
                              'bg-emerald-500/15 border border-emerald-400/40 text-emerald-700 dark:text-emerald-200';
                          else if (selected)
                            styleCls =
                              'bg-rose-500/15 border border-rose-400/40 text-rose-700 dark:text-rose-200';
                        } else if (selected) {
                          styleCls = 'bg-violet-500/20 border border-violet-400/50';
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={showScore}
                            onClick={() => setAnswers((prev) => ({ ...prev, [idx]: optIdx }))}
                            className={`text-left px-3.5 py-2.5 rounded-xl text-sm cursor-pointer transition-colors ${styleCls}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {showScore && <p className="text-xs text-muted pt-1">{q.explanation}</p>}
                  </div>
                ))}

                <div className="flex items-center justify-between pt-2 gap-3 flex-wrap">
                  {showScore ? (
                    <div className="font-display text-lg font-semibold tabular-nums">
                      Score: {quizScore} / {quizResult.length}
                    </div>
                  ) : (
                    <span className="text-xs text-muted">
                      Answered {Object.keys(answers).length} of {quizResult.length}
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    {showScore && (
                      <button
                        type="button"
                        onClick={() => {
                          setAnswers({});
                          setShowScore(false);
                          setMockActive(false);
                        }}
                        className="os-btn-secondary px-4 py-2 rounded-xl text-sm cursor-pointer"
                      >
                        Retake Quiz
                      </button>
                    )}
                    {!showScore && (
                      <button
                        type="button"
                        onClick={() => setShowScore(true)}
                        className="os-btn-primary px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer"
                      >
                        Check Answers
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <EmptyGlassState
                icon={GraduationCap}
                title="Test your retention"
                description="Generate a 5-question multiple-choice quiz from any topic or uploaded document."
              />
            ))}

          {tab === 'flashcards' &&
            (cards.length > 0 ? (
              <div className="flex flex-col items-center gap-5 py-4">
                <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span className="font-mono tabular-nums">
                    Card {cardIdx + 1} of {cards.length} · {dueCardsCount} due today
                  </span>
                  <span className="font-mono tabular-nums">
                    Interval: {cards[cardIdx].intervalDays ?? 0}d · Reviews:{' '}
                    {cards[cardIdx].reviews ?? 0} · Next:{' '}
                    {cards[cardIdx].nextReviewDate || 'Today'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="w-full min-h-[240px] rounded-[22px] p-8 os-card-interactive flex flex-col items-center justify-center text-center gap-3 cursor-pointer"
                >
                  <span className="text-xs text-violet-600 dark:text-cyan-300 font-semibold">
                    {flipped ? 'Answer' : 'Prompt'}
                  </span>
                  <p className="font-display text-lg sm:text-xl font-medium leading-relaxed">
                    {flipped ? cards[cardIdx].back : cards[cardIdx].front}
                  </p>
                  <span className="text-xs text-muted inline-flex items-center gap-1 mt-2">
                    <RotateCw className="w-3 h-3" /> Click to flip
                  </span>
                </button>

                {flipped ? (
                  <div className="w-full space-y-2">
                    <div className="text-[11px] text-center text-muted">
                      Rate recall (SM-2 spaced repetition)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {SM2_BUTTONS.map((btn) => (
                        <button
                          key={btn.quality}
                          type="button"
                          onClick={() => handleRateCard(btn.quality)}
                          className={`py-2.5 px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${btn.cls}`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setCardIdx((i) => (i - 1 + cards.length) % cards.length);
                      setFlipped(false);
                    }}
                    className="os-btn-secondary px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" /> Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCardIdx((i) => (i + 1) % cards.length);
                      setFlipped(false);
                    }}
                    className="os-btn-secondary px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1 cursor-pointer"
                  >
                    Next <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <EmptyGlassState
                icon={GraduationCap}
                title="Advanced SM-2 Flashcards"
                description="Create a deck and rate recall with Again, Hard, Good, or Easy to schedule spaced reviews."
              />
            ))}

          {tab === 'presentation' &&
            (slides.length > 0 ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold">{deckTitle}</h3>
                    <span className="text-xs font-mono text-muted tabular-nums">
                      Slide {slideIdx + 1} of {slides.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={downloadDeckMarkdown}
                    className="os-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Markdown</span>
                  </button>
                </div>

                <div className="rounded-[22px] p-6 sm:p-8 os-subpanel min-h-[260px] flex flex-col justify-between gap-5 border border-violet-400/25">
                  <div className="space-y-4">
                    <span className="text-xs font-semibold text-violet-600 dark:text-cyan-300">
                      0{slideIdx + 1}
                    </span>
                    <h4 className="font-display text-xl sm:text-2xl font-bold leading-snug">
                      {slides[slideIdx].title}
                    </h4>
                    <ul className="space-y-2 text-sm text-secondary list-disc pl-5">
                      {slides[slideIdx].bullets.map((b, i) => (
                        <li key={i} className="leading-relaxed">
                          {b}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {slides[slideIdx].speakerNotes && (
                    <div className="pt-4 border-t os-divider text-xs text-muted">
                      <span className="font-semibold text-secondary mr-1.5">Speaker Notes:</span>
                      {slides[slideIdx].speakerNotes}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSlideIdx((i) => (i - 1 + slides.length) % slides.length)}
                    className="os-btn-secondary px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" /> Prev
                  </button>
                  <div className="flex items-center gap-1.5">
                    {slides.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setSlideIdx(i)}
                        aria-label={`Go to slide ${i + 1}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          i === slideIdx ? 'w-6 bg-cyan-400' : 'w-2 bg-white/25 hover:bg-white/40'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}
                    className="os-btn-secondary px-4 py-2 rounded-xl text-sm inline-flex items-center gap-1 cursor-pointer"
                  >
                    Next <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <EmptyGlassState
                icon={Presentation}
                title="AI slide decks ready"
                description="Generate a structured multi-slide presentation with talking points and speaker notes."
              />
            ))}

          {tab === 'study_plan' &&
            (studySchedule.length > 0 ? (
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold">{planTitle}</h3>
                  <p className="text-xs text-muted mt-0.5">
                    Spaced-repetition revision schedule. Push any session straight into your task list.
                  </p>
                </div>
                <div className="space-y-3">
                  {studySchedule.map((day, idx) => (
                    <article key={idx} className="p-4 rounded-2xl os-subpanel space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-mono text-violet-600 dark:text-cyan-300">
                            {day.day} · {day.durationMinutes} min
                          </div>
                          <h4 className="font-display text-sm sm:text-base font-semibold mt-0.5">
                            {day.topic}
                          </h4>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(addedDays[idx])}
                          onClick={() => addDayToTasks(day, idx)}
                          className="os-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          <span>{addedDays[idx] ? 'Added to Tasks' : 'Add to Tasks'}</span>
                        </button>
                      </div>
                      <ul className="space-y-1 text-xs text-secondary list-disc pl-5">
                        {day.activities.map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted pt-1 border-t os-divider">
                        <span className="font-semibold text-secondary">Revision Focus:</span>{' '}
                        {day.reviewFocus}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyGlassState
                icon={GraduationCap}
                title="AI Study Planner"
                description="Generate a realistic day-by-day spaced-repetition schedule tailored to your available time."
              />
            ))}
        </section>
      </div>
    </div>
  );
};
