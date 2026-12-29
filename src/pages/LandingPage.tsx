import React from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Calendar,
  FileText,
  GraduationCap,
  Lock,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { GlassIconBadge } from '../components/GlassUI';
import { useApp } from '../components/AppContext';
import heroLaptop from '../assets/images/hero_dashboard_laptop_1798474864041.jpg';

const FEATURES = [
  {
    icon: MessageSquare,
    tone: 'violet' as const,
    title: 'AI Assistant',
    description: 'Streaming multi-turn Gemini chat with persistent memory and one-click task proposals.',
  },
  {
    icon: FileText,
    tone: 'cyan' as const,
    title: 'Document Intelligence',
    description: 'Upload PDF, DOCX, and TXT files for semantic RAG retrieval with page-level citations.',
  },
  {
    icon: Calendar,
    tone: 'blue' as const,
    title: 'Task & Calendar',
    description: 'Three-column Kanban workflow paired with Day, Week, and Month smart scheduling.',
  },
  {
    icon: Bot,
    tone: 'violet' as const,
    title: 'AI Agents',
    description: 'Four coordinated agents for planning, research, documents, and productivity audits.',
  },
  {
    icon: GraduationCap,
    tone: 'cyan' as const,
    title: 'Learning Assistant',
    description: 'Turn notes or topics into structured summaries, interactive quizzes, and flashcards.',
  },
  {
    icon: BarChart3,
    tone: 'blue' as const,
    title: 'Productivity Analytics',
    description: 'Live completion rates, focus-hour tracking, and weekly throughput breakdowns.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Capture context once',
    detail: 'Store preferences in AI Memory, upload study notes or reports, and track tasks and calendar events in one private workspace.',
  },
  {
    step: '02',
    title: 'Ask grounded questions',
    detail: 'Gemini retrieves matching chunks from your indexed documents and cites exact pages alongside your active goals.',
  },
  {
    step: '03',
    title: 'Delegate with approval',
    detail: 'Dispatch the Planner, Research, Document, or Productivity agent—every external change waits for your explicit approval.',
  },
];

export const LandingPage: React.FC = () => {
  const { setRoute, user, theme, toggleTheme } = useApp();

  const openWorkspace = () => {
    setRoute(user ? 'dashboard' : 'auth');
  };

  return (
    <div className="min-h-screen os-canvas flex flex-col relative">
      {/* Ambient Aurora Backdrop */}
      <div className="os-ambient-bg" aria-hidden="true">
        <div className="os-orb os-orb-violet" />
        <div className="os-orb os-orb-cyan" />
        <div className="os-orb os-orb-blue" />
      </div>

      {/* Floating Glass Top Bar */}
      <header className="relative z-20 w-full max-w-[1320px] mx-auto px-4 sm:px-6 pt-4">
        <div className="h-16 px-5 rounded-[20px] os-header-glass flex items-center justify-between gap-8">
          <a
            href="#top"
            className="whitespace-nowrap shrink-0 focus:outline-none"
            aria-label="LifeOS AI Home"
          >
            <BrandMark />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-700 dark:text-slate-200">
            <a href="#features" className="hover:text-violet-600 dark:hover:text-cyan-300 whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#workflow" className="hover:text-violet-600 dark:hover:text-cyan-300 whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#security" className="hover:text-violet-600 dark:hover:text-cyan-300 whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="w-9 h-9 rounded-full os-subpanel flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-violet-600 dark:hover:text-cyan-300 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={openWorkspace}
              className="os-btn-primary px-5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user ? 'Open Workspace' : 'Get Started'}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Split */}
      <section
        id="top"
        className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-6 pt-12 pb-16 grid lg:grid-cols-12 gap-10 items-center"
      >
        <div className="lg:col-span-6 space-y-6">
          <p className="text-xs font-semibold tracking-wide text-violet-600 dark:text-cyan-300">
            AI-Powered Personal Operating System
          </p>

          <h1
            className="font-display font-bold tracking-tight leading-[1.06]"
            style={{ fontSize: 'clamp(2.6rem, 4.8vw, 4.2rem)', textWrap: 'balance' }}
          >
            LifeOS <span className="os-gradient-text">AI</span>
          </h1>

          <p className="text-xl sm:text-2xl font-medium text-secondary leading-snug max-w-xl">
            Your Personal AI Operating System
          </p>

          <p className="text-sm sm:text-base text-muted tracking-wide">
            Chat · Plan · Learn · Organize · Automate
          </p>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-2">
            <button
              type="button"
              onClick={openWorkspace}
              className="os-btn-primary px-6 py-3.5 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <span>{user ? 'Go to Dashboard' : 'Get Started Free'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <a
              href="#features"
              className="os-btn-secondary px-6 py-3.5 rounded-2xl text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              Explore Modules
            </a>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="p-2 os-card-elevated bg-gradient-to-br from-violet-500/15 via-blue-500/10 to-cyan-400/15">
            <div className="rounded-[16px] overflow-hidden border border-white/10 bg-[#080b16]">
              <img
                src={heroLaptop}
                alt="LifeOS AI workspace running on a dark modern laptop"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover aspect-video"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Six-Card Capability Strip */}
      <section id="features" className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-6 pb-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {FEATURES.map((feat) => (
            <div
              key={feat.title}
              className="os-card-interactive p-5 flex flex-col gap-3.5"
            >
              <GlassIconBadge icon={feat.icon} tone={feat.tone} size="sm" />
              <h2 className="font-display text-sm font-semibold">{feat.title}</h2>
              <p className="text-xs text-muted leading-relaxed">{feat.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section id="workflow" className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-16 border-t os-divider">
        <div className="max-w-2xl mb-10">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Built for calm, structured momentum
          </h2>
          <p className="text-sm sm:text-base text-muted mt-2">
            Every conversation, document chunk, task, and agent run stays connected inside one coherent workspace.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {WORKFLOW_STEPS.map((item) => (
            <div key={item.step} className="os-card p-6 space-y-3">
              <div className="font-mono text-xs os-gradient-text font-semibold tabular-nums">{item.step}</div>
              <h3 className="font-display text-lg font-semibold">{item.title}</h3>
              <p className="text-sm text-secondary leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Security & Ownership */}
      <section id="security" className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-16 border-t os-divider">
        <div className="grid md:grid-cols-2 gap-8 items-start">
          <div className="space-y-3">
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Private by architecture
            </h2>
            <p className="text-sm sm:text-base text-secondary leading-relaxed max-w-xl">
              All AI requests and document parsing run server-side with authenticated session verification. Your data stays isolated to your account with one-click JSON export and complete account deletion in Settings.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="os-card p-5 space-y-3">
              <GlassIconBadge icon={ShieldCheck} tone="violet" size="sm" />
              <h3 className="text-sm font-semibold">Human approval gates</h3>
              <p className="text-xs text-muted leading-relaxed">
                Agents propose tasks, events, and memories into your approval queue before anything changes.
              </p>
            </div>
            <div className="os-card p-5 space-y-3">
              <GlassIconBadge icon={Lock} tone="cyan" size="sm" />
              <h3 className="text-sm font-semibold">Isolated user storage</h3>
              <p className="text-xs text-muted leading-relaxed">
                Per-user database paths, strict schema validation, upload limits, and API rate limiting.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="relative z-10 mt-auto border-t os-divider">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted">
          <BrandMark />
          <div className="flex items-center gap-6">
            <a href="#features" className="hover:text-[var(--text-primary)]">Features</a>
            <a href="#workflow" className="hover:text-[var(--text-primary)]">How It Works</a>
            <button type="button" onClick={openWorkspace} className="hover:text-[var(--text-primary)] cursor-pointer">
              Sign In
            </button>
          </div>
          <span>© 2026 LifeOS AI</span>
        </div>
      </footer>
    </div>
  );
};
