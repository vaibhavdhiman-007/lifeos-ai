import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  BrainCircuit,
  Calendar,
  CalendarCheck,
  CheckSquare,
  ChevronRight,
  Clock,
  Command,
  FileText,
  FolderKanban,
  Globe,
  GraduationCap,
  History,
  Image as ImageIcon,
  Inbox,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Search,
  Settings,
  StickyNote,
  Sun,
  Swords,
  Target,
  Timer,
  Trophy,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { useApp } from './AppContext';
import { CommandBarModal } from './CommandBarModal';
import { AiAssistantAvatar } from './AiAssistantAvatar';
import {
  createNotification,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/firestore';
import defaultAvatar from '../assets/images/avatar_user_profile_1798474863780.jpg';
import { generatePredictiveAlerts } from '../utils/osEnhancements';
import { searchWorkspace } from '../utils/search';
import { todayIsoDate } from '../utils/validation';
import type { AppRoute } from '../types/lifeos';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Command',
    items: [
      { id: 'dashboard', label: 'Command Center', icon: LayoutDashboard },
      { id: 'mission', label: 'Mission Control', icon: Activity },
      { id: 'gamemode', label: 'Game Mode', icon: Trophy },
      { id: 'inbox', label: 'Smart Inbox', icon: Inbox },
      { id: 'search', label: 'Universal Search', icon: Search },
      { id: 'chat', label: 'AI Chat', icon: MessageSquare },
      { id: 'voice', label: 'Voice Assistant', icon: Mic },
      { id: 'timeline', label: 'Life Timeline', icon: History },
    ],
  },
  {
    label: 'Knowledge',
    items: [
      { id: 'documents', label: 'Documents', icon: FileText },
      { id: 'notes', label: 'Smart Notes', icon: StickyNote },
      { id: 'graph', label: 'Knowledge Graph', icon: Network },
      { id: 'research', label: 'Research', icon: Globe },
      { id: 'meetings', label: 'Meetings', icon: Clock },
      { id: 'memory', label: 'Memory', icon: BrainCircuit },
    ],
  },
  {
    label: 'Execution',
    items: [
      { id: 'tasks', label: 'Tasks & Matrix', icon: CheckSquare },
      { id: 'projects', label: 'Projects', icon: FolderKanban },
      { id: 'calendar', label: 'Calendar', icon: Calendar },
      { id: 'timetracker', label: 'Time Tracker', icon: Clock },
      { id: 'focus', label: 'Focus Mode', icon: Timer },
      { id: 'goals', label: 'Goals & Habits', icon: Target },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { id: 'agents', label: 'AI Agents', icon: Bot },
      { id: 'debate', label: 'AI Debate Room', icon: Swords },
      { id: 'workflows', label: 'Workflows', icon: Workflow },
      { id: 'multimodal', label: 'Multimodal AI', icon: ImageIcon },
      { id: 'decisions', label: 'Decision Journal', icon: Scale },
      { id: 'review', label: 'Weekly Review', icon: CalendarCheck },
      { id: 'learning', label: 'Learning Suite', icon: GraduationCap },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'finance', label: 'Finance', icon: Wallet },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const WorkspaceLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    route,
    setRoute,
    theme,
    toggleTheme,
    user,
    profile,
    tasks,
    documents,
    events,
    memories,
    notes,
    goals,
    habits,
    meetings,
    researchSources,
    workflows,
    learningItems,
    notifications,
    setNotifications,
    approvals,
    inboxItems,
    projects,
    decisions,
    timeLogs,
    templates,
    weeklyReviews,
    setCommandBarOpen,
    handleSignOut,
    notify,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'all' | 'alerts' | 'unread'>('all');
  const [reminderText, setReminderText] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const chordRef = useRef<{ key: string; ts: number } | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;
  const unprocessedInboxCount = inboxItems.filter((i) => i.status === 'unprocessed').length;
  const today = todayIsoDate();

  const smartAlerts = useMemo(
    () =>
      generatePredictiveAlerts({
        tasks,
        events,
        habits,
        goals,
        pendingApprovalsCount: pendingApprovals,
        todayIso: today,
      }),
    [tasks, events, habits, goals, pendingApprovals, today]
  );
  const totalBadgeCount = unreadCount + smartAlerts.filter((a) => a.severity === 'high').length;

  // Global keyboard shortcuts (Ctrl/Cmd+K, G+<key> navigation, ? cheat sheet)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandBarOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        setCommandBarOpen(false);
        setShortcutsOpen(false);
        setNotifOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      const lower = e.key.toLowerCase();
      const now = Date.now();
      if (chordRef.current && chordRef.current.key === 'g' && now - chordRef.current.ts < 1100) {
        chordRef.current = null;
        const map: Record<string, AppRoute> = {
          d: 'dashboard',
          i: 'inbox',
          t: 'tasks',
          c: 'calendar',
          p: 'projects',
          m: 'multimodal',
          r: 'review',
          l: 'learning',
        };
        if (map[lower]) {
          e.preventDefault();
          setRoute(map[lower]);
        }
        return;
      }
      if (lower === 'g') {
        chordRef.current = { key: 'g', ts: now };
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandBarOpen, setRoute]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return [];
    return searchWorkspace(q, {
      tasks,
      events,
      documents,
      memories,
      notes,
      goals,
      habits,
      meetings,
      researchSources,
      workflows,
      learningItems,
      projects,
      inboxItems,
      decisions,
      timeLogs,
      templates,
      weeklyReviews,
    }).slice(0, 8);
  }, [
    searchQuery,
    tasks,
    documents,
    events,
    memories,
    notes,
    goals,
    habits,
    meetings,
    researchSources,
    workflows,
    learningItems,
    projects,
    inboxItems,
    decisions,
    timeLogs,
    templates,
    weeklyReviews,
  ]);

  const handleMarkRead = async (id: string) => {
    if (!user) return;
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await markNotificationRead(user.uid, id);
    } catch {
      // ignore read failure
    }
  };

  const handleMarkAllRead = async () => {
    if (!user) return;
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await markAllNotificationsRead(user.uid, unreadIds);
    } catch {
      notify('Could not mark notifications as read.', 'error');
    }
  };

  const handleDeleteNotif = async (id: string) => {
    if (!user) return;
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    try {
      await deleteNotification(user.uid, id);
    } catch {
      notify('Could not delete notification.', 'error');
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reminderText.trim();
    if (!user || !clean) return;
    setReminderText('');
    try {
      const id = await createNotification(user.uid, {
        title: 'Reminder',
        message: clean.slice(0, 240),
        type: 'warning',
        link: 'dashboard',
      });
      setNotifications((prev) => [
        { id, title: 'Reminder', message: clean.slice(0, 240), type: 'warning', read: false, link: 'dashboard' },
        ...prev,
      ]);
      notify('Reminder saved.', 'success');
    } catch {
      notify('Could not save reminder.', 'error');
    }
  };

  const avatarSrc = profile?.photoURL || user?.photoURL || defaultAvatar;
  const displayName = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'User';
  const email = user?.email || '';

  return (
    <div className="min-h-screen os-canvas flex w-full relative">
      {/* Ambient Aurora Backdrop */}
      <div className="os-ambient-bg" aria-hidden="true">
        <div className="os-orb os-orb-violet" />
        <div className="os-orb os-orb-cyan" />
        <div className="os-orb os-orb-blue" />
      </div>

      {/* Desktop Floating Translucent Sidebar */}
      <aside
        className={`hidden md:flex flex-col os-sidebar rounded-[22px] shrink-0 sticky top-3 h-[calc(100vh-1.5rem)] my-3 ml-3 z-20 transition-[width] duration-200 ${
          collapsed ? 'w-[78px]' : 'w-[248px]'
        }`}
      >
        <div className="h-[70px] px-4 flex items-center justify-between border-b os-divider">
          <button
            type="button"
            onClick={() => setRoute('dashboard')}
            className="flex items-center cursor-pointer focus:outline-none min-w-0"
            aria-label="Go to Dashboard"
          >
            <BrandMark compact={collapsed} />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-xl text-muted hover:text-[var(--text-primary)] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 py-3 px-3 space-y-4 overflow-y-auto" aria-label="Workspace navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoute(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-[13px] font-medium transition-all cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'os-nav-active'
                        : 'border-transparent text-secondary hover:bg-white/8 hover:border-white/10 hover:text-[var(--text-primary)]'
                    }`}
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {!collapsed && item.id === 'agents' && pendingApprovals > 0 && (
                      <span className="ml-auto text-xs font-mono tabular-nums text-amber-300">
                        {pendingApprovals}
                      </span>
                    )}
                    {!collapsed && item.id === 'inbox' && unprocessedInboxCount > 0 && (
                      <span className="ml-auto text-xs font-mono tabular-nums text-cyan-300">
                        {unprocessedInboxCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Glass User Profile Section */}
        <div className="p-3 border-t os-divider space-y-2">
          <button
            type="button"
            onClick={() => setRoute('settings')}
            className="w-full p-2.5 rounded-2xl os-subpanel hover:border-white/20 transition-colors flex items-center gap-2.5 text-left cursor-pointer"
            title={collapsed ? displayName : 'Open profile and settings'}
          >
            <img
              src={avatarSrc}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-white/25 shrink-0"
            />
            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{displayName}</div>
                  {email && <div className="text-[11px] text-muted truncate">{email}</div>}
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-muted shrink-0" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center md:justify-start gap-3 px-3.5 py-2 rounded-xl text-xs font-medium text-secondary hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer whitespace-nowrap"
            title={collapsed ? 'Sign out' : undefined}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Glass Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-[#04060d]/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[82vw] m-2.5 rounded-[22px] os-sidebar h-[calc(100vh-1.25rem)] flex flex-col">
            <div className="h-16 px-4 flex items-center justify-between border-b os-divider">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-xl text-muted hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 py-3 px-3 space-y-4 overflow-y-auto">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1">
                  <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = route === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setRoute(item.id);
                          setMobileOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-sm font-medium border cursor-pointer ${
                          active
                            ? 'os-nav-active'
                            : 'border-transparent text-secondary hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="p-3 border-t os-divider space-y-2">
              <div className="p-2.5 rounded-2xl os-subpanel flex items-center gap-2.5">
                <img
                  src={avatarSrc}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover border border-white/25 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{displayName}</div>
                  {email && <div className="text-[11px] text-muted truncate">{email}</div>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  handleSignOut();
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Floating Frosted Top Header */}
        <header className="sticky top-3 z-30 mx-3 sm:mx-5 mt-3 h-16 px-3.5 sm:px-5 rounded-[20px] os-header-glass flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 rounded-xl text-secondary hover:bg-white/10 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setRoute('search');
                    setSearchFocused(false);
                  }
                }}
                placeholder="Universal search across everything..."
                aria-label="Search workspace"
                className="os-input w-full pl-10 pr-4 py-2 rounded-2xl text-sm"
              />
              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-2 os-card-elevated py-1.5 z-40">
                  {searchResults.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onMouseDown={() => {
                        setRoute(res.route);
                        setSearchQuery('');
                      }}
                      className="w-full px-4 py-2.5 text-left text-sm flex items-center justify-between gap-3 hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <span className="truncate">{res.title}</span>
                      <span className="text-xs text-muted shrink-0">{res.kind}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onMouseDown={() => setRoute('search')}
                    className="w-full px-4 py-2 text-left text-xs font-semibold text-violet-600 dark:text-cyan-300 border-t os-divider hover:bg-white/8 cursor-pointer"
                  >
                    Open full Universal Search →
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandBarOpen(true)}
              aria-label="Open AI Command Bar"
              className="hidden sm:inline-flex items-center gap-2 px-3 py-2 rounded-2xl os-subpanel hover:border-white/25 text-xs font-medium text-secondary hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <Command className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden lg:inline">AI Command</span>
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 border border-white/15">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden lg:flex w-10 h-10 rounded-full os-subpanel items-center justify-center text-secondary hover:text-[var(--text-primary)] hover:border-white/25 transition-colors cursor-pointer"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="w-10 h-10 rounded-full os-subpanel flex items-center justify-center text-secondary hover:text-[var(--text-primary)] hover:border-white/25 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="View Smart Notification Center"
                className="w-10 h-10 rounded-full os-subpanel flex items-center justify-center text-secondary hover:text-[var(--text-primary)] hover:border-white/25 transition-colors cursor-pointer relative"
              >
                <Bell className="w-4 h-4" />
                {totalBadgeCount > 0 && (
                  <span
                    className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 text-[10px] font-mono font-bold text-white flex items-center justify-center tabular-nums shadow-[0_0_12px_rgba(34,211,238,0.5)]"
                  >
                    {totalBadgeCount > 9 ? '9+' : totalBadgeCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2.5 w-80 sm:w-96 max-w-[92vw] os-card-elevated p-3.5 z-40 space-y-2.5">
                  <div className="flex items-center justify-between px-1 pb-2 border-b os-divider">
                    <span className="font-display text-sm font-semibold">Smart Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[11px] font-semibold text-cyan-500 dark:text-cyan-300 hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl os-subpanel text-[11px] font-semibold">
                    {(['all', 'alerts', 'unread'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNotifTab(t)}
                        className={`py-1 rounded-lg capitalize cursor-pointer ${
                          notifTab === t ? 'os-nav-active' : 'text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {t === 'alerts'
                          ? `Alerts (${smartAlerts.length})`
                          : t === 'unread'
                          ? `Unread (${unreadCount})`
                          : 'All'}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
                    {(notifTab === 'all' || notifTab === 'alerts') &&
                      smartAlerts.map((alert) => (
                        <button
                          key={alert.id}
                          type="button"
                          onClick={() => {
                            setRoute(alert.route);
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                            alert.severity === 'high'
                              ? 'bg-rose-500/12 border-rose-400/35'
                              : 'bg-amber-500/10 border-amber-400/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase">
                            <span
                              className={
                                alert.severity === 'high' ? 'text-rose-400' : 'text-amber-400'
                              }
                            >
                              {alert.severity} priority alert
                            </span>
                            <span className="text-cyan-400">{alert.actionLabel} →</span>
                          </div>
                          <div className="text-xs font-semibold mt-0.5">{alert.title}</div>
                          <div className="text-[11px] text-muted mt-0.5">{alert.detail}</div>
                        </button>
                      ))}

                    {notifTab !== 'alerts' &&
                      (notifications.filter((n) => (notifTab === 'unread' ? !n.read : true)).length ===
                      0 ? (
                        smartAlerts.length === 0 || notifTab === 'unread' ? (
                          <p className="py-6 text-center text-xs text-muted">
                            You are all caught up.
                          </p>
                        ) : null
                      ) : (
                        notifications
                          .filter((n) => (notifTab === 'unread' ? !n.read : true))
                          .slice(0, 12)
                          .map((n) => (
                            <div
                              key={n.id}
                              className={`flex items-start gap-2 px-2.5 py-2 hover:bg-white/10 rounded-xl transition-colors ${
                                n.read ? 'opacity-60' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  handleMarkRead(n.id);
                                  if (n.link) {
                                    setRoute(n.link as AppRoute);
                                    setNotifOpen(false);
                                  }
                                }}
                                className="flex-1 text-left min-w-0 cursor-pointer"
                              >
                                <div className="text-xs font-semibold">{n.title}</div>
                                <div className="text-[11px] text-muted mt-0.5 line-clamp-2">
                                  {n.message}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteNotif(n.id)}
                                aria-label="Dismiss notification"
                                className="p-1 text-muted hover:text-rose-400 cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))
                      ))}
                  </div>

                  <form onSubmit={handleAddReminder} className="pt-2 border-t os-divider flex gap-1.5">
                    <input
                      type="text"
                      value={reminderText}
                      onChange={(e) => setReminderText(e.target.value)}
                      placeholder="Add quick reminder..."
                      aria-label="Quick reminder"
                      className="os-input flex-1 px-2.5 py-1.5 rounded-lg text-xs"
                    />
                    <button
                      type="submit"
                      disabled={!reminderText.trim()}
                      className="os-btn-primary px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Save
                    </button>
                  </form>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setRoute('settings')}
              className="hidden sm:flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full os-subpanel hover:border-white/25 transition-colors cursor-pointer"
              aria-label="Open profile and settings"
            >
              <img
                src={avatarSrc}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-white/25"
              />
              <span className="hidden lg:inline text-xs font-semibold max-w-[120px] truncate">
                {displayName}
              </span>
            </button>
          </div>
        </header>

        <main
          key={route}
          className="flex-1 min-w-0 px-3 sm:px-5 lg:px-7 py-5 sm:py-6 pb-24 md:pb-8 max-w-[1460px] w-full mx-auto os-page-enter"
        >
          {children}
        </main>
      </div>

      {/* Desktop Floating Animated AI Assistant Avatar */}
      <div className="hidden md:block fixed bottom-6 right-6 z-40">
        <AiAssistantAvatar />
      </div>

      {/* Mobile Floating Glassmorphic Bottom Navigation */}
      <nav
        aria-label="Quick mobile navigation"
        className="md:hidden fixed bottom-3 left-3 right-3 z-40 os-header-glass rounded-[22px] px-2 py-1.5 flex items-center justify-around"
      >
        {(
          [
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'inbox', label: 'Inbox', icon: Inbox },
          ] as Array<{ id: AppRoute; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setRoute(item.id)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-medium cursor-pointer ${
                active ? 'text-cyan-300' : 'text-muted'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}

        <AiAssistantAvatar compact className="-mt-5 shadow-2xl" />

        <button
          type="button"
          onClick={() => setRoute('tasks')}
          className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-medium cursor-pointer ${
            route === 'tasks' ? 'text-cyan-300' : 'text-muted'
          }`}
        >
          <CheckSquare className="w-5 h-5" />
          <span>Tasks</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-medium text-muted cursor-pointer"
        >
          <Menu className="w-5 h-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Keyboard Shortcuts Cheat-Sheet Modal */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <div
            className="fixed inset-0 bg-[#040712]/70 backdrop-blur-sm"
            onClick={() => setShortcutsOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md os-card-elevated p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Keyboard Shortcuts</h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 rounded-lg text-muted hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-[var(--border-hairline)] text-sm">
              {[
                ['Ctrl / ⌘ + K', 'Open AI Command Bar'],
                ['G then D', 'Go to Command Center'],
                ['G then I', 'Go to Smart Inbox'],
                ['G then T', 'Go to Tasks & Matrix'],
                ['G then C', 'Go to Calendar'],
                ['G then P', 'Go to Projects'],
                ['G then M', 'Go to Multimodal AI'],
                ['G then R', 'Go to Weekly Review'],
                ['G then L', 'Go to Learning Suite'],
                ['?', 'Show this help sheet'],
                ['ESC', 'Close dialogs'],
              ].map(([key, label]) => (
                <div key={key} className="py-2 flex items-center justify-between gap-4">
                  <span className="text-secondary">{label}</span>
                  <kbd className="text-xs font-mono px-2 py-0.5 rounded bg-white/8 border border-white/15">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Signature AI Command Bar Modal */}
      <CommandBarModal />
    </div>
  );
};
