import { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Award,
  Check,
  CloudCheck,
  Coins,
  Flame,
  Gamepad2,
  Gift,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Music,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Sun,
  Swords,
  Target,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  getModuleById,
  HERO_STUDIO_IMAGE,
  ModuleCategory,
  ModuleMeta,
  MODULES_CATALOG,
  SHARED_ROOM_MODULE_IDS,
} from '../data/modulesCatalog';
import { formatRaceTime } from '../engines/apex-circuit/engine';
import { soundEngine } from '../utils/audio';
import { sanitizeOperatorName } from '../utils/cloudSync';
import { subscribeGamepadActions, useGamepadStatus } from '../utils/gamepad';
import { ModuleId, ModuleRecords, TIMED_MODULES } from '../utils/metrics';
import {
  claimDailyCheckInBonus,
  DAILY_BUNDLE_BONUS_COINS,
  getClaimableCollectionCount,
  getDailyTasksForDate,
  getMasteryRankValue,
  getModuleMasteryTier,
  getNextCheckInReward,
  getPlayStreakMultiplier,
  getStudioBannerById,
  getStudioMasterySummary,
  getStudioTitleById,
  getTierForPoints,
  isModifierUnlocked,
  isThemeUnlocked,
  MILESTONES,
  ProgressionState,
  saveProgression,
  STUDIO_MODIFIERS,
  STUDIO_THEMES,
  StudioModifierId,
  StudioThemeId,
} from '../utils/progression';
import { buildRoomInviteUrl } from '../utils/roomLogic';
import {
  createBoardLobbySession,
  createSharedRoom,
  fetchUnifiedRoomDirectory,
  inspectRoomByCode,
  UnifiedDirectoryItem,
} from '../utils/roomService';
import { StudioAvatar } from './StudioAvatar';
import { StudioVaultModal } from './StudioVaultModal';
import { useTheme } from '../utils/theme';
import { BenchmarksContent, BenchmarksModal } from './BenchmarksModal';
import { ControllerModal } from './ControllerModal';
import { ModuleCoverArt } from './ModuleCoverArt';

interface StudioHubViewProps {
  records: ModuleRecords;
  progression: ProgressionState;
  favoriteIds: ModuleId[];
  recentIds: ModuleId[];
  user: User | null;
  authBusy: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onLaunchModule: (moduleId: ModuleId, autostart?: boolean) => void;
  onToggleFavorite: (moduleId: ModuleId) => void;
  onLaunchSharedRoom: (
    moduleId: ModuleId,
    roomCode: string,
    mode: 'board' | 'turn_2p' | 'score_duel'
  ) => void;
  onSelectTheme: (themeId: StudioThemeId) => void;
  onSelectModifier: (modifierId: StudioModifierId) => void;
  onResetRecords: () => void;
  onBackToCalculator: () => void;
}

type CategoryFilter = 'All' | 'Favorites' | 'Unplayed' | 'Rooms' | ModuleCategory;

const CATEGORIES: CategoryFilter[] = [
  'All',
  'Favorites',
  'Unplayed',
  'Rooms',
  'Action',
  'Kinetic',
  'Puzzle',
  'Strategy',
  'Racing',
];

function ResilientArtwork({
  src,
  alt,
  moduleId,
  accentHex = '#F59E0B',
  className = '',
}: {
  src: string;
  alt: string;
  moduleId: ModuleId;
  accentHex?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return <ModuleCoverArt moduleId={moduleId} accentHex={accentHex} className={className} />;
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function getBestMetricText(moduleId: ModuleId, records: ModuleRecords): string {
  const stat = records[moduleId];
  if (TIMED_MODULES.has(moduleId)) {
    return stat.bestTimeMs ? `Best ${formatRaceTime(stat.bestTimeMs / 1000)}` : 'No Time';
  }
  return `Best ${stat.bestValue.toLocaleString()}`;
}

export function StudioHubView({
  records,
  progression,
  favoriteIds,
  recentIds,
  user,
  authBusy,
  onSignIn,
  onSignOut,
  onLaunchModule,
  onToggleFavorite,
  onLaunchSharedRoom,
  onSelectTheme,
  onSelectModifier,
  onResetRecords,
  onBackToCalculator,
}: StudioHubViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'featured' | 'title' | 'best' | 'runs' | 'recent' | 'mastery'>('featured');
  const [benchmarkModuleId, setBenchmarkModuleId] = useState<ModuleId>('pulse-dash');
  const [modalModuleId, setModalModuleId] = useState<ModuleId | null>(null);
  const [controllerModalOpen, setControllerModalOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [navActive, setNavActive] = useState(false);
  const [musicEnabled, setMusicEnabled] = useState(() => soundEngine.isMusicEnabled());
  const [showMilestones, setShowMilestones] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);

  // Rooms Directory state
  const [directoryRooms, setDirectoryRooms] = useState<UnifiedDirectoryItem[]>([]);
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [hostModuleId, setHostModuleId] = useState<ModuleId>('four-line');
  const [hostMode, setHostMode] = useState<'turn_2p' | 'score_duel'>('turn_2p');
  const [joinRoomInput, setJoinRoomInput] = useState('');
  const [copiedRoomCode, setCopiedRoomCode] = useState<string | null>(null);

  const { isDark, toggleTheme } = useTheme();
  const gpSummary = useGamepadStatus();
  const cardRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    soundEngine.setMusicState('hub', 0.3);
    return () => {
      soundEngine.setMusicState(null);
    };
  }, []);

  const loadDirectory = async () => {
    if (!user) {
      setDirectoryRooms([]);
      return;
    }
    setDirectoryBusy(true);
    setDirectoryError(null);
    try {
      const list = await fetchUnifiedRoomDirectory(user);
      setDirectoryRooms(list);
    } catch (err) {
      setDirectoryError(err instanceof Error ? err.message : 'Unable to load open rooms.');
    } finally {
      setDirectoryBusy(false);
    }
  };

  useEffect(() => {
    void loadDirectory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (hostModuleId !== 'grand-chess' && hostModuleId !== 'four-line') {
      setHostMode('score_duel');
    } else {
      setHostMode('turn_2p');
    }
  }, [hostModuleId]);

  const handleHostFromDirectory = async () => {
    if (!user) {
      await onSignIn();
      return;
    }
    setDirectoryBusy(true);
    setDirectoryError(null);
    try {
      if (hostModuleId === 'grand-chess' && hostMode === 'turn_2p') {
        const roomCode = await createBoardLobbySession(user);
        onLaunchSharedRoom('grand-chess', roomCode, 'board');
        return;
      }
      const mode = hostModuleId === 'four-line' && hostMode === 'turn_2p' ? 'turn_2p' : 'score_duel';
      const created = await createSharedRoom({
        moduleId: hostModuleId,
        mode,
        user,
      });
      onLaunchSharedRoom(created.gameId, created.roomCode, mode);
    } catch (err) {
      setDirectoryError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setDirectoryBusy(false);
    }
  };

  const handleJoinFromDirectory = async (rawCode: string) => {
    if (!user) {
      await onSignIn();
      return;
    }
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    setDirectoryBusy(true);
    setDirectoryError(null);
    try {
      const found = await inspectRoomByCode(clean);
      if (!found) {
        setDirectoryError(`No room found with code ${clean}.`);
        return;
      }
      const mode =
        found.kind === 'board'
          ? 'board'
          : found.moduleId === 'four-line' && found.roomCode.startsWith('LINE-')
          ? 'turn_2p'
          : 'score_duel';
      onLaunchSharedRoom(found.moduleId, found.roomCode, mode);
    } catch (err) {
      setDirectoryError(err instanceof Error ? err.message : 'Unable to look up room code.');
    } finally {
      setDirectoryBusy(false);
    }
  };

  const dailyTasks = useMemo(() => getDailyTasksForDate(), []);
  const tierInfo = useMemo(() => getTierForPoints(progression.xp), [progression.xp]);
  const unlockedMilestoneSet = useMemo(
    () => new Set(progression.unlockedMilestoneIds),
    [progression.unlockedMilestoneIds]
  );

  const featuredModule: ModuleMeta =
    MODULES_CATALOG.find((m) => m.id === 'pulse-dash') ?? MODULES_CATALOG[0];

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const recentModules = useMemo(
    () =>
      recentIds
        .map((id) => getModuleById(id))
        .filter((m): m is ModuleMeta => m !== undefined),
    [recentIds]
  );

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = MODULES_CATALOG.filter((m) => {
      const catMatch =
        selectedCategory === 'All'
          ? true
          : selectedCategory === 'Favorites'
          ? favoriteSet.has(m.id)
          : selectedCategory === 'Unplayed'
          ? (records[m.id]?.runs ?? 0) === 0
          : selectedCategory === 'Rooms'
          ? SHARED_ROOM_MODULE_IDS.has(m.id)
          : m.category === selectedCategory;
      const textMatch =
        q === '' ||
        m.title.toLowerCase().includes(q) ||
        m.tagline.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.seats.toLowerCase().includes(q);
      return catMatch && textMatch;
    });

    if (sortBy === 'featured') return list;

    return [...list].sort((a, b) => {
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === 'mastery') {
        const diff = getMasteryRankValue(records[b.id]) - getMasteryRankValue(records[a.id]);
        return diff !== 0 ? diff : a.title.localeCompare(b.title);
      }
      if (sortBy === 'runs') {
        const diff = (records[b.id]?.runs ?? 0) - (records[a.id]?.runs ?? 0);
        return diff !== 0 ? diff : a.title.localeCompare(b.title);
      }
      if (sortBy === 'recent') {
        const ia = recentIds.indexOf(a.id);
        const ib = recentIds.indexOf(b.id);
        const ra = ia === -1 ? Number.MAX_SAFE_INTEGER : ia;
        const rb = ib === -1 ? Number.MAX_SAFE_INTEGER : ib;
        return ra !== rb ? ra - rb : a.title.localeCompare(b.title);
      }
      // best
      const aTimed = TIMED_MODULES.has(a.id);
      const bTimed = TIMED_MODULES.has(b.id);
      if (aTimed !== bTimed) return aTimed ? 1 : -1;
      if (aTimed && bTimed) {
        const ta = records[a.id]?.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
        const tb = records[b.id]?.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
        return ta !== tb ? ta - tb : a.title.localeCompare(b.title);
      }
      const diff = (records[b.id]?.bestValue ?? 0) - (records[a.id]?.bestValue ?? 0);
      return diff !== 0 ? diff : a.title.localeCompare(b.title);
    });
  }, [selectedCategory, searchQuery, favoriteSet, sortBy, records, recentIds]);

  useEffect(() => {
    setFocusedIndex((prev) =>
      filteredModules.length === 0 ? 0 : Math.min(prev, filteredModules.length - 1)
    );
  }, [filteredModules.length]);

  useEffect(() => {
    const unsub = subscribeGamepadActions((action) => {
      if (modalModuleId !== null || controllerModalOpen) {
        if (action === 'back') {
          setModalModuleId(null);
          setControllerModalOpen(false);
        }
        return;
      }

      if (action === 'home') {
        setControllerModalOpen(true);
        return;
      }

      if (action === 'l' || action === 'r') {
        setSelectedCategory((prev) => {
          const idx = CATEGORIES.indexOf(prev);
          const step = action === 'r' ? 1 : -1;
          return CATEGORIES[(idx + step + CATEGORIES.length) % CATEGORIES.length];
        });
        setFocusedIndex(0);
        setNavActive(true);
        return;
      }

      if (filteredModules.length === 0) return;

      const cols =
        typeof window !== 'undefined' && window.innerWidth >= 1024
          ? 3
          : typeof window !== 'undefined' && window.innerWidth >= 768
          ? 2
          : 1;

      if (
        action === 'nav-left' ||
        action === 'nav-right' ||
        action === 'nav-up' ||
        action === 'nav-down'
      ) {
        setNavActive(true);
        setFocusedIndex((prev) => {
          let next = prev;
          if (action === 'nav-left') next = Math.max(0, prev - 1);
          else if (action === 'nav-right') next = Math.min(filteredModules.length - 1, prev + 1);
          else if (action === 'nav-up') next = Math.max(0, prev - cols);
          else if (action === 'nav-down') next = Math.min(filteredModules.length - 1, prev + cols);

          const el = cardRefs.current[next];
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          return next;
        });
        return;
      }

      if (!navActive && !gpSummary.connected) return;
      const target = filteredModules[focusedIndex];
      if (!target) return;

      if (action === 'confirm') {
        onLaunchModule(target.id, false);
      } else if (action === 'ranks') {
        setModalModuleId(target.id);
      }
    });

    return unsub;
  }, [
    controllerModalOpen,
    filteredModules,
    focusedIndex,
    navActive,
    gpSummary.connected,
    modalModuleId,
    onLaunchModule,
  ]);

  const { totalRuns, totalClears } = useMemo(() => {
    let runs = 0;
    let clears = 0;
    for (const r of Object.values(records)) {
      runs += r.runs;
      clears += r.clears;
    }
    return { totalRuns: runs, totalClears: clears };
  }, [records]);

  return (
    <div className="min-h-screen bg-[#F3F5F9] text-[#181B20] dark:bg-[#0A0D13] dark:text-[#F3F4F6] flex flex-col transition-colors">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white/95 dark:border-white/10 dark:bg-[#0A0D13]/95 sticky top-0 z-30 transition-colors">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#hub-top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Studio Hub
          </a>

          <nav
            aria-label="Studio Hub Navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#hub-rooms"
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Rooms
            </a>
            <a
              href="#hub-progression"
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Daily Brief
            </a>
            <a
              href="#hub-catalog"
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              All Modules
            </a>
            <a
              href="#hub-benchmarks"
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Benchmarks
            </a>
            <a
              href="#hub-records"
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Logs
            </a>
            <button
              type="button"
              onClick={onBackToCalculator}
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Calculator</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToCalculator}
              className="md:hidden px-3 py-2 min-h-[38px] bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Calculator</span>
            </button>

            <button
              type="button"
              onClick={() => setControllerModalOpen(true)}
              aria-label={
                gpSummary.connected
                  ? 'USB Controller connected — open mapping'
                  : 'USB Controller Setup & Guide'
              }
              title={
                gpSummary.connected
                  ? `${gpSummary.isSwitchPro ? 'Switch Pro Controller' : 'USB Controller'} Active`
                  : 'USB Controller Guide'
              }
              data-testid="hub-controller-btn"
              className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                gpSummary.connected
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:border-emerald-400/40 dark:text-emerald-300'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-300'
              }`}
            >
              <Gamepad2 className="w-4 h-4" aria-hidden="true" />
              {gpSummary.connected && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0A0D13]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('studio:quick-switcher'))}
              aria-label="Quick module switcher (Ctrl+K)"
              title="Quick Switcher (Ctrl+K)"
              className="hidden sm:inline-flex items-center gap-1.5 h-9 sm:h-10 px-2.5 rounded-lg border bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-300 text-xs font-medium shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="font-mono text-[10px] opacity-80">Ctrl+K</span>
            </button>

            <button
              type="button"
              onClick={() => setMusicEnabled(soundEngine.toggleMusic())}
              aria-label={musicEnabled ? 'Disable ambient audio' : 'Enable ambient audio'}
              title={musicEnabled ? 'Audio Loop On' : 'Audio Loop Off'}
              data-testid="hub-music-toggle"
              className={`w-9 h-9 sm:w-10 sm:h-10 border rounded-lg inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                musicEnabled
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 studio-accent-text dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-400 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-500'
              }`}
            >
              <Music className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light Mode' : 'Dark Mode'}
              data-testid="hub-theme-toggle"
              className="w-9 h-9 sm:w-10 sm:h-10 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-amber-300 rounded-lg inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={() => setVaultOpen(true)}
              aria-label="Open Studio Vault & Avatars"
              title="Studio Vault · Avatars, Frames & Extras"
              data-testid="hub-vault-btn"
              className="inline-flex items-center gap-1.5 h-9 sm:h-10 pl-1.5 pr-2.5 rounded-lg border bg-amber-50 hover:bg-amber-100 border-amber-300/70 text-amber-900 dark:bg-amber-500/12 dark:hover:bg-amber-500/20 dark:border-amber-400/35 dark:text-amber-300 text-xs font-mono font-bold tabular-nums shrink-0 cursor-pointer"
            >
              <StudioAvatar
                avatarId={progression.selectedAvatarId}
                frameId={progression.selectedFrameId}
                size="xs"
              />
              <Coins className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
              <span>{progression.coins.toLocaleString()}</span>
            </button>

            {user ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignOut()}
                title="Sign out"
                className="px-3.5 py-2 min-h-[38px] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-emerald-400/30 dark:text-emerald-300 text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer max-w-[190px]"
              >
                <CloudCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{sanitizeOperatorName(user)}</span>
                <LogOut className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignIn()}
                className="px-4 py-2 min-h-[38px] studio-accent-btn text-xs font-bold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="hub-top" className="flex-1">
        {/* Hero Spotlight */}
        <section className="border-b border-slate-200 dark:border-white/10">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold studio-accent-text mb-3">
                  Featured · {featuredModule.category} · {featuredModule.seats}
                </p>
                <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.1] [text-wrap:balance] mb-4">
                  Thirty interactive modules, shared rooms, and local 2-seat labs.
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-[54ch] mb-6">
                  Collaborate in online Grand Board and Four-Line rooms, open Local 2-Seat sessions in Table, Links, and Lane modules, compare Benchmark Pairs across all 30 units, or connect a USB controller.
                </p>

                <div className="flex flex-wrap items-center gap-3 mb-5">
                  <button
                    type="button"
                    onClick={() => onLaunchModule(featuredModule.id, false)}
                    className="px-6 py-3 min-h-[44px] studio-accent-btn text-sm font-bold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Open {featuredModule.title}</span>
                  </button>
                  <a
                    href="#hub-rooms"
                    className="px-5 py-3 min-h-[44px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-200 text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Users className="w-4 h-4 studio-accent-text" aria-hidden="true" />
                    <span>Rooms Directory</span>
                  </a>
                </div>

                {/* Live Compact Vault Profile Card */}
                {(() => {
                  const banner = getStudioBannerById(progression.selectedBannerId);
                  const titleMeta = getStudioTitleById(progression.selectedTitleId);
                  const checkIn = getNextCheckInReward(progression);
                  const mult = getPlayStreakMultiplier(progression.checkInStreak);
                  return (
                    <div
                      data-testid="hub-hero-vault-card"
                      className="rounded-xl border border-slate-300/30 dark:border-white/15 p-3.5 flex flex-wrap items-center justify-between gap-3 text-white shadow-sm max-w-[540px]"
                      style={{ backgroundImage: banner.gradientCss }}
                    >
                      <button
                        type="button"
                        onClick={() => setVaultOpen(true)}
                        className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                      >
                        <StudioAvatar
                          avatarId={progression.selectedAvatarId}
                          frameId={progression.selectedFrameId}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="text-xs font-bold truncate group-hover:underline"
                              style={{ color: titleMeta.toneHex }}
                            >
                              {titleMeta.label}
                            </span>
                            <span className="text-[10px] font-mono text-white/60 truncate">
                              · {banner.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-200/85 font-mono mt-0.5 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Flame className="w-3 h-3 text-amber-400" aria-hidden="true" />
                              {progression.checkInStreak > 0 ? `Day ${progression.checkInStreak}` : 'Day 0'} ·{' '}
                              {mult.toFixed(2).replace(/\.?0+$/, '')}×
                            </span>
                            <span className="text-white/30">·</span>
                            <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                              <Coins className="w-3 h-3 text-amber-400" aria-hidden="true" />
                              {progression.coins.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </button>

                      {!checkIn.alreadyClaimed ? (
                        <button
                          type="button"
                          data-testid="hub-checkin-claim-btn"
                          onClick={() => {
                            const res = claimDailyCheckInBonus(progression);
                            if (!res.claimed) return;
                            saveProgression(res.nextState);
                            soundEngine.play('pickup');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#04140e] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <Gift className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Claim +{checkIn.coinsReward}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setVaultOpen(true)}
                          className="px-3 py-1.5 rounded-lg bg-black/35 hover:bg-black/50 border border-white/15 text-[11px] font-semibold text-white shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>Open Vault</span>
                          {getClaimableCollectionCount(progression) > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-emerald-400 text-[#04140e] text-[10px] font-mono font-bold tabular-nums">
                              +{getClaimableCollectionCount(progression)}
                            </span>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-slate-200 dark:border-white/10 bg-[#131822] min-h-[240px] sm:min-h-[300px] relative shadow-sm">
                <ResilientArtwork
                  src={HERO_STUDIO_IMAGE}
                  alt="Studio Hub featured collection artwork"
                  moduleId={featuredModule.id}
                  className="w-full h-full lg:h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0A0D13]/90 via-[#0A0D13]/20 to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between gap-4">
                  <div>
                    <div className="text-xs text-amber-400 font-medium">Full Suite Ready</div>
                    <div className="text-sm sm:text-base font-bold text-white">
                      Action · Kinetic · Puzzle · Strategy · Racing
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLaunchModule('grand-chess', false)}
                    className="px-3.5 py-2 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/20 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open Grand Board
                  </button>
                </div>
              </div>
            </div>

            {/* 5-Column Summary Strip */}
            {(() => {
              const mastery = getStudioMasterySummary(records);
              return (
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 mt-8">
                  <div className="bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl px-4 py-3.5 shadow-2xs">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Modules Available</div>
                    <div className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {MODULES_CATALOG.length}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl px-4 py-3.5 shadow-2xs">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Total Sessions</div>
                    <div className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {totalRuns.toLocaleString()}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl px-4 py-3.5 shadow-2xs">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Total Clears</div>
                    <div className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {totalClears.toLocaleString()}
                    </div>
                  </div>
                  <div
                    data-testid="hub-kpi-mastery"
                    className="bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl px-4 py-3.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
                      <span>Suite Mastery</span>
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                        {mastery.masteredPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden mb-1.5">
                      <div
                        className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all"
                        style={{ width: `${Math.min(100, Math.max(2, mastery.masteredPct))}%` }}
                      />
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {mastery.apex}A · {mastery.gold}G · {mastery.silver}S · {mastery.bronze}B
                    </div>
                  </div>
                  <div className="col-span-2 lg:col-span-1 bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl px-4 py-3.5 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Cloud Sync</div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {user ? sanitizeOperatorName(user) : 'Local Browser'}
                      </div>
                    </div>
                    {!user && (
                      <button
                        type="button"
                        onClick={() => void onSignIn()}
                        className="px-2.5 py-1.5 studio-accent-btn text-xs font-bold rounded-md shrink-0 cursor-pointer"
                      >
                        Sync
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* Daily Brief, Unlockable Themes & Milestones */}
        <section
          id="hub-progression"
          className="scroll-mt-20 border-b border-slate-200 dark:border-white/10 bg-[#EAEFF6]/65 dark:bg-[#0D1119]"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-9 sm:py-11">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-semibold studio-accent-text mb-1 tabular-nums">
                  Tier {tierInfo.level} · {tierInfo.title} · {progression.xp.toLocaleString()} pts
                  {tierInfo.nextLevelXp ? ` (Next tier at ${tierInfo.nextLevelXp.toLocaleString()} pts)` : ''}
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Daily Brief &amp; Themes
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <span className="px-3 py-2 min-h-[40px] bg-amber-500/10 border border-amber-400/30 text-amber-700 dark:text-amber-300 text-xs font-mono font-semibold rounded-lg inline-flex items-center gap-1.5 tabular-nums">
                  <Coins className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
                  <span>
                    3/3 Bundle: +{DAILY_BUNDLE_BONUS_COINS}
                    {progression.dailyBundleClaimedDateKey === progression.dailyDateKey ? ' ✓' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowMilestones((v) => !v)}
                  className="px-4 py-2 min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-100 text-xs font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
                >
                  <Award className="w-4 h-4 studio-accent-text" aria-hidden="true" />
                  <span>
                    Milestones ({progression.unlockedMilestoneIds.length}/{MILESTONES.length})
                  </span>
                </button>
              </div>
            </div>

            {/* 3-Card Daily Brief Strip */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
              {dailyTasks.map((task) => {
                const done = progression.completedDailyIds.includes(task.id);
                return (
                  <div
                    key={task.id}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                      done
                        ? 'bg-emerald-50/80 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-400/30'
                        : 'bg-white border-slate-200 dark:bg-[#131822] dark:border-white/10'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs mb-1.5 tabular-nums">
                        <span className="font-medium text-slate-500 dark:text-slate-400">
                          {task.moduleTitle} · +{task.xpReward} pts
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            done
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'studio-accent-text'
                          }`}
                        >
                          {done ? (
                            <>
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Cleared</span>
                            </>
                          ) : (
                            <>
                              <Target className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Active</span>
                            </>
                          )}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white mb-1">
                        {task.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{task.description}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onLaunchModule(task.moduleId, false)}
                      className={`w-full py-2 px-3 min-h-[38px] text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                        done
                          ? 'bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:bg-[#151A23] dark:border-emerald-400/30 dark:text-emerald-300'
                          : 'studio-accent-btn'
                      }`}
                    >
                      {done ? `Reopen ${task.moduleTitle}` : `Open ${task.moduleTitle}`}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Unlockable Studio Accent Themes & 3D Cabinet Finishes */}
            <div className="rounded-xl bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Palette className="w-4 h-4 studio-accent-text" aria-hidden="true" />
                  <span>Studio Themes &amp; Cabinet Finishes</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Earn points from sessions to unlock accents and 3D wood &amp; metal cabinet finishes
                  </span>
                  <button
                    type="button"
                    onClick={() => setVaultOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25 text-xs font-semibold cursor-pointer"
                  >
                    <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Vault ({progression.coins.toLocaleString()})</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {STUDIO_THEMES.map((theme) => {
                  const unlocked = isThemeUnlocked(theme.id, progression.xp);
                  const active = progression.selectedThemeId === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => onSelectTheme(theme.id)}
                      className={`text-left rounded-lg border px-3 py-2.5 transition-all flex items-center justify-between gap-2 ${
                        active
                          ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-[#1B2230]'
                          : unlocked
                          ? 'border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer'
                          : 'border-slate-200/70 dark:border-white/5 opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="relative flex w-5 h-5 shrink-0">
                          <span
                            className="w-5 h-5 rounded-full border border-black/20"
                            style={{ backgroundColor: theme.cabinetFinish.woodBaseHex }}
                          />
                          <span
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white dark:border-[#131822]"
                            style={{ backgroundColor: theme.accentHex }}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {theme.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            {unlocked
                              ? active
                                ? `Equipped · ${theme.cabinetFinish.label}`
                                : theme.cabinetFinish.label
                              : `${theme.unlockPoints.toLocaleString()} pts`}
                          </div>
                        </div>
                      </div>
                      {active ? (
                        <Check className="w-3.5 h-3.5 studio-accent-text shrink-0" aria-hidden="true" />
                      ) : !unlocked ? (
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Unlockable Studio Modifiers & Stage Packs */}
            <div className="mt-3 rounded-xl bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Sparkles className="w-4 h-4 studio-accent-text" aria-hidden="true" />
                  <span>Studio Modifiers &amp; Stage Packs</span>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Active modifier scales tempo, index &amp; points · Stage Packs unlock at 500–950 pts
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {STUDIO_MODIFIERS.map((mod) => {
                  const unlocked = isModifierUnlocked(mod.id, progression.xp);
                  const active = progression.selectedModifierId === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => onSelectModifier(mod.id)}
                      className={`text-left rounded-lg border px-3 py-2.5 transition-all flex flex-col justify-between gap-1 ${
                        active
                          ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-[#1B2230]'
                          : unlocked
                          ? 'border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer'
                          : 'border-slate-200/70 dark:border-white/5 opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {mod.name}
                        </span>
                        <span className="font-mono text-[10px] font-bold studio-accent-text tabular-nums shrink-0">
                          {active ? 'ON' : unlocked ? mod.badgeLabel : `${mod.unlockPoints}`}
                        </span>
                      </div>
                      <span className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {unlocked ? mod.shortDesc : `Unlock at ${mod.unlockPoints.toLocaleString()} pts`}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/5 space-y-1.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    Master Stage Pack:{' '}
                    <strong className="text-slate-900 dark:text-white">Pulse Dash — Obsidian Rift</strong>
                  </span>
                  <span
                    className={
                      progression.xp >= 500
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {progression.xp >= 500
                      ? 'Unlocked · Open in Pulse Dash'
                      : `Unlocks at 500 pts (${Math.max(0, 500 - progression.xp)} pts away)`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    Master Arena Pack:{' '}
                    <strong className="text-slate-900 dark:text-white">Drift Rink 3D — Apex Arena</strong>
                  </span>
                  <span
                    className={
                      progression.xp >= 650
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {progression.xp >= 650
                      ? 'Unlocked · Dual gold bumpers & +25% index'
                      : `Unlocks at 650 pts (${Math.max(0, 650 - progression.xp)} pts away)`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    Master Track Pack:{' '}
                    <strong className="text-slate-900 dark:text-white">Apex Circuit — Grand Prix Night</strong>
                  </span>
                  <span
                    className={
                      progression.xp >= 750
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {progression.xp >= 750
                      ? 'Unlocked · Floodlit rivals & +25% index'
                      : `Unlocks at 750 pts (${Math.max(0, 750 - progression.xp)} pts away)`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    Master Range Pack:{' '}
                    <strong className="text-slate-900 dark:text-white">Dusk Archery — Night Lantern Range</strong>
                  </span>
                  <span
                    className={
                      progression.xp >= 850
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {progression.xp >= 850
                      ? 'Unlocked · Starlit lanterns & +25% index'
                      : `Unlocks at 850 pts (${Math.max(0, 850 - progression.xp)} pts away)`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    VIP Parlor Finish:{' '}
                    <strong className="text-slate-900 dark:text-white">Billiards &amp; Bowling — VIP Lounge</strong>
                  </span>
                  <span
                    className={
                      progression.xp >= 950
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {progression.xp >= 950
                      ? 'Unlocked · Burgundy felt & gold lanes'
                      : `Unlocks at 950 pts (${Math.max(0, 950 - progression.xp)} pts away)`}
                  </span>
                </div>
              </div>
            </div>

            {/* Expandable Milestones Grid */}
            {showMilestones && (
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {MILESTONES.map((ms) => {
                  const unlocked = unlockedMilestoneSet.has(ms.id);
                  return (
                    <div
                      key={ms.id}
                      className={`rounded-xl border p-3.5 ${
                        unlocked
                          ? 'bg-white border-emerald-300 dark:bg-[#131822] dark:border-emerald-400/35'
                          : 'bg-white/60 border-slate-200 dark:bg-[#131822]/60 dark:border-white/10 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] mb-1 tabular-nums">
                        <span
                          className={`font-semibold ${
                            unlocked ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {unlocked ? 'Unlocked' : 'Locked'}
                        </span>
                        <span className="font-mono font-bold text-slate-500 dark:text-slate-400">
                          +{ms.xpReward} pts
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white mb-0.5">
                        {ms.title}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        {ms.description}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Rooms Directory */}
        <section
          id="hub-rooms"
          className="scroll-mt-20 border-b border-slate-200 dark:border-white/10 bg-white/70 dark:bg-[#0B0F17]"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-9 sm:py-11">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-semibold studio-accent-text mb-1">
                  Online 2-Seat Rooms · Benchmark Pairs · Local 2-Seat
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Rooms Directory
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Open a live room for Grand Board or Four-Line, launch a Benchmark Pair on any of the {MODULES_CATALOG.length} modules, or run Local 2-Seat mode.
                </p>
              </div>

              {user && (
                <button
                  type="button"
                  disabled={directoryBusy}
                  onClick={() => void loadDirectory()}
                  className="px-4 py-2 min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-100 text-xs font-semibold rounded-lg inline-flex items-center gap-2 self-start sm:self-auto cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${directoryBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Refresh Rooms</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Host & Join Controls */}
              <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 p-5 space-y-5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 inline-flex items-center gap-2">
                    <Swords className="w-4 h-4 studio-accent-text" aria-hidden="true" />
                    <span>Open Shared Room</span>
                  </h3>

                  <div className="space-y-3">
                    <div>
                      <label htmlFor="dir-host-module" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Select Module
                      </label>
                      <select
                        id="dir-host-module"
                        value={hostModuleId}
                        onChange={(e) => setHostModuleId(e.target.value as ModuleId)}
                        className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#0D121B] dark:border-white/15 dark:text-white rounded-lg text-xs font-medium focus:outline-none focus:border-amber-500"
                      >
                        {MODULES_CATALOG.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title} ({m.seats})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="dir-host-mode" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Room Mode
                      </label>
                      <select
                        id="dir-host-mode"
                        value={hostMode}
                        onChange={(e) => setHostMode(e.target.value as 'turn_2p' | 'score_duel')}
                        className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-300 text-slate-900 dark:bg-[#0D121B] dark:border-white/15 dark:text-white rounded-lg text-xs font-medium focus:outline-none focus:border-amber-500"
                      >
                        {(hostModuleId === 'grand-chess' || hostModuleId === 'four-line') && (
                          <option value="turn_2p">
                            {hostModuleId === 'grand-chess'
                              ? 'Online 2-Seat Session (Grand Board)'
                              : 'Online 2-Seat Session (Four-Line)'}
                          </option>
                        )}
                        <option value="score_duel">Benchmark Pair (Shareable Link)</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={directoryBusy}
                      onClick={() => void handleHostFromDirectory()}
                      className="w-full py-2.5 px-4 min-h-[42px] studio-accent-btn text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {user ? 'Create Room & Open' : 'Sign in to Open Room'}
                    </button>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 dark:border-white/10">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                    Join by Room Code
                  </h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleJoinFromDirectory(joinRoomInput);
                    }}
                    className="flex items-center gap-2"
                  >
                    <label htmlFor="dir-join-code" className="sr-only">
                      Room Code
                    </label>
                    <input
                      id="dir-join-code"
                      type="text"
                      value={joinRoomInput}
                      onChange={(e) => setJoinRoomInput(e.target.value.toUpperCase())}
                      placeholder="BRD- / LINE- / PAIR-XXXX"
                      className="flex-1 px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#0D121B] dark:border-white/15 dark:text-white dark:placeholder:text-slate-500 rounded-lg text-xs font-mono uppercase focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      disabled={directoryBusy || !joinRoomInput.trim()}
                      className="px-4 py-2 min-h-[40px] bg-slate-900 hover:bg-slate-800 text-white dark:bg-[#1E2532] dark:hover:bg-[#273041] disabled:opacity-45 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Join
                    </button>
                  </form>
                  {directoryError && (
                    <p className="mt-2 text-xs text-rose-600 dark:text-rose-300">{directoryError}</p>
                  )}
                </div>
              </div>

              {/* Active & Waiting Rooms */}
              <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Open &amp; Active Rooms
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {user ? `${directoryRooms.length} room${directoryRooms.length === 1 ? '' : 's'}` : 'Sign in required'}
                  </span>
                </div>

                {!user ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-lg bg-slate-50 dark:bg-[#0D121B] border border-slate-200/80 dark:border-white/10">
                    <Users className="w-8 h-8 text-slate-400 mb-2" aria-hidden="true" />
                    <p className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                      Sign in for Live Shared Rooms &amp; Benchmark Pairs
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mb-4">
                      Open Grand Board or Four-Line rooms with invite links, or pair benchmarks across all {MODULES_CATALOG.length} modules. Local 2-Seat works offline anytime.
                    </p>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void onSignIn()}
                      className="px-4 py-2 min-h-[38px] studio-accent-btn text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{authBusy ? 'Signing in...' : 'Sign in'}</span>
                    </button>
                  </div>
                ) : directoryRooms.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-lg bg-slate-50 dark:bg-[#0D121B] border border-slate-200/80 dark:border-white/10">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                      No open rooms right now
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm">
                      Create a Board, Four-Line, or Benchmark Pair room on the left and copy the invite link to connect.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 overflow-y-auto max-h-[330px] pr-1">
                    {directoryRooms.map((item) => {
                      const moduleMeta = getModuleById(item.moduleId);
                      const inviteUrl = buildRoomInviteUrl(
                        typeof window !== 'undefined' ? window.location.origin : 'https://localhost',
                        item.moduleId,
                        item.roomCode
                      );
                      return (
                        <div
                          key={`${item.kind}:${item.id}`}
                          className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0D121B] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-0.5 tabular-nums">
                              <span className="font-mono font-bold text-slate-900 dark:text-amber-300">
                                {item.roomCode}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{item.modeLabel}</span>
                              <span aria-hidden="true">·</span>
                              <span className="uppercase">{item.status}</span>
                            </div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {moduleMeta?.title ?? item.moduleId}
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                              {item.hostName} vs {item.guestName || 'Open Seat'}
                              {item.resultReason ? ` · ${item.resultReason}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              aria-label={`Copy invite link for room ${item.roomCode}`}
                              onClick={() => {
                                void navigator.clipboard?.writeText(inviteUrl).then(() => {
                                  setCopiedRoomCode(item.roomCode);
                                  window.setTimeout(() => setCopiedRoomCode(null), 1800);
                                });
                              }}
                              className="px-2.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 dark:bg-[#151A23] dark:hover:bg-[#1E2532] dark:border-white/15 dark:text-slate-200 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedRoomCode === item.roomCode ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                              ) : (
                                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{copiedRoomCode === item.roomCode ? 'Copied' : 'Invite'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onLaunchSharedRoom(
                                  item.moduleId,
                                  item.roomCode,
                                  item.kind === 'board'
                                    ? 'board'
                                    : item.modeLabel === 'Live 2-Seat Room'
                                    ? 'turn_2p'
                                    : 'score_duel'
                                )
                              }
                              className="px-3.5 py-2 studio-accent-btn text-xs font-bold rounded-md cursor-pointer"
                            >
                              {item.isMine ? 'Resume' : 'Join'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* All Modules Catalog */}
        <section id="hub-catalog" className="scroll-mt-20 max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <div className="flex flex-col gap-4 pb-6 border-b border-slate-200 dark:border-white/10 mb-8">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-1">
                All Modules
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Select any module to launch full-screen, or navigate with D-Pad / Left Stick and press A.
              </p>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Filter modules by category"
                className="flex items-center gap-1 p-1 bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-lg overflow-x-auto max-w-full"
              >
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setSelectedCategory(cat);
                        setNavActive(false);
                      }}
                      className={`px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'studio-accent-btn'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-white/5'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-none">
                  <label htmlFor="hub-module-search" className="sr-only">
                    Search modules
                  </label>
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="hub-module-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setNavActive(false);
                    }}
                    placeholder="Search modules..."
                    className="w-full sm:w-48 pl-9 pr-8 py-2 min-h-[40px] bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 dark:bg-[#131822] dark:border-white/15 rounded-lg text-xs dark:text-white dark:placeholder:text-slate-500 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <label htmlFor="hub-module-sort" className="sr-only">
                  Sort modules
                </label>
                <select
                  id="hub-module-sort"
                  aria-label="Sort modules"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as 'featured' | 'title' | 'best' | 'runs' | 'recent');
                    setNavActive(false);
                  }}
                  className="px-3 py-2 min-h-[40px] bg-white border border-slate-300 text-slate-800 dark:bg-[#131822] dark:border-white/15 rounded-lg text-xs font-medium dark:text-slate-100 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 cursor-pointer"
                >
                  <option value="featured">Featured</option>
                  <option value="mastery">Mastery Tier</option>
                  <option value="title">Title A–Z</option>
                  <option value="best">Best Index</option>
                  <option value="runs">Most Runs</option>
                  <option value="recent">Recently Opened</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    const pool = filteredModules.length > 0 ? filteredModules : MODULES_CATALOG;
                    const pick = pool[Math.floor(Math.random() * pool.length)];
                    if (pick) {
                      onLaunchModule(pick.id, false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-amber-400/50 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-500/15 dark:border-amber-400/40 dark:text-amber-200 dark:hover:bg-amber-500/25 text-xs font-semibold transition cursor-pointer shrink-0"
                >
                  <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Surprise Me</span>
                </button>
              </div>
            </div>
          </div>

          {recentModules.length > 0 && (
            <div className="mb-8">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recently Played
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {recentModules.length} recent
                </span>
              </div>
              <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
                {recentModules.map((rm) => (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => onLaunchModule(rm.id, false)}
                    className="group shrink-0 w-52 text-left bg-white border border-slate-200 hover:border-amber-500/70 dark:bg-[#131822] dark:border-white/10 dark:hover:border-amber-400/70 rounded-xl overflow-hidden transition-all cursor-pointer"
                  >
                    <div className="aspect-[16/9] w-full overflow-hidden bg-[#0E131D]">
                      <ResilientArtwork
                        src={rm.image}
                        alt={`${rm.title} preview`}
                        moduleId={rm.id}
                        accentHex={rm.accentHex}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                      />
                    </div>
                    <div className="px-3 py-2">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {rm.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {rm.category} · {getBestMetricText(rm.id, records)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {filteredModules.length === 0 ? (
            <div className="bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl px-6 py-14 text-center">
              <p className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                {selectedCategory === 'Favorites' && !searchQuery
                  ? 'No favorite modules saved yet'
                  : `No modules match "${searchQuery}"`}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
                {selectedCategory === 'Favorites' && !searchQuery
                  ? 'Tap the star icon on any module card to pin it to your Favorites.'
                  : `Clear the search or reset the category filter to view all ${MODULES_CATALOG.length} modules.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="px-4 py-2 studio-accent-btn text-xs font-bold rounded-lg cursor-pointer"
              >
                Show All Modules
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredModules.map((mod, idx) => {
                const bestLabel = getBestMetricText(mod.id, records);
                const stat = records[mod.id];
                const runs = stat.runs;
                const mastery = getModuleMasteryTier(stat);
                const isNavFocused = navActive && idx === focusedIndex;
                return (
                  <article
                    key={mod.id}
                    ref={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                    onMouseEnter={() => {
                      setFocusedIndex(idx);
                      if (navActive) setNavActive(false);
                    }}
                    className={`group bg-white border dark:bg-[#131822] rounded-xl overflow-hidden flex flex-col shadow-xs transition-all ${
                      isNavFocused
                        ? 'border-amber-500 ring-2 ring-amber-400/60 dark:border-amber-400'
                        : 'border-slate-200 dark:border-white/10'
                    }`}
                  >
                    <div className="aspect-[16/10] w-full overflow-hidden bg-[#0E131D] relative">
                      <ResilientArtwork
                        src={mod.image}
                        alt={`${mod.title} preview`}
                        moduleId={mod.id}
                        accentHex={mod.accentHex}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                      {mastery.tier !== 'none' && (
                        <div
                          data-testid={`mastery-badge-${mod.id}`}
                          title={mastery.nextHint}
                          className="absolute top-2.5 left-2.5 px-2 py-1 rounded-md bg-[#0A0D13]/85 border border-white/15 inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider"
                          style={{ color: mastery.colorHex }}
                        >
                          <Award className="w-3 h-3" aria-hidden="true" />
                          <span>{mastery.label}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={
                          favoriteSet.has(mod.id)
                            ? `Remove ${mod.title} from Favorites`
                            : `Add ${mod.title} to Favorites`
                        }
                        aria-pressed={favoriteSet.has(mod.id)}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(mod.id);
                        }}
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-lg bg-[#0A0D13]/75 hover:bg-[#0A0D13]/95 border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            favoriteSet.has(mod.id)
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-200'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>

                    <div className="p-5 flex-1 flex flex-col">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5 tabular-nums">
                        <span>{mod.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mod.seats}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{bestLabel}</span>
                      </div>

                      <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mb-1.5">
                        {mod.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5 flex-1">
                        {mod.tagline}
                      </p>

                      <div className="pt-4 border-t border-slate-100 dark:border-white/10 flex items-center justify-between gap-2.5">
                        <button
                          type="button"
                          onClick={() => onLaunchModule(mod.id, false)}
                          className="flex-1 py-2.5 px-4 min-h-[40px] studio-accent-btn text-xs font-bold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                          <span>Open {mod.title}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`${mod.title} benchmarks`}
                          title="Benchmarks"
                          onClick={() => setModalModuleId(mod.id)}
                          className="py-2.5 px-3 min-h-[40px] bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 dark:bg-[#1B2230] dark:hover:bg-[#252E40] dark:border-white/10 dark:text-amber-300 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trophy className="w-3.5 h-3.5 studio-accent-text" aria-hidden="true" />
                          <span>Stats</span>
                        </button>
                      </div>

                      <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {runs} {runs === 1 ? 'session' : 'sessions'} logged
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Global Benchmarks */}
        <section id="hub-benchmarks" className="scroll-mt-20 border-t border-slate-200 bg-[#EAEFF6] dark:border-white/10 dark:bg-[#0E1219] transition-colors">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-12">
            <div className="mb-6">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-1">
                Global Benchmarks
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Compare peak indices and fastest times across all {MODULES_CATALOG.length} modules.
              </p>
            </div>

            <div className="bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl p-4 sm:p-6 shadow-xs">
              <BenchmarksContent
                user={user}
                selectedModuleId={benchmarkModuleId}
                onSelectModuleId={setBenchmarkModuleId}
                onSignIn={onSignIn}
                onSignOut={onSignOut}
                authBusy={authBusy}
                darkTheme={isDark}
              />
            </div>
          </div>
        </section>

        {/* Session Logs Table */}
        <section id="hub-records" className="scroll-mt-20 border-t border-slate-200 dark:border-white/10">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-12">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white mb-1">
                  Session Logs
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {user
                    ? `Synced to ${sanitizeOperatorName(user)} and cached locally.`
                    : 'Stored locally in this browser. Sign in to back up to the cloud.'}
                </p>
              </div>

              {confirmReset ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onResetRecords();
                      setConfirmReset(false);
                    }}
                    className="px-3.5 py-2 min-h-[38px] bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3.5 py-2 min-h-[38px] border border-slate-300 text-slate-700 hover:text-slate-950 dark:border-white/15 dark:text-slate-300 dark:hover:text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="px-3.5 py-2 min-h-[38px] bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 hover:text-slate-950 dark:bg-[#131822] dark:hover:bg-[#1B2230] dark:border-white/15 dark:text-slate-300 dark:hover:text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Logs</span>
                </button>
              )}
            </div>

            <div className="overflow-x-auto bg-white border border-slate-200 dark:bg-[#131822] dark:border-white/10 rounded-xl shadow-xs">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4">Module</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4 text-right">Best Mark</th>
                    <th className="py-3.5 px-4 text-right">Runs</th>
                    <th className="py-3.5 px-4 text-right">Clears</th>
                    <th className="py-3.5 px-4 text-right">Launch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/8">
                  {MODULES_CATALOG.map((m) => {
                    const r = records[m.id];
                    return (
                      <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{m.title}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{m.category}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {getBestMetricText(m.id, records)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {r.runs}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {r.clears}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onLaunchModule(m.id, false)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-amber-500 text-slate-800 hover:text-[#0A0D13] dark:bg-[#1B2230] dark:hover:bg-amber-500 dark:text-slate-200 dark:hover:text-[#0A0D13] text-xs font-semibold rounded-md transition-colors cursor-pointer"
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      <BenchmarksModal
        open={modalModuleId !== null}
        onClose={() => setModalModuleId(null)}
        user={user}
        initialModuleId={modalModuleId ?? 'pulse-dash'}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        authBusy={authBusy}
      />

      <ControllerModal
        open={controllerModalOpen}
        onClose={() => setControllerModalOpen(false)}
      />

      <StudioVaultModal
        open={vaultOpen}
        progression={progression}
        records={records}
        onClose={() => setVaultOpen(false)}
        onUpdateProgression={() => {}}
      />
    </div>
  );
}
