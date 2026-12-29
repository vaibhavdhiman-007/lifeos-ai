import React, { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import { AppProvider, useApp } from './components/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import { RouteSkeleton } from './components/GlassUI';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const UniversalSearchPage = lazy(() => import('./pages/UniversalSearchPage').then((m) => ({ default: m.UniversalSearchPage })));
const ChatPage = lazy(() => import('./pages/ChatPage').then((m) => ({ default: m.ChatPage })));
const VoicePage = lazy(() => import('./pages/VoicePage').then((m) => ({ default: m.VoicePage })));
const TimelinePage = lazy(() => import('./pages/TimelinePage').then((m) => ({ default: m.TimelinePage })));
const MemoryPage = lazy(() => import('./pages/MemoryPage').then((m) => ({ default: m.MemoryPage })));
const DocumentsPage = lazy(() => import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })));
const NotesPage = lazy(() => import('./pages/NotesPage').then((m) => ({ default: m.NotesPage })));
const KnowledgeGraphPage = lazy(() => import('./pages/KnowledgeGraphPage').then((m) => ({ default: m.KnowledgeGraphPage })));
const ResearchPage = lazy(() => import('./pages/ResearchPage').then((m) => ({ default: m.ResearchPage })));
const MeetingsPage = lazy(() => import('./pages/MeetingsPage').then((m) => ({ default: m.MeetingsPage })));
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const FocusPage = lazy(() => import('./pages/FocusPage').then((m) => ({ default: m.FocusPage })));
const GoalsPage = lazy(() => import('./pages/GoalsPage').then((m) => ({ default: m.GoalsPage })));
const AgentsPage = lazy(() => import('./pages/AgentsPage').then((m) => ({ default: m.AgentsPage })));
const WorkflowsPage = lazy(() => import('./pages/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage })));
const LearningPage = lazy(() => import('./pages/LearningPage').then((m) => ({ default: m.LearningPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const FinancePage = lazy(() => import('./pages/FinancePage').then((m) => ({ default: m.FinancePage })));
const InboxPage = lazy(() => import('./pages/InboxPage').then((m) => ({ default: m.InboxPage })));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const DecisionsPage = lazy(() => import('./pages/DecisionsPage').then((m) => ({ default: m.DecisionsPage })));
const MultimodalPage = lazy(() => import('./pages/MultimodalPage').then((m) => ({ default: m.MultimodalPage })));
const ReviewPage = lazy(() => import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })));
const TimeTrackerPage = lazy(() => import('./pages/TimeTrackerPage').then((m) => ({ default: m.TimeTrackerPage })));
const MissionControlPage = lazy(() => import('./pages/MissionControlPage').then((m) => ({ default: m.MissionControlPage })));
const GameModePage = lazy(() => import('./pages/GameModePage').then((m) => ({ default: m.GameModePage })));
const DebateRoomPage = lazy(() => import('./pages/DebateRoomPage').then((m) => ({ default: m.DebateRoomPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const AppRouter: React.FC = () => {
  const { route, authReady, user, dataError, refreshAll } = useApp();

  if (!authReady) {
    return (
      <div className="min-h-screen os-canvas flex items-center justify-center relative">
        <div className="os-ambient-bg" aria-hidden="true">
          <div className="os-orb os-orb-violet" />
          <div className="os-orb os-orb-cyan" />
        </div>
        <div className="relative z-10 os-card px-6 py-4 flex items-center gap-3 text-sm text-secondary">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Starting LifeOS AI...</span>
        </div>
      </div>
    );
  }

  if (route === 'landing') return <LandingPage />;
  if (route === 'auth' || !user) return <AuthPage />;

  const renderPage = () => {
    switch (route) {
      case 'dashboard': return <DashboardPage />;
      case 'search': return <UniversalSearchPage />;
      case 'chat': return <ChatPage />;
      case 'voice': return <VoicePage />;
      case 'timeline': return <TimelinePage />;
      case 'memory': return <MemoryPage />;
      case 'documents': return <DocumentsPage />;
      case 'notes': return <NotesPage />;
      case 'graph': return <KnowledgeGraphPage />;
      case 'research': return <ResearchPage />;
      case 'meetings': return <MeetingsPage />;
      case 'tasks': return <TasksPage />;
      case 'calendar': return <CalendarPage />;
      case 'focus': return <FocusPage />;
      case 'goals': return <GoalsPage />;
      case 'agents': return <AgentsPage />;
      case 'workflows': return <WorkflowsPage />;
      case 'learning': return <LearningPage />;
      case 'analytics': return <AnalyticsPage />;
      case 'finance': return <FinancePage />;
      case 'inbox': return <InboxPage />;
      case 'projects': return <ProjectsPage />;
      case 'decisions': return <DecisionsPage />;
      case 'multimodal': return <MultimodalPage />;
      case 'review': return <ReviewPage />;
      case 'timetracker': return <TimeTrackerPage />;
      case 'mission': return <MissionControlPage />;
      case 'gamemode': return <GameModePage />;
      case 'debate': return <DebateRoomPage />;
      case 'settings': return <SettingsPage />;
      default: return <DashboardPage />;
    }
  };

  return (
    <WorkspaceLayout>
      {dataError && (
        <div
          role="alert"
          className="mb-5 os-card p-4 border-rose-500/40 flex items-center justify-between gap-4 text-sm text-rose-500 dark:text-rose-200"
        >
          <span className="truncate">{dataError}</span>
          <button
            type="button"
            onClick={refreshAll}
            className="os-btn-secondary px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
      <ErrorBoundary inline>
        <Suspense fallback={<RouteSkeleton />}>{renderPage()}</Suspense>
      </ErrorBoundary>
    </WorkspaceLayout>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
