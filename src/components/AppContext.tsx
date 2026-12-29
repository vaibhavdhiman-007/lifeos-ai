import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth, testConnection } from '../lib/firebase';
import {
  ensureUserProfileAndDefaults,
  listAgentRuns,
  listAgents,
  listApprovals,
  listConversations,
  listDocuments,
  listEvents,
  listIntegrations,
  listLearningItems,
  listMemories,
  listNotifications,
  listTasks,
  updateUserProfile,
} from '../lib/firestore';
import {
  listBriefings,
  listDecisions,
  listFinanceBudgets,
  listFinanceTransactions,
  listFocusSessions,
  listGoals,
  listHabits,
  listInboxItems,
  listMarketplaceAgents,
  listMeetings,
  listNotes,
  listProjects,
  listResearchSources,
  listTemplates,
  listTimeLogs,
  listWeeklyReviews,
  listWorkflows,
} from '../lib/firestoreExtended';
import { listDebates, listGameChallenges } from '../lib/firestoreInnovation';
import type {
  AccentPreset,
  AgentConfig,
  AgentRun,
  AppRoute,
  ApprovalItem,
  CalendarEvent,
  Conversation,
  DailyBriefing,
  DebateRecord,
  DecisionEntry,
  DocumentRecord,
  FinanceBudget,
  FinanceTransaction,
  FocusSession,
  GameChallenge,
  GoalItem,
  HabitItem,
  InboxItem,
  IntegrationItem,
  LearningItem,
  MarketplaceAgent,
  MeetingItem,
  MemoryItem,
  NoteItem,
  NotificationItem,
  Profile,
  ProjectItem,
  ResearchSource,
  TaskItem,
  TemplateItem,
  TimeLogEntry,
  WeeklyReviewItem,
  WorkflowItem,
} from '../types/lifeos';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface AppContextValue {
  route: AppRoute;
  setRoute: (route: AppRoute) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  accentPreset: AccentPreset;
  setAccentPreset: (preset: AccentPreset) => void;
  commandBarOpen: boolean;
  setCommandBarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  authReady: boolean;
  user: User | null;
  profile: Profile | null;
  loadingData: boolean;
  dataError: string | null;
  tasks: TaskItem[];
  events: CalendarEvent[];
  memories: MemoryItem[];
  documents: DocumentRecord[];
  conversations: Conversation[];
  agents: AgentConfig[];
  agentRuns: AgentRun[];
  approvals: ApprovalItem[];
  notifications: NotificationItem[];
  integrations: IntegrationItem[];
  learningItems: LearningItem[];
  notes: NoteItem[];
  goals: GoalItem[];
  habits: HabitItem[];
  focusSessions: FocusSession[];
  meetings: MeetingItem[];
  researchSources: ResearchSource[];
  workflows: WorkflowItem[];
  financeTransactions: FinanceTransaction[];
  financeBudgets: FinanceBudget[];
  briefings: DailyBriefing[];
  inboxItems: InboxItem[];
  projects: ProjectItem[];
  decisions: DecisionEntry[];
  timeLogs: TimeLogEntry[];
  templates: TemplateItem[];
  weeklyReviews: WeeklyReviewItem[];
  marketplaceAgents: MarketplaceAgent[];
  debates: DebateRecord[];
  gameChallenges: GameChallenge[];
  refreshAll: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>;
  setEvents: React.Dispatch<React.SetStateAction<CalendarEvent[]>>;
  setMemories: React.Dispatch<React.SetStateAction<MemoryItem[]>>;
  setDocuments: React.Dispatch<React.SetStateAction<DocumentRecord[]>>;
  setConversations: React.Dispatch<React.SetStateAction<Conversation[]>>;
  setAgents: React.Dispatch<React.SetStateAction<AgentConfig[]>>;
  setAgentRuns: React.Dispatch<React.SetStateAction<AgentRun[]>>;
  setApprovals: React.Dispatch<React.SetStateAction<ApprovalItem[]>>;
  setNotifications: React.Dispatch<React.SetStateAction<NotificationItem[]>>;
  setIntegrations: React.Dispatch<React.SetStateAction<IntegrationItem[]>>;
  setLearningItems: React.Dispatch<React.SetStateAction<LearningItem[]>>;
  setNotes: React.Dispatch<React.SetStateAction<NoteItem[]>>;
  setGoals: React.Dispatch<React.SetStateAction<GoalItem[]>>;
  setHabits: React.Dispatch<React.SetStateAction<HabitItem[]>>;
  setFocusSessions: React.Dispatch<React.SetStateAction<FocusSession[]>>;
  setMeetings: React.Dispatch<React.SetStateAction<MeetingItem[]>>;
  setResearchSources: React.Dispatch<React.SetStateAction<ResearchSource[]>>;
  setWorkflows: React.Dispatch<React.SetStateAction<WorkflowItem[]>>;
  setFinanceTransactions: React.Dispatch<React.SetStateAction<FinanceTransaction[]>>;
  setFinanceBudgets: React.Dispatch<React.SetStateAction<FinanceBudget[]>>;
  setBriefings: React.Dispatch<React.SetStateAction<DailyBriefing[]>>;
  setInboxItems: React.Dispatch<React.SetStateAction<InboxItem[]>>;
  setProjects: React.Dispatch<React.SetStateAction<ProjectItem[]>>;
  setDecisions: React.Dispatch<React.SetStateAction<DecisionEntry[]>>;
  setTimeLogs: React.Dispatch<React.SetStateAction<TimeLogEntry[]>>;
  setTemplates: React.Dispatch<React.SetStateAction<TemplateItem[]>>;
  setWeeklyReviews: React.Dispatch<React.SetStateAction<WeeklyReviewItem[]>>;
  setMarketplaceAgents: React.Dispatch<React.SetStateAction<MarketplaceAgent[]>>;
  setDebates: React.Dispatch<React.SetStateAction<DebateRecord[]>>;
  setGameChallenges: React.Dispatch<React.SetStateAction<GameChallenge[]>>;
  setProfile: React.Dispatch<React.SetStateAction<Profile | null>>;
  notify: (text: string, tone?: 'info' | 'success' | 'error') => void;
  handleSignOut: () => Promise<void>;
  selectedChatDocId: string | null;
  setSelectedChatDocId: (id: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [route, setRoute] = useState<AppRoute>('landing');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('lifeos_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [accentPreset, setAccentPresetState] = useState<AccentPreset>(() => {
    try {
      const saved = localStorage.getItem('lifeos_accent');
      if (saved === 'ocean' || saved === 'nebula' || saved === 'emerald') return saved;
      return 'aurora';
    } catch {
      return 'aurora';
    }
  });
  const [commandBarOpen, setCommandBarOpen] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRun[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [learningItems, setLearningItems] = useState<LearningItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [researchSources, setResearchSources] = useState<ResearchSource[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [financeTransactions, setFinanceTransactions] = useState<FinanceTransaction[]>([]);
  const [financeBudgets, setFinanceBudgets] = useState<FinanceBudget[]>([]);
  const [briefings, setBriefings] = useState<DailyBriefing[]>([]);
  const [inboxItems, setInboxItems] = useState<InboxItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [decisions, setDecisions] = useState<DecisionEntry[]>([]);
  const [timeLogs, setTimeLogs] = useState<TimeLogEntry[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [weeklyReviews, setWeeklyReviews] = useState<WeeklyReviewItem[]>([]);
  const [marketplaceAgents, setMarketplaceAgents] = useState<MarketplaceAgent[]>([]);
  const [debates, setDebates] = useState<DebateRecord[]>([]);
  const [gameChallenges, setGameChallenges] = useState<GameChallenge[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [selectedChatDocId, setSelectedChatDocId] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('lifeos_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    if (accentPreset === 'aurora') {
      delete root.dataset.accent;
    } else {
      root.dataset.accent = accentPreset;
    }
    try {
      localStorage.setItem('lifeos_accent', accentPreset);
    } catch {
      // ignore storage errors
    }
  }, [accentPreset]);

  const notify = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (user) {
        updateUserProfile(user.uid, { theme: next }).catch(() => {
          // silently keep local theme if profile save fails
        });
      }
      return next;
    });
  }, [user]);

  const setAccentPreset = useCallback(
    (preset: AccentPreset) => {
      setAccentPresetState(preset);
      if (user) {
        setProfile((prev) => (prev ? { ...prev, accentPreset: preset } : prev));
        updateUserProfile(user.uid, { accentPreset: preset }).catch(() => {
          // silently keep local accent if profile save fails
        });
      }
    },
    [user]
  );

  const loadWorkspace = useCallback(async (activeUser: User) => {
    setLoadingData(true);
    setDataError(null);
    try {
      const prof = await ensureUserProfileAndDefaults(activeUser);
      setProfile(prof);
      if (prof.theme === 'light' || prof.theme === 'dark') {
        setTheme(prof.theme);
      }
      if (
        prof.accentPreset === 'aurora' ||
        prof.accentPreset === 'ocean' ||
        prof.accentPreset === 'nebula' ||
        prof.accentPreset === 'emerald'
      ) {
        setAccentPresetState(prof.accentPreset);
      }

      const [
        tList,
        eList,
        mList,
        dList,
        cList,
        aList,
        rList,
        apList,
        nList,
        iList,
        lList,
        noteList,
        goalList,
        habitList,
        focusList,
        meetList,
        resList,
        wfList,
        txList,
        budList,
        briefList,
        inboxList,
        projList,
        decList,
        timeList,
        tplList,
        revList,
        mpList,
        debList,
        chList,
      ] = await Promise.all([
        listTasks(activeUser.uid),
        listEvents(activeUser.uid),
        listMemories(activeUser.uid),
        listDocuments(activeUser.uid),
        listConversations(activeUser.uid),
        listAgents(activeUser.uid),
        listAgentRuns(activeUser.uid),
        listApprovals(activeUser.uid),
        listNotifications(activeUser.uid),
        listIntegrations(activeUser.uid),
        listLearningItems(activeUser.uid),
        listNotes(activeUser.uid).catch(() => []),
        listGoals(activeUser.uid).catch(() => []),
        listHabits(activeUser.uid).catch(() => []),
        listFocusSessions(activeUser.uid).catch(() => []),
        listMeetings(activeUser.uid).catch(() => []),
        listResearchSources(activeUser.uid).catch(() => []),
        listWorkflows(activeUser.uid).catch(() => []),
        listFinanceTransactions(activeUser.uid).catch(() => []),
        listFinanceBudgets(activeUser.uid).catch(() => []),
        listBriefings(activeUser.uid).catch(() => []),
        listInboxItems(activeUser.uid).catch(() => []),
        listProjects(activeUser.uid).catch(() => []),
        listDecisions(activeUser.uid).catch(() => []),
        listTimeLogs(activeUser.uid).catch(() => []),
        listTemplates(activeUser.uid).catch(() => []),
        listWeeklyReviews(activeUser.uid).catch(() => []),
        listMarketplaceAgents(activeUser.uid).catch(() => []),
        listDebates(activeUser.uid).catch(() => []),
        listGameChallenges(activeUser.uid).catch(() => []),
      ]);

      setTasks(tList);
      setEvents(eList);
      setMemories(mList);
      setDocuments(dList);
      setConversations(cList);
      setAgents(aList);
      setAgentRuns(rList);
      setApprovals(apList);
      setNotifications(nList);
      setIntegrations(iList);
      setLearningItems(lList);
      setNotes(noteList);
      setGoals(goalList);
      setHabits(habitList);
      setFocusSessions(focusList);
      setMeetings(meetList);
      setResearchSources(resList);
      setWorkflows(wfList);
      setFinanceTransactions(txList);
      setFinanceBudgets(budList);
      setBriefings(briefList);
      setInboxItems(inboxList);
      setProjects(projList);
      setDecisions(decList);
      setTimeLogs(timeList);
      setTemplates(tplList);
      setWeeklyReviews(revList);
      setMarketplaceAgents(mpList);
      setDebates(debList);
      setGameChallenges(chList);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user) return;
    await loadWorkspace(user);
  }, [user, loadWorkspace]);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    const prof = await ensureUserProfileAndDefaults(user);
    setProfile(prof);
  }, [user]);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (fbUser) {
        setRoute((curr) => (curr === 'landing' || curr === 'auth' ? 'dashboard' : curr));
        await loadWorkspace(fbUser);
      } else {
        setProfile(null);
        setTasks([]);
        setEvents([]);
        setMemories([]);
        setDocuments([]);
        setConversations([]);
        setAgents([]);
        setAgentRuns([]);
        setApprovals([]);
        setNotifications([]);
        setIntegrations([]);
        setLearningItems([]);
        setNotes([]);
        setGoals([]);
        setHabits([]);
        setFocusSessions([]);
        setMeetings([]);
        setResearchSources([]);
        setWorkflows([]);
        setFinanceTransactions([]);
        setFinanceBudgets([]);
        setBriefings([]);
        setInboxItems([]);
        setProjects([]);
        setDecisions([]);
        setTimeLogs([]);
        setTemplates([]);
        setWeeklyReviews([]);
        setMarketplaceAgents([]);
        setDebates([]);
        setGameChallenges([]);
      }
    });
    return unsub;
  }, [loadWorkspace]);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
    setRoute('landing');
    notify('Signed out successfully.', 'info');
  }, [notify]);

  return (
    <AppContext.Provider
      value={{
        route,
        setRoute,
        theme,
        toggleTheme,
        accentPreset,
        setAccentPreset,
        commandBarOpen,
        setCommandBarOpen,
        authReady,
        user,
        profile,
        loadingData,
        dataError,
        tasks,
        events,
        memories,
        documents,
        conversations,
        agents,
        agentRuns,
        approvals,
        notifications,
        integrations,
        learningItems,
        notes,
        goals,
        habits,
        focusSessions,
        meetings,
        researchSources,
        workflows,
        financeTransactions,
        financeBudgets,
        briefings,
        inboxItems,
        projects,
        decisions,
        timeLogs,
        templates,
        weeklyReviews,
        marketplaceAgents,
        debates,
        gameChallenges,
        refreshAll,
        refreshProfile,
        setTasks,
        setEvents,
        setMemories,
        setDocuments,
        setConversations,
        setAgents,
        setAgentRuns,
        setApprovals,
        setNotifications,
        setIntegrations,
        setLearningItems,
        setNotes,
        setGoals,
        setHabits,
        setFocusSessions,
        setMeetings,
        setResearchSources,
        setWorkflows,
        setFinanceTransactions,
        setFinanceBudgets,
        setBriefings,
        setInboxItems,
        setProjects,
        setDecisions,
        setTimeLogs,
        setTemplates,
        setWeeklyReviews,
        setMarketplaceAgents,
        setDebates,
        setGameChallenges,
        setProfile,
        notify,
        handleSignOut,
        selectedChatDocId,
        setSelectedChatDocId,
      }}
    >
      {children}
      {/* Toast Notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto os-page-enter px-4 py-3 rounded-2xl text-sm font-medium border shadow-2xl backdrop-blur-xl transition-all flex items-center gap-2.5 ${
              t.tone === 'error'
                ? 'bg-rose-950/80 border-rose-400/35 text-rose-100 shadow-[0_12px_32px_rgba(244,63,94,0.22)]'
                : t.tone === 'success'
                ? 'bg-emerald-950/80 border-emerald-400/35 text-emerald-100 shadow-[0_12px_32px_rgba(16,185,129,0.22)]'
                : 'bg-[#0b1021]/85 border-violet-400/35 text-slate-100 shadow-[0_12px_32px_rgba(139,92,246,0.22)]'
            }`}
          >
            <span className="flex-1">{t.text}</span>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
