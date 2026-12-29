import React, { useEffect, useState } from 'react';
import { deleteUser, signOut } from 'firebase/auth';
import {
  BrainCircuit,
  Download,
  Plug,
  Shield,
  Sparkles,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useApp } from '../components/AppContext';
import { GlassIconBadge, PageHeader } from '../components/GlassUI';
import {
  exportAllUserData,
  toggleIntegration,
  updateUserProfile,
  wipeAllUserData,
} from '../lib/firestore';

type SettingsTab = 'profile' | 'ai' | 'integrations' | 'privacy';

export const SettingsPage: React.FC = () => {
  const {
    user,
    profile,
    setProfile,
    theme,
    toggleTheme,
    accentPreset,
    setAccentPreset,
    integrations,
    setIntegrations,
    setRoute,
    notify,
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>('profile');
  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [aiModel, setAiModel] = useState<'gemini-helium' | 'gemini-3.5-flash-lite'>(
    profile?.aiModel || 'gemini-helium'
  );
  const [responseStyle, setResponseStyle] = useState<'concise' | 'balanced' | 'detailed'>(
    profile?.responseStyle || 'balanced'
  );
  const [memoryEnabled, setMemoryEnabled] = useState(profile?.memoryEnabled ?? true);
  const [dailyFocusGoal, setDailyFocusGoal] = useState(profile?.dailyFocusGoal ?? 240);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName || user?.displayName || '');
    setBio(profile.bio || '');
    setAiModel(profile.aiModel || 'gemini-helium');
    setResponseStyle(profile.responseStyle || 'balanced');
    setMemoryEnabled(profile.memoryEnabled ?? true);
    setDailyFocusGoal(profile.dailyFocusGoal ?? 240);
  }, [profile, user?.displayName]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      const patch = {
        displayName: displayName.trim().slice(0, 120) || 'LifeOS User',
        bio: bio.trim().slice(0, 500),
        aiModel,
        responseStyle,
        memoryEnabled,
        dailyFocusGoal: Math.max(15, Math.min(720, Number(dailyFocusGoal) || 240)),
      };
      await updateUserProfile(user.uid, patch);
      setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
      notify('Settings saved.', 'success');
    } catch {
      notify('Could not save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleIntegration = async (id: string, current: 'connected' | 'disconnected') => {
    if (!user) return;
    const next = current === 'connected' ? 'disconnected' : 'connected';
    setIntegrations((prev) => prev.map((i) => (i.id === id ? { ...i, status: next } : i)));
    try {
      await toggleIntegration(user.uid, id, next);
      notify(`Integration ${next}.`, 'success');
    } catch {
      setIntegrations((prev) => prev.map((i) => (i.id === id ? { ...i, status: current } : i)));
      notify('Could not update integration.', 'error');
    }
  };

  const handleExport = async () => {
    if (!user) return;
    try {
      const data = await exportAllUserData(user.uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lifeos-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Account data exported as JSON.', 'success');
    } catch {
      notify('Export failed.', 'error');
    }
  };

  const handleDeleteAccount = async () => {
    if (!user || confirmDelete !== 'DELETE') return;
    setDeleting(true);
    try {
      await wipeAllUserData(user.uid);
      try {
        await deleteUser(user);
      } catch {
        await signOut(auth);
      }
      setRoute('landing');
      notify('All workspace data has been deleted.', 'info');
    } catch {
      notify('Account deletion failed. Please try signing in again first.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: 'violet' | 'cyan' | 'blue' | 'emerald';
  }> = [
    { id: 'profile', label: 'Profile', desc: 'Personal details and appearance', icon: UserIcon, tone: 'violet' },
    { id: 'ai', label: 'AI Preferences', desc: 'Model, style, and memory toggle', icon: Sparkles, tone: 'cyan' },
    { id: 'integrations', label: 'Integrations', desc: 'Search and vector services', icon: Plug, tone: 'blue' },
    { id: 'privacy', label: 'Privacy & Security', desc: 'Data export and deletion', icon: Shield, tone: 'emerald' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, AI behavior, integrations, and privacy controls."
      />

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 os-card p-3 space-y-1.5">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full text-left p-3 rounded-2xl flex items-center gap-3 transition-all cursor-pointer border ${
                  active
                    ? 'os-nav-active'
                    : 'border-transparent hover:bg-white/8 text-secondary'
                }`}
              >
                <GlassIconBadge icon={item.icon} tone={item.tone} size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{item.label}</div>
                  <div className={`text-xs mt-0.5 truncate ${active ? 'text-white/80' : 'text-muted'}`}>
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setRoute('memory')}
            className="w-full text-left p-3 rounded-2xl flex items-center gap-3 hover:bg-white/8 text-secondary cursor-pointer border border-transparent"
          >
            <GlassIconBadge icon={BrainCircuit} tone="violet" size="sm" />
            <div className="min-w-0">
              <div className="text-sm font-semibold">Memory Manager</div>
              <div className="text-xs text-muted mt-0.5 truncate">Review stored AI memories</div>
            </div>
          </button>
        </aside>

        <section className="lg:col-span-8 os-card p-6 sm:p-7 space-y-6">
          {tab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <h2 className="font-display text-lg font-semibold">Profile</h2>
              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-secondary mb-1">
                  Display Name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-secondary mb-1">Email</label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ''}
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm opacity-65"
                />
              </div>
              <div>
                <label htmlFor="prof-bio" className="block text-xs font-medium text-secondary mb-1">
                  Short Bio / Focus
                </label>
                <textarea
                  id="prof-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Software engineer studying distributed systems and machine learning."
                  className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm resize-none"
                />
              </div>
              <div className="flex items-center justify-between pt-4 border-t os-divider">
                <div>
                  <div className="text-sm font-medium">Appearance Theme</div>
                  <div className="text-xs text-muted">Currently using {theme} mode.</div>
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Switch to {theme === 'dark' ? 'Light' : 'Dark'}
                </button>
              </div>
              <div className="pt-4 border-t os-divider space-y-3">
                <div>
                  <div className="text-sm font-medium">Accent Theme Preset</div>
                  <div className="text-xs text-muted">Personalize highlights, gradients, and focus glows across LifeOS.</div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: 'aurora', label: 'Aurora', swatch: 'from-violet-500 via-blue-500 to-cyan-400' },
                      { id: 'ocean', label: 'Ocean', swatch: 'from-sky-400 via-blue-500 to-teal-400' },
                      { id: 'nebula', label: 'Nebula', swatch: 'from-fuchsia-400 via-violet-500 to-pink-400' },
                      { id: 'emerald', label: 'Emerald', swatch: 'from-emerald-400 via-teal-400 to-cyan-400' },
                    ] as const
                  ).map((preset) => {
                    const active = accentPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAccentPreset(preset.id);
                          notify(`Accent theme set to ${preset.label}.`, 'success');
                        }}
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-cyan-400/70 bg-white/10 shadow-[0_0_20px_rgba(34,211,238,0.18)]'
                            : 'os-subpanel hover:border-white/25'
                        }`}
                      >
                        <div className={`h-4 w-full rounded-full bg-gradient-to-r ${preset.swatch} mb-2`} />
                        <div className="text-xs font-semibold">{preset.label}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          )}

          {tab === 'ai' && (
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <h2 className="font-display text-lg font-semibold">AI Preferences</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ai-model" className="block text-xs font-medium text-secondary mb-1">
                    Default Model
                  </label>
                  <select
                    id="ai-model"
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value as 'gemini-helium' | 'gemini-3.5-flash-lite')}
                    className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                  >
                    <option value="gemini-helium">Gemini Helium (Balanced)</option>
                    <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Fast)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ai-style" className="block text-xs font-medium text-secondary mb-1">
                    Response Style
                  </label>
                  <select
                    id="ai-style"
                    value={responseStyle}
                    onChange={(e) => setResponseStyle(e.target.value as 'concise' | 'balanced' | 'detailed')}
                    className="os-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                  >
                    <option value="concise">Concise</option>
                    <option value="balanced">Balanced</option>
                    <option value="detailed">Detailed</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="focus-goal" className="block text-xs font-medium text-secondary mb-1">
                  Daily Focus Goal (minutes)
                </label>
                <input
                  id="focus-goal"
                  type="number"
                  min={15}
                  max={720}
                  value={dailyFocusGoal}
                  onChange={(e) => setDailyFocusGoal(Number(e.target.value))}
                  className="os-input w-40 px-3.5 py-2.5 rounded-xl text-sm font-mono tabular-nums"
                />
              </div>

              <label className="flex items-center justify-between gap-4 p-4 rounded-2xl os-subpanel cursor-pointer">
                <div>
                  <div className="text-sm font-semibold">Enable AI Memory</div>
                  <div className="text-xs text-muted mt-0.5">
                    Include active memories when answering questions and running agents.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={memoryEnabled}
                  onChange={(e) => setMemoryEnabled(e.target.checked)}
                  className="w-4 h-4 accent-violet-500"
                />
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="os-btn-primary px-5 py-2.5 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </form>
          )}

          {tab === 'integrations' && (
            <div className="space-y-4">
              <h2 className="font-display text-lg font-semibold">Integrations</h2>
              <div className="divide-y divide-[var(--border-hairline)]">
                {integrations.map((integ) => (
                  <div key={integ.id} className="py-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold">{integ.name}</div>
                      <div className="text-xs text-muted mt-0.5">{integ.description}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleIntegration(integ.id, integ.status)}
                      className={`px-4 py-1.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        integ.status === 'connected' ? 'os-btn-primary' : 'os-btn-secondary'
                      }`}
                    >
                      {integ.status === 'connected' ? 'Connected' : 'Enable'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-lg font-semibold">Privacy &amp; Security</h2>
                <p className="text-xs text-muted mt-1">
                  Export a full copy of your LifeOS AI records or permanently delete your account and stored data.
                </p>
              </div>

              <div className="p-4 rounded-2xl os-subpanel flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold">Export Account Data</div>
                  <div className="text-xs text-muted mt-0.5">
                    Downloads your profile, tasks, events, memories, documents metadata, conversations, and agent logs as JSON.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExport}
                  className="os-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" /> Export JSON
                </button>
              </div>

              <div className="p-5 rounded-2xl bg-rose-500/8 border border-rose-400/30 space-y-3">
                <div>
                  <div className="text-sm font-semibold text-rose-500 dark:text-rose-300">Delete Account &amp; All Data</div>
                  <div className="text-xs text-muted mt-0.5">
                    This action permanently wipes your Firestore collections and cannot be undone. Type <strong>DELETE</strong> to confirm.
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={confirmDelete}
                    onChange={(e) => setConfirmDelete(e.target.value)}
                    placeholder="Type DELETE"
                    aria-label="Type DELETE to confirm account deletion"
                    className="os-input px-3.5 py-2 rounded-xl text-sm sm:w-48"
                  />
                  <button
                    type="button"
                    disabled={confirmDelete !== 'DELETE' || deleting}
                    onClick={handleDeleteAccount}
                    className="px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-40 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{deleting ? 'Deleting...' : 'Delete Permanently'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
