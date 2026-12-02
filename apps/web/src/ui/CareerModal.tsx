import {
  Award,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Crown,
  Database,
  Download,
  Globe,
  LogOut,
  RefreshCw,
  Shield,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { GAME_MODES } from '../data/GameModes';
import {
  ACHIEVEMENTS_CATALOG,
  PRESTIGE_XP_REQUIREMENT,
  canEnterPrestige,
  getPrestigeMultiplier,
  getRankInfo,
  type CareerBundle,
} from '../storage/LocalCareerDB';
import {
  fetchGlobalLeaderboard,
  loginServerAccount,
  logoutServerAccount,
  pullCloudSave,
  pushCloudSave,
  registerServerAccount,
  type GlobalLeaderboardEntry,
  type ServerAccountUser,
} from '../storage/ServerSyncClient';
import type { GameModeId, PlayerProgression } from '../types/game';

interface CareerModalProps {
  career: CareerBundle;
  progression: PlayerProgression;
  credits: number;
  serverUser: ServerAccountUser | null;
  onServerUserChange: (user: ServerAccountUser | null) => void;
  onImportCloudSave: (payload: {
    progression?: PlayerProgression | null;
    career?: CareerBundle | null;
  }) => Promise<string>;
  onEnterPrestige: () => Promise<string>;
  onUpdateCallsign: (callsign: string) => void;
  onClaimContract: (contractId: string) => Promise<string>;
  onExportJson: () => string;
  onImportJson: (raw: string) => Promise<string>;
  onClose: () => void;
}

type CareerTab = 'overview' | 'contracts' | 'achievements' | 'leaderboard';

export function CareerModal({
  career,
  progression,
  credits,
  serverUser,
  onServerUserChange,
  onImportCloudSave,
  onEnterPrestige,
  onUpdateCallsign,
  onClaimContract,
  onExportJson,
  onImportJson,
  onClose,
}: CareerModalProps) {
  const [tab, setTab] = useState<CareerTab>('overview');
  const [callsignInput, setCallsignInput] = useState(career.profile.callsign);
  const [modeFilter, setModeFilter] = useState<GameModeId | 'all'>('all');
  const [boardScope, setBoardScope] = useState<'local' | 'global'>('local');
  const [globalEntries, setGlobalEntries] = useState<GlobalLeaderboardEntry[]>([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [importDraft, setImportDraft] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

  // Server DB Account Form (credentials held in component state only; token in memory only)
  const [authCallsign, setAuthCallsign] = useState(career.profile.callsign);
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const rankInfo = getRankInfo(career.profile.xp);
  const prestigeLevel = career.profile.prestigeLevel ?? 0;
  const prestigeBonusPct = Math.round((getPrestigeMultiplier(prestigeLevel) - 1) * 100);
  const prestigeReady = canEnterPrestige(career.profile);

  const winRate =
    career.profile.totalMatches > 0
      ? Math.round((career.profile.totalWins / career.profile.totalMatches) * 100)
      : 0;
  const allContracts = [...career.contracts, ...(career.weeklyContracts ?? [])];
  const claimableCount = allContracts.filter((c) => !c.claimed && c.progress >= c.target).length;

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const loadGlobalBoard = async (filter: GameModeId | 'all') => {
    setGlobalLoading(true);
    setGlobalError(null);
    const res = await fetchGlobalLeaderboard(filter);
    setGlobalLoading(false);
    if (res.ok) {
      setGlobalEntries(res.entries);
    } else {
      setGlobalError(res.error);
    }
  };

  useEffect(() => {
    if (tab === 'leaderboard' && boardScope === 'global') {
      void loadGlobalBoard(modeFilter);
    }
  }, [tab, boardScope, modeFilter]);

  const handleServerAuth = async (mode: 'login' | 'register') => {
    if (!authCallsign.trim() || authPassword.length < 6) {
      flash('Enter a callsign and password (min 6 characters).');
      return;
    }
    setAuthBusy(true);
    const res =
      mode === 'register'
        ? await registerServerAccount(authCallsign.trim(), authPassword)
        : await loginServerAccount(authCallsign.trim(), authPassword);
    setAuthBusy(false);
    if (!res.ok) {
      flash(res.error);
      return;
    }
    setAuthPassword('');
    onServerUserChange(res.user);
    onUpdateCallsign(res.user.callsign);
    setCallsignInput(res.user.callsign);
    if (mode === 'register') {
      const syncedCareer: CareerBundle = {
        ...career,
        profile: { ...career.profile, callsign: res.user.callsign, updatedAt: Date.now() },
      };
      await pushCloudSave(progression, syncedCareer);
      flash(`Registered ${res.user.callsign} & backed up save to Server DB.`);
    } else {
      flash(`Signed in as ${res.user.callsign}. Use Pull or Push to sync.`);
    }
  };

  const handlePushSave = async () => {
    setAuthBusy(true);
    const res = await pushCloudSave(progression, career);
    setAuthBusy(false);
    flash(res.ok ? 'Uploaded current progress to Server DB.' : res.error);
  };

  const handlePullSave = async () => {
    setAuthBusy(true);
    const res = await pullCloudSave();
    setAuthBusy(false);
    if (!res.ok) {
      flash(res.error);
      return;
    }
    if (!res.save || (!res.save.progression && !res.save.career)) {
      flash('No cloud save stored yet. Push your current save first.');
      return;
    }
    const msg = await onImportCloudSave(res.save);
    flash(msg);
  };

  const handleLogout = async () => {
    await logoutServerAccount();
    onServerUserChange(null);
    flash('Signed out of Server DB (local offline save remains intact).');
  };

  const handleSaveCallsign = () => {
    onUpdateCallsign(callsignInput);
    flash('Callsign saved to local database');
  };

  const handleExport = () => {
    const json = onExportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bastion-career-${career.profile.callsign.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash('Exported local career backup JSON');
  };

  const handleImportSubmit = async () => {
    if (!importDraft.trim()) return;
    const msg = await onImportJson(importDraft);
    flash(msg);
    setShowImportBox(false);
    setImportDraft('');
  };

  const filteredBoard =
    modeFilter === 'all'
      ? career.leaderboard
      : career.leaderboard.filter((e) => e.modeId === modeFilter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/82 modal-backdrop"
      data-testid="career-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col bg-zinc-950 border border-zinc-700/90 shadow-2xl modal-panel">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-6 py-4 border-b border-zinc-800 bg-zinc-900 shrink-0 modal-compact-header">
          <div className="flex items-center gap-2.5 lg:gap-4 min-w-0">
            <div className="px-2 py-0.5 lg:px-2.5 lg:py-1 bg-amber-500 text-zinc-950 font-mono text-[11px] lg:text-xs font-bold uppercase shrink-0">
              {prestigeLevel > 0 ? `P${prestigeLevel} · ` : ''}RANK {rankInfo.rank}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg lg:text-2xl font-bold uppercase tracking-wider text-zinc-100 leading-none truncate">
                Career & Achievements
              </h2>
              <div className="font-mono text-[10px] text-zinc-400 uppercase mt-1 flex items-center gap-2 modal-hide-short">
                <Database className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="truncate">
                  {serverUser
                    ? `Server DB Synced (${serverUser.callsign}) · Local ${career.storageEngine}`
                    : `Local ${career.storageEngine} · Optional Server DB Sync`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 lg:gap-4 shrink-0">
            <div className="text-right font-mono">
              <div className="text-[9px] lg:text-[10px] text-zinc-400 uppercase modal-hide-short">
                Credits
              </div>
              <div className="text-xs lg:text-sm font-bold text-amber-400">
                ${credits.toLocaleString()} CR
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
              aria-label="Close Career"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-zinc-800 bg-zinc-900/70 font-mono text-[11px] lg:text-xs uppercase shrink-0 modal-tabs-bar">
          {(
            [
              { id: 'overview', label: 'Overview & Sync', icon: Shield },
              {
                id: 'contracts',
                label: `Operations${claimableCount > 0 ? ` (${claimableCount})` : ''}`,
                icon: CheckCircle2,
              },
              {
                id: 'achievements',
                label: `Achievements (${career.profile.unlockedAchievements.length}/${ACHIEVEMENTS_CATALOG.length})`,
                icon: Award,
              },
              { id: 'leaderboard', label: 'Leaderboards', icon: Trophy },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-gamepad-tab="true"
                data-active={active ? 'true' : 'false'}
                data-testid={`career-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 lg:gap-2 px-3.5 py-2 lg:px-5 lg:py-3 border-b-2 cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
                  active
                    ? 'border-amber-400 text-amber-400 bg-zinc-950 font-bold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>

        {toast && (
          <div className="px-6 py-2 bg-emerald-500/15 border-b border-emerald-500/40 font-mono text-xs text-emerald-300 shrink-0">
            {toast}
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5 modal-scroll-area modal-compact-body">
          {tab === 'overview' && (
            <div className="space-y-4 lg:space-y-5">
              {/* Callsign + XP Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4">
                <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-2.5">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
                    Operator Callsign (Stored in {career.storageEngine})
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={14}
                      value={callsignInput}
                      onChange={(e) => setCallsignInput(e.target.value.toUpperCase())}
                      className="flex-1 px-3 py-2 bg-zinc-950 border border-zinc-700 font-mono text-sm text-zinc-100 uppercase focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCallsign}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-mono text-xs font-bold uppercase cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="text-amber-400 font-bold uppercase">
                      Rank {rankInfo.rank} · {rankInfo.title}
                    </span>
                    <span className="text-zinc-300">
                      {rankInfo.currentXp.toLocaleString()}
                      {rankInfo.nextRankXp
                        ? ` / ${rankInfo.nextRankXp.toLocaleString()} XP`
                        : ' XP (MAX)'}
                    </span>
                  </div>
                  <div className="w-full h-3 bg-zinc-950 border border-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-amber-500"
                      style={{ width: `${rankInfo.progressPct}%` }}
                    />
                  </div>
                  <div className="font-mono text-[10px] text-zinc-400">
                    Earn XP from combat eliminations, headshots, TITAN-X Boss defeats, and Daily
                    Contracts.
                  </div>
                </div>
              </div>

              {/* Lifetime Combat Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                {[
                  { label: 'Total Kills', value: career.profile.totalKills },
                  { label: 'Headshots', value: career.profile.totalHeadshots },
                  { label: 'Melee Kills', value: career.profile.totalMeleeKills },
                  { label: 'Gadget Kills', value: career.profile.totalGadgetKills },
                  { label: 'Bosses Slain', value: career.profile.totalBossesSlain },
                  { label: 'Cover Breached', value: career.profile.totalDestructiblesBroken },
                  {
                    label: 'Win Rate',
                    value: `${winRate}% (${career.profile.totalWins}/${career.profile.totalMatches})`,
                  },
                  { label: 'Best Streak', value: career.profile.highestStreak },
                ].map((stat) => (
                  <div key={stat.label} className="p-3 bg-zinc-900 border border-zinc-800">
                    <div className="text-[10px] uppercase text-zinc-400">{stat.label}</div>
                    <div className="text-lg font-bold text-zinc-100 mt-1">{stat.value}</div>
                  </div>
                ))}
              </div>

              {/* Prestige Rank Panel */}
              <div
                className="p-4 bg-zinc-900 border border-amber-500/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                data-testid="prestige-panel"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-display text-base font-bold uppercase text-amber-400">
                    <Crown className="w-4 h-4" />
                    Prestige Rank {prestigeLevel}
                    {prestigeBonusPct > 0 && (
                      <span className="px-1.5 py-0.5 bg-amber-500/20 border border-amber-500/50 font-mono text-[10px] text-amber-300">
                        +{prestigeBonusPct}% Permanent CR & XP
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-400">
                    Reach Rank 9 ({PRESTIGE_XP_REQUIREMENT.toLocaleString()} XP) to Enter Prestige:
                    resets XP to Rank 1, grants +15% permanent Credit & XP boost, and awards +$500
                    CR while keeping all weapons, camos, and stars.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!prestigeReady}
                  data-testid="enter-prestige-btn"
                  onClick={async () => {
                    const msg = await onEnterPrestige();
                    flash(msg);
                  }}
                  className={`px-4 py-2 font-mono text-xs font-bold uppercase shrink-0 ${
                    prestigeReady
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 cursor-pointer'
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  {prestigeReady
                    ? `Enter Prestige ${prestigeLevel + 1}`
                    : `Requires ${PRESTIGE_XP_REQUIREMENT.toLocaleString()} XP`}
                </button>
              </div>

              {/* Server-Side PostgreSQL Cloud Sync Panel */}
              <div
                className="p-4 bg-zinc-900 border border-sky-500/40 space-y-3"
                data-testid="server-sync-panel"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-display text-base font-bold uppercase text-sky-300">
                    <Cloud className="w-4 h-4" />
                    Server Database Cloud Sync (PostgreSQL)
                  </div>
                  {serverUser && (
                    <span
                      className="px-2 py-0.5 bg-emerald-950 border border-emerald-500/60 font-mono text-[10px] text-emerald-300 font-bold uppercase"
                      data-testid="server-user-badge"
                    >
                      Connected: {serverUser.callsign}
                    </span>
                  )}
                </div>

                {serverUser ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                    <span className="text-zinc-400 text-[11px]">
                      Signed in for cross-device save sync & global leaderboard submissions.
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handlePushSave()}
                        data-testid="server-sync-push-btn"
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold uppercase cursor-pointer"
                      >
                        <CloudUpload className="w-3.5 h-3.5" />
                        Save to Server
                      </button>
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handlePullSave()}
                        data-testid="server-sync-pull-btn"
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-bold uppercase cursor-pointer"
                      >
                        <CloudDownload className="w-3.5 h-3.5" />
                        Load from Server
                      </button>
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleLogout()}
                        data-testid="server-logout-btn"
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 border border-zinc-700 uppercase cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="font-mono text-[11px] text-zinc-400">
                      Optional account on the BASTION Express + PostgreSQL server to sync weapons,
                      stars, and career across devices and post to the Global Leaderboard.
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 font-mono text-xs">
                      <input
                        type="text"
                        maxLength={16}
                        value={authCallsign}
                        onChange={(e) => setAuthCallsign(e.target.value.toUpperCase())}
                        placeholder="Callsign"
                        data-testid="server-auth-callsign"
                        className="px-3 py-2 bg-zinc-950 border border-zinc-700 text-zinc-100 uppercase focus:outline-none focus:border-sky-400"
                      />
                      <input
                        type="password"
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Password (6+ chars)"
                        data-testid="server-auth-password"
                        className="px-3 py-2 bg-zinc-950 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleServerAuth('login')}
                        data-testid="server-login-btn"
                        className="px-3 py-2 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold uppercase cursor-pointer"
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleServerAuth('register')}
                        data-testid="server-register-btn"
                        className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-bold uppercase cursor-pointer"
                      >
                        Register
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Local DB Backup Export/Import */}
              <div className="p-4 bg-zinc-900/70 border border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                <div className="font-mono text-xs text-zinc-400">
                  Local IndexedDB Backup: export your career profile & leaderboard or restore from
                  JSON.
                </div>
                <div className="flex gap-2 font-mono text-xs">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 uppercase cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImportBox((s) => !s)}
                    className="flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 uppercase cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Import JSON
                  </button>
                </div>
              </div>

              {showImportBox && (
                <div className="p-4 bg-zinc-900 border border-amber-500/40 space-y-2">
                  <textarea
                    rows={4}
                    value={importDraft}
                    onChange={(e) => setImportDraft(e.target.value)}
                    placeholder="Paste exported JSON backup here..."
                    className="w-full p-2.5 bg-zinc-950 border border-zinc-700 font-mono text-xs text-zinc-200 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleImportSubmit}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-mono text-xs font-bold uppercase cursor-pointer"
                  >
                    Restore Database
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'contracts' && (
            <div className="space-y-5">
              {/* Daily Operations */}
              <div className="space-y-2.5">
                <div className="font-mono text-xs text-amber-400 font-bold uppercase tracking-wider">
                  Daily Operations ({career.contracts[0]?.dateKey})
                </div>
                {career.contracts.map((c) => {
                  const pct = Math.min(100, Math.round((c.progress / Math.max(1, c.target)) * 100));
                  const ready = !c.claimed && c.progress >= c.target;
                  return (
                    <div
                      key={c.id}
                      className="p-4 bg-zinc-900 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex-1 space-y-1.5">
                        <div className="flex items-center justify-between font-mono">
                          <span className="text-sm font-bold text-zinc-100 uppercase">
                            {c.title}
                          </span>
                          <span className="text-xs text-amber-400 font-bold">
                            +${c.rewardCredits} CR · +{c.rewardXp} XP
                          </span>
                        </div>
                        <p className="font-mono text-xs text-zinc-400">{c.description}</p>
                        <div className="flex items-center gap-3 pt-1">
                          <div className="flex-1 h-2 bg-zinc-950 border border-zinc-800 overflow-hidden">
                            <div
                              className={`h-full ${c.claimed ? 'bg-emerald-500' : 'bg-amber-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-zinc-300">
                            {c.progress}/{c.target}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!ready}
                        onClick={async () => {
                          const msg = await onClaimContract(c.id);
                          flash(msg);
                        }}
                        className={`px-4 py-2 font-mono text-xs font-bold uppercase shrink-0 ${
                          c.claimed
                            ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-700/50 cursor-default'
                            : ready
                              ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950 cursor-pointer'
                              : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                        }`}
                      >
                        {c.claimed ? 'Claimed' : ready ? 'Claim Reward' : 'In Progress'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Weekly Operations */}
              {(career.weeklyContracts?.length ?? 0) > 0 && (
                <div
                  className="space-y-2.5 pt-2 border-t border-zinc-800"
                  data-testid="weekly-contracts-section"
                >
                  <div className="font-mono text-xs text-sky-400 font-bold uppercase tracking-wider">
                    Weekly Operations ({career.weeklyContracts[0]?.dateKey}) · High-Payout Contracts
                  </div>
                  {career.weeklyContracts.map((c) => {
                    const pct = Math.min(
                      100,
                      Math.round((c.progress / Math.max(1, c.target)) * 100),
                    );
                    const ready = !c.claimed && c.progress >= c.target;
                    return (
                      <div
                        key={c.id}
                        className="p-4 bg-zinc-900 border border-sky-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex-1 space-y-1.5">
                          <div className="flex items-center justify-between font-mono">
                            <span className="text-sm font-bold text-zinc-100 uppercase">
                              {c.title}
                            </span>
                            <span className="text-xs text-sky-300 font-bold">
                              +${c.rewardCredits} CR · +{c.rewardXp} XP
                            </span>
                          </div>
                          <p className="font-mono text-xs text-zinc-400">{c.description}</p>
                          <div className="flex items-center gap-3 pt-1">
                            <div className="flex-1 h-2 bg-zinc-950 border border-zinc-800 overflow-hidden">
                              <div
                                className={`h-full ${c.claimed ? 'bg-emerald-500' : 'bg-sky-400'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-zinc-300">
                              {c.progress}/{c.target}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!ready}
                          onClick={async () => {
                            const msg = await onClaimContract(c.id);
                            flash(msg);
                          }}
                          className={`px-4 py-2 font-mono text-xs font-bold uppercase shrink-0 ${
                            c.claimed
                              ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-700/50 cursor-default'
                              : ready
                                ? 'bg-sky-400 hover:bg-sky-300 text-zinc-950 cursor-pointer'
                                : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                          }`}
                        >
                          {c.claimed ? 'Claimed' : ready ? 'Claim Reward' : 'In Progress'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'achievements' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ACHIEVEMENTS_CATALOG.map((ach) => {
                const unlocked = career.profile.unlockedAchievements.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`p-4 border ${
                      unlocked
                        ? 'bg-amber-500/10 border-amber-500/50'
                        : 'bg-zinc-900 border-zinc-800 opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span
                        className={`text-xs font-bold uppercase ${
                          unlocked ? 'text-amber-400' : 'text-zinc-200'
                        }`}
                      >
                        {ach.title}
                      </span>
                      <span
                        className={`text-[10px] uppercase px-2 py-0.5 ${
                          unlocked
                            ? 'bg-amber-500 text-zinc-950 font-bold'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {unlocked ? 'Unlocked' : 'Locked'}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-zinc-400 mt-1.5">{ach.description}</p>
                    <div className="font-mono text-[10px] text-emerald-400 mt-2">
                      Reward: +${ach.rewardCredits} CR · +{ach.rewardXp} XP
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="space-y-4">
              {/* Local vs Global Server DB Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex border border-zinc-700 font-mono text-xs uppercase">
                  <button
                    type="button"
                    data-testid="leaderboard-scope-local"
                    onClick={() => setBoardScope('local')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 font-bold cursor-pointer ${
                      boardScope === 'local'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5" />
                    Local Board
                  </button>
                  <button
                    type="button"
                    data-testid="leaderboard-scope-global"
                    onClick={() => setBoardScope('global')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 font-bold cursor-pointer ${
                      boardScope === 'global'
                        ? 'bg-sky-400 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Global (Server DB)
                  </button>
                </div>

                {boardScope === 'global' && (
                  <button
                    type="button"
                    onClick={() => void loadGlobalBoard(modeFilter)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 font-mono text-[11px] text-zinc-300 uppercase cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${globalLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 font-mono text-[11px] uppercase">
                <button
                  type="button"
                  onClick={() => setModeFilter('all')}
                  className={`px-3 py-1.5 border cursor-pointer ${
                    modeFilter === 'all'
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  All Modes
                </button>
                {GAME_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModeFilter(m.id)}
                    className={`px-3 py-1.5 border cursor-pointer ${
                      modeFilter === m.id
                        ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>

              {boardScope === 'global' && globalError && (
                <div className="p-3 bg-red-950/50 border border-red-500/50 font-mono text-xs text-red-300">
                  {globalError} — Local leaderboard remains available offline.
                </div>
              )}

              <div className="border border-zinc-800 overflow-x-auto">
                <table
                  className="w-full min-w-[460px] text-left font-mono text-xs"
                  data-testid="leaderboard-table"
                >
                  <thead className="bg-zinc-900 text-zinc-400 uppercase text-[10px] border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Callsign</th>
                      <th className="px-3 py-2.5">Mode</th>
                      <th className="px-3 py-2.5">Kills / HS</th>
                      <th className="px-3 py-2.5">Acc</th>
                      <th className="px-3 py-2.5 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/80">
                    {boardScope === 'local' ? (
                      filteredBoard.slice(0, 15).map((entry, idx) => (
                        <tr
                          key={entry.id}
                          className={
                            entry.isSeeded
                              ? 'bg-zinc-950 text-zinc-400'
                              : 'bg-amber-500/8 text-zinc-100'
                          }
                        >
                          <td className="px-3 py-2 font-bold text-amber-400">{idx + 1}</td>
                          <td className="px-3 py-2 font-bold">
                            {entry.callsign}
                            {!entry.isSeeded && (
                              <span className="ml-2 text-[9px] px-1.5 py-0.5 bg-amber-500/20 text-amber-300 uppercase">
                                YOU
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 uppercase text-[11px]">
                            {entry.modeId.replace('_', ' ')}
                          </td>
                          <td className="px-3 py-2">
                            {entry.kills} / {entry.headshots}
                          </td>
                          <td className="px-3 py-2">{entry.accuracyPercent}%</td>
                          <td className="px-3 py-2 text-right font-bold text-amber-400">
                            {entry.score.toLocaleString()}
                          </td>
                        </tr>
                      ))
                    ) : globalLoading && globalEntries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-zinc-400">
                          Loading Global Server Leaderboard...
                        </td>
                      </tr>
                    ) : (
                      globalEntries.slice(0, 20).map((entry, idx) => {
                        const isMine = Boolean(serverUser && entry.userId === serverUser.id);
                        return (
                          <tr
                            key={entry.id}
                            className={
                              isMine ? 'bg-sky-500/12 text-zinc-100' : 'bg-zinc-950 text-zinc-300'
                            }
                          >
                            <td className="px-3 py-2 font-bold text-sky-400">{idx + 1}</td>
                            <td className="px-3 py-2 font-bold">
                              {entry.prestigeLevel > 0 && (
                                <span className="mr-1.5 text-[9px] px-1 py-0.5 bg-amber-500 text-zinc-950 uppercase">
                                  P{entry.prestigeLevel}
                                </span>
                              )}
                              {entry.callsign}
                              {isMine && (
                                <span className="ml-2 text-[9px] px-1.5 py-0.5 bg-sky-500/25 text-sky-300 uppercase">
                                  YOU
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 uppercase text-[11px]">
                              {entry.modeId.replace('_', ' ')}
                            </td>
                            <td className="px-3 py-2">
                              {entry.kills} / {entry.headshots}
                            </td>
                            <td className="px-3 py-2">{entry.accuracyPercent}%</td>
                            <td className="px-3 py-2 text-right font-bold text-amber-400">
                              {entry.score.toLocaleString()}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
