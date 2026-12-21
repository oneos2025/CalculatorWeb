import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  ArrowLeft,
  Award,
  Check,
  CloudCheck,
  Coins,
  Copy,
  Gamepad2,
  LayoutGrid,
  Link2,
  Lock,
  LogIn,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ModuleMeta } from '../data/modulesCatalog';
import { formatRaceTime } from '../engines/apex-circuit/engine';
import { db } from '../firebase';
import { MusicTheme, soundEngine } from '../utils/audio';
import { sanitizeOperatorName } from '../utils/cloudSync';
import { triggerGamepadRumble, useGamepadStatus } from '../utils/gamepad';
import { resetActiveProgress, subscribeActiveProgress } from '../utils/liveProgress';
import { TIMED_MODULES } from '../utils/metrics';
import {
  getStudioModifierById,
  isModifierUnlocked,
  loadProgression,
  ProgressionUpdateResult,
  saveProgression,
  STUDIO_MODIFIERS,
  StudioModifierId,
  subscribeProgression,
} from '../utils/progression';
import { StudioAvatar } from './StudioAvatar';
import { StudioVaultModal } from './StudioVaultModal';
import { buildRoomInviteUrl, SharedRoomDoc } from '../utils/roomLogic';
import {
  createSharedRoom,
  joinSharedRoom,
  submitBenchmarkPairOutcome,
} from '../utils/roomService';
import { useTouchControlsState } from '../utils/useTouchControls';
import { BenchmarksModal } from './BenchmarksModal';
import { ControllerModal } from './ControllerModal';
import { ModuleCoverArt } from './ModuleCoverArt';
import { ModuleSvgEmblem } from './ModuleSvgEmblem';

export type ShellPhase = 'title' | 'active' | 'paused' | 'complete';

export interface RunOutcome {
  score: number;
  won: boolean;
  timeMs?: number;
  summaryLabel: string;
  metrics: { label: string; value: string }[];
}

interface ModuleShellProps {
  module: ModuleMeta;
  bestValue: number;
  bestLabel?: string;
  initialAutostart?: boolean;
  activePairRoomId?: string | null;
  onAttachPairRoom?: (roomId: string | null) => void;
  user: User | null;
  authBusy: boolean;
  authModalOpen?: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRecordMetric: (
    value: number,
    cleared: boolean,
    timeMs?: number
  ) => { isNewBest: boolean; bestValue: number; progressionUpdate?: ProgressionUpdateResult };
  onExit: () => void;
  onOpenHub?: () => void;
  renderModule: (helpers: {
    phase: ShellPhase;
    runId: number;
    touchControls: boolean;
    onSessionEnd: (outcome: RunOutcome) => void;
  }) => React.ReactNode;
}

function getMusicThemeForCategory(category: ModuleMeta['category']): MusicTheme {
  switch (category) {
    case 'Action':
      return 'action';
    case 'Racing':
      return 'racing';
    case 'Strategy':
    case 'Puzzle':
      return 'strategy';
    default:
      return 'action';
  }
}

export function ModuleShell({
  module,
  bestValue,
  bestLabel,
  initialAutostart = false,
  activePairRoomId = null,
  onAttachPairRoom,
  user,
  authBusy,
  authModalOpen = false,
  onSignIn,
  onSignOut,
  onRecordMetric,
  onExit,
  onOpenHub,
  renderModule,
}: ModuleShellProps) {
  const [phase, setPhase] = useState<ShellPhase>(initialAutostart ? 'active' : 'title');
  const [runId, setRunId] = useState(1);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [musicEnabled, setMusicEnabled] = useState(() => soundEngine.isMusicEnabled());
  const [touchControls, toggleTouchControls] = useTouchControlsState();
  const [outcome, setOutcome] = useState<
    (RunOutcome & { isNewBest: boolean; best: number; progressionUpdate?: ProgressionUpdateResult }) | null
  >(null);
  const [titleImgError, setTitleImgError] = useState(false);
  const [benchmarksOpen, setBenchmarksOpen] = useState(false);
  const [controllerModalOpen, setControllerModalOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [pairPanelOpen, setPairPanelOpen] = useState(Boolean(activePairRoomId));
  const [activePairRoom, setActivePairRoom] = useState<SharedRoomDoc | null>(null);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [pairMessage, setPairMessage] = useState<string | null>(null);
  const [copiedPair, setCopiedPair] = useState<'code' | 'link' | null>(null);
  const gpSummary = useGamepadStatus();
  const [progState, setProgState] = useState(() => loadProgression());
  const activeModifier = isModifierUnlocked(progState.selectedModifierId, progState.xp)
    ? getStudioModifierById(progState.selectedModifierId)
    : STUDIO_MODIFIERS[0];

  useEffect(() => {
    return subscribeProgression((p) => {
      setProgState(p);
    });
  }, []);

  const [liveScore, setLiveScore] = useState(0);
  useEffect(() => {
    resetActiveProgress();
    return subscribeActiveProgress((v) => setLiveScore(v));
  }, [runId, module.id]);

  const handleSelectModifier = (modId: StudioModifierId) => {
    const cur = loadProgression();
    if (!isModifierUnlocked(modId, cur.xp)) return;
    const next = { ...cur, selectedModifierId: modId };
    saveProgression(next);
    setProgState(next);
  };

  const supportsVirtualPad =
    module.id === 'apex-circuit' ||
    module.id === 'iron-orbit' ||
    module.id === 'cinder-leap' ||
    module.id === 'serpent' ||
    module.id === 'pulse-dash' ||
    module.id === 'sky-ace' ||
    module.id === 'dune-rally' ||
    module.id === 'tunnel-rush-3d' ||
    module.id === 'tank-bastion' ||
    module.id === 'alpine-slalom' ||
    module.id === 'harbor-patrol' ||
    module.id === 'mech-arena' ||
    module.id === 'marble-labyrinth' ||
    module.id === 'star-trench';

  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;
  const benchmarksOpenRef = useRef(benchmarksOpen);
  benchmarksOpenRef.current = benchmarksOpen;
  const controllerModalOpenRef = useRef(controllerModalOpen);
  controllerModalOpenRef.current = controllerModalOpen;
  const vaultOpenRef = useRef(vaultOpen);
  vaultOpenRef.current = vaultOpen;
  const authModalOpenRef = useRef(authModalOpen);
  authModalOpenRef.current = authModalOpen;
  const activePairRoomRef = useRef<SharedRoomDoc | null>(activePairRoom);
  activePairRoomRef.current = activePairRoom;

  useEffect(() => {
    if (!activePairRoomId || !user) {
      setActivePairRoom(null);
      return;
    }
    setPairPanelOpen(true);
    let cancelled = false;

    const ref = doc(db, 'multiplayer_rooms', activePairRoomId);
    void joinSharedRoom(activePairRoomId, user).catch((err) => {
      if (!cancelled) {
        const msg = err instanceof Error ? err.message : 'Unable to sync pair room.';
        if (!msg.includes('already has two seats filled')) {
          setPairMessage(msg);
        }
      }
    });

    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          setActivePairRoom(null);
          return;
        }
        const data = snap.data() as SharedRoomDoc;
        if (data.gameId !== module.id) {
          setPairMessage(`Room ${data.roomCode} belongs to ${data.gameId}.`);
          setActivePairRoom(null);
          return;
        }
        setActivePairRoom(data);
        setPairMessage(null);
      },
      () => {
        if (!cancelled) {
          setPairMessage('Unable to subscribe to Benchmark Pair room.');
        }
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [activePairRoomId, user, module.id]);

  useEffect(() => {
    document.body.dataset.state = phase;
    if (phase === 'active') {
      soundEngine.setMusicState(getMusicThemeForCategory(module.category), 0.55);
    } else {
      soundEngine.setMusicState(null);
    }
    return () => {
      delete document.body.dataset.state;
      soundEngine.setMusicState(null);
    };
  }, [phase, module.category]);

  const handleHostPair = useCallback(async () => {
    if (!user) {
      await onSignIn();
      return;
    }
    setPairBusy(true);
    setPairMessage(null);
    try {
      const room = await createSharedRoom({
        moduleId: module.id,
        mode: 'score_duel',
        user,
      });
      setActivePairRoom(room);
      onAttachPairRoom?.(room.roomId);
      setPairPanelOpen(true);
    } catch (err) {
      setPairMessage(err instanceof Error ? err.message : 'Failed to open Benchmark Pair.');
    } finally {
      setPairBusy(false);
    }
  }, [module.id, onAttachPairRoom, onSignIn, user]);

  const handleJoinPair = useCallback(
    async (rawCode: string) => {
      if (!user) {
        await onSignIn();
        return;
      }
      setPairBusy(true);
      setPairMessage(null);
      try {
        const joined = await joinSharedRoom(rawCode, user);
        if (joined.gameId !== module.id || joined.mode !== 'score_duel') {
          setPairMessage(`Room ${joined.roomCode} is for ${joined.gameId}, not ${module.title}.`);
          return;
        }
        setActivePairRoom(joined);
        onAttachPairRoom?.(joined.roomId);
        setPairCodeInput('');
      } catch (err) {
        setPairMessage(err instanceof Error ? err.message : 'Unable to join Benchmark Pair.');
      } finally {
        setPairBusy(false);
      }
    },
    [module.id, module.title, onAttachPairRoom, onSignIn, user]
  );

  const handleCopyPair = useCallback((kind: 'code' | 'link', room: SharedRoomDoc) => {
    const val =
      kind === 'code'
        ? room.roomCode
        : buildRoomInviteUrl(window.location.origin, room.gameId, room.roomCode);
    void navigator.clipboard?.writeText(val).then(() => {
      setCopiedPair(kind);
      window.setTimeout(() => setCopiedPair(null), 1800);
    });
  }, []);

  const startSession = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    soundEngine.play('click');
    setOutcome(null);
    setRunId((r) => r + 1);
    setPhase('active');
  }, []);

  const restartSession = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    soundEngine.play('click');
    setOutcome(null);
    setRunId((r) => r + 1);
    setPhase('active');
  }, []);

  const togglePause = useCallback(() => {
    setPhase((prev) => {
      if (prev === 'active') return 'paused';
      if (prev === 'paused') return 'active';
      return prev;
    });
  }, []);

  const toggleMute = useCallback(() => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  }, []);

  const toggleMusic = useCallback(() => {
    const next = soundEngine.toggleMusic();
    setMusicEnabled(next);
  }, []);

  const handleSessionEnd = useCallback(
    (rawOutcome: RunOutcome) => {
      if (phaseRef.current === 'complete') return;
      const prog = loadProgression();
      const mod = isModifierUnlocked(prog.selectedModifierId, prog.xp)
        ? getStudioModifierById(prog.selectedModifierId)
        : null;
      const applyMod = mod && mod.id !== 'standard' && !rawOutcome.timeMs && rawOutcome.score > 0;
      const finalScore = applyMod ? Math.round(rawOutcome.score * mod.scoreMultiplier) : rawOutcome.score;
      const finalSummary = applyMod
        ? `${rawOutcome.summaryLabel} · ${mod.name} (${mod.badgeLabel})`
        : rawOutcome.summaryLabel;

      const recorded = onRecordMetric(finalScore, rawOutcome.won, rawOutcome.timeMs);
      const pair = activePairRoomRef.current;
      if (
        pair &&
        user &&
        pair.gameId === module.id &&
        pair.mode === 'score_duel' &&
        pair.status !== 'finished'
      ) {
        void submitBenchmarkPairOutcome({
          room: pair,
          user,
          value: finalScore,
          timeMs: rawOutcome.timeMs,
        }).catch(() => {});
      }
      soundEngine.play(rawOutcome.won ? 'win' : 'end');
      triggerGamepadRumble(rawOutcome.won ? 'win' : 'damage');
      setOutcome({
        ...rawOutcome,
        score: finalScore,
        summaryLabel: finalSummary,
        isNewBest: recorded.isNewBest,
        best: recorded.bestValue,
        progressionUpdate: recorded.progressionUpdate,
      });
      setPhase('complete');
    },
    [module.id, onRecordMetric, user]
  );

  // Global keyboard shortcuts for Title -> Open, Pause (Esc / P), Mute (M), Reset (R)
  useEffect(() => {
    const isTypingModuleActive = () => module.id === 'word-vault' && phaseRef.current === 'active';
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (authModalOpenRef.current) return;
      if (controllerModalOpenRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setControllerModalOpen(false);
        }
        return;
      }
      if (vaultOpenRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setVaultOpen(false);
        }
        return;
      }
      if (benchmarksOpenRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setBenchmarksOpen(false);
        }
        return;
      }

      const key = e.key.toLowerCase();

      if (phaseRef.current === 'title' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        startSession();
        return;
      }

      if (e.key === 'Escape' && (phaseRef.current === 'active' || phaseRef.current === 'paused')) {
        e.preventDefault();
        togglePause();
        return;
      }

      if (isTypingModuleActive()) return;

      if (key === 'p' && (phaseRef.current === 'active' || phaseRef.current === 'paused')) {
        e.preventDefault();
        togglePause();
        return;
      }

      if (key === 'm') {
        e.preventDefault();
        toggleMute();
        return;
      }

      if (key === 'r' && (phaseRef.current === 'active' || phaseRef.current === 'paused' || phaseRef.current === 'complete')) {
        e.preventDefault();
        restartSession();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [module.id, startSession, togglePause, toggleMute, restartSession]);

  return (
    <div className="fixed inset-0 bg-[#0A0D13] text-[#F3F4F6] overflow-hidden overscroll-none select-none touch-manipulation">
      {/* Live Module Stage */}
      <div className="absolute inset-0">
        {renderModule({ phase, runId, touchControls, onSessionEnd: handleSessionEnd })}
      </div>

      {/* Top-Right Utility Controls (active during running/paused) */}
      {phase !== 'title' && (
        <div className="fixed inset-0 pointer-events-none z-20">
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Back to Calculator"
              onClick={(e) => {
                e.currentTarget.blur();
                onExit();
              }}
              className="h-10 px-3 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Calculator</span>
            </button>

            {(bestValue > 0 || bestLabel) && (() => {
              const isScored = !TIMED_MODULES.has(module.id) && bestValue > 0;
              const pct = isScored ? Math.min(100, Math.round((liveScore / bestValue) * 100)) : 0;
              const beatPb = isScored && liveScore >= bestValue && liveScore > 0;
              return (
                <div
                  title={
                    isScored
                      ? `Personal best target: ${bestValue.toLocaleString()} (${pct}% reached)`
                      : 'Current personal best target'
                  }
                  className={`relative hidden md:inline-flex h-10 px-3 bg-[#151A23]/92 border rounded-lg text-xs font-medium text-slate-200 items-center gap-1.5 pointer-events-none tabular-nums overflow-hidden ${
                    beatPb ? 'border-emerald-400/50' : 'border-amber-400/25'
                  }`}
                >
                  {isScored && pct > 0 && (
                    <div
                      className={`absolute left-0 bottom-0 h-[3px] transition-all duration-150 ${
                        beatPb ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  )}
                  <Trophy
                    className={`w-3.5 h-3.5 shrink-0 ${beatPb ? 'text-emerald-400' : 'text-amber-400'}`}
                    aria-hidden="true"
                  />
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    {beatPb ? 'New PB' : 'Best'}
                  </span>
                  <span className={`font-mono font-semibold ${beatPb ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {bestLabel ? bestLabel.replace(/^Best\s+/i, '') : bestValue.toLocaleString()}
                  </span>
                </div>
              );
            })()}

            <div
              title={`Coins: ${progState.coins.toLocaleString()}`}
              className="hidden lg:inline-flex h-10 pl-1.5 pr-2.5 bg-[#151A23]/92 border border-white/15 rounded-lg text-xs font-mono font-bold text-amber-300 items-center gap-1.5 pointer-events-none tabular-nums"
            >
              <StudioAvatar
                avatarId={progState.selectedAvatarId}
                frameId={progState.selectedFrameId}
                size="xs"
              />
              <Coins className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>{progState.coins.toLocaleString()}</span>
            </div>

            <button
              type="button"
              tabIndex={-1}
              aria-label="Benchmarks"
              title="Benchmarks"
              onClick={(e) => {
                e.currentTarget.blur();
                setBenchmarksOpen(true);
              }}
              className="w-10 h-10 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-amber-400 inline-flex items-center justify-center cursor-pointer"
            >
              <Trophy className="w-4 h-4" aria-hidden="true" />
            </button>

            {supportsVirtualPad && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={touchControls ? 'Hide Touch Controls' : 'Show Touch Controls'}
                title={touchControls ? 'Hide Touch Controls' : 'Show Touch Controls'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleTouchControls();
                }}
                className="w-10 h-10 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-slate-200 inline-flex items-center justify-center cursor-pointer"
              >
                <Gamepad2
                  className={`w-4 h-4 ${touchControls ? 'text-amber-400' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
              </button>
            )}

            <button
              type="button"
              tabIndex={-1}
              aria-label={musicEnabled ? 'Disable Background Audio' : 'Enable Background Audio'}
              title={musicEnabled ? 'Audio Loop On' : 'Audio Loop Off'}
              onClick={(e) => {
                e.currentTarget.blur();
                toggleMusic();
              }}
              className="w-10 h-10 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-slate-200 inline-flex items-center justify-center cursor-pointer"
            >
              <Music
                className={`w-4 h-4 ${musicEnabled && !muted ? 'studio-accent-text' : 'text-slate-500'}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
              title={muted ? 'Unmute (M)' : 'Mute (M)'}
              onClick={(e) => {
                e.currentTarget.blur();
                toggleMute();
              }}
              className="w-10 h-10 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-slate-200 inline-flex items-center justify-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" /> : <Volume2 className="w-4 h-4 studio-accent-text" aria-hidden="true" />}
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="Reset Session [R]"
              title="Reset (R)"
              onClick={(e) => {
                e.currentTarget.blur();
                restartSession();
              }}
              className="w-10 h-10 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-slate-200 inline-flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={phase === 'paused' ? 'Resume Session [P]' : 'Pause Session [P]'}
              title="Pause (P)"
              onClick={(e) => {
                e.currentTarget.blur();
                togglePause();
              }}
              className="w-10 h-10 bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-slate-200 inline-flex items-center justify-center cursor-pointer"
            >
              {phase === 'paused' ? <Play className="w-4 h-4 text-amber-400" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>

          {activePairRoom && activePairRoom.gameId === module.id && (
            <div className="absolute top-16 right-3 sm:top-16 sm:right-4 bg-[#151A23]/92 border border-amber-400/35 rounded-lg px-3 py-2 text-[11px] max-w-[240px] pointer-events-auto shadow-lg">
              <div className="flex items-center justify-between gap-2 text-amber-300 font-semibold mb-0.5">
                <span className="inline-flex items-center gap-1">
                  <Swords className="w-3 h-3" aria-hidden="true" />
                  <span>{activePairRoom.roomCode}</span>
                </span>
                <span className="text-slate-400 uppercase">{activePairRoom.status}</span>
              </div>
              <div className="text-slate-200 truncate">
                {activePairRoom.hostName || 'Host'} vs {activePairRoom.guestName || 'Open Seat'}
              </div>
              {activePairRoom.status === 'finished' && activePairRoom.resultReason && (
                <div className="text-emerald-300 font-medium mt-0.5 truncate">
                  {activePairRoom.resultReason}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Title Screen Overlay */}
      {phase === 'title' && (
        <div className="fixed inset-0 z-30 flex flex-col justify-between bg-[#0A0D13]">
          <div className="absolute inset-0 pointer-events-none">
            {module.image && !titleImgError ? (
              <img
                src={module.image}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setTitleImgError(true)}
                className="w-full h-full object-cover opacity-55"
              />
            ) : (
              <ModuleCoverArt
                moduleId={module.id}
                accentHex={module.accentHex}
                className="w-full h-full opacity-75"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#0A0D13] via-[#0A0D13]/88 to-[#0A0D13]/35" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A0D13] via-transparent to-[#0A0D13]/70" />
          </div>

          <div className="relative z-10 px-6 sm:px-12 pt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExit}
                className="px-3.5 py-2 min-h-[40px] bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-xs font-medium text-slate-200 inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Back to Calculator</span>
              </button>
              {onOpenHub && (
                <button
                  type="button"
                  onClick={onOpenHub}
                  className="px-3.5 py-2 min-h-[40px] bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Studio Hub</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs text-slate-300 tabular-nums mr-1">
                {bestLabel ?? `Best ${bestValue.toLocaleString()}`}
              </span>

              <button
                type="button"
                onClick={() => setControllerModalOpen(true)}
                className={`px-3 py-2 min-h-[40px] bg-[#151A23]/95 hover:bg-[#1E2532] border rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  gpSummary.connected
                    ? 'border-emerald-400/40 text-emerald-300'
                    : 'border-white/15 text-slate-300'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{gpSummary.connected ? 'Pro Controller' : 'Controller'}</span>
              </button>

              <button
                type="button"
                onClick={() => setBenchmarksOpen(true)}
                className="px-3 py-2 min-h-[40px] bg-[#151A23]/95 hover:bg-[#1E2532] border border-white/15 rounded-lg text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Benchmarks</span>
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => setBenchmarksOpen(true)}
                  className="px-3 py-2 min-h-[40px] bg-[#151A23]/95 hover:bg-[#1E2532] border border-emerald-400/30 rounded-lg text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer max-w-[180px]"
                >
                  <CloudCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{sanitizeOperatorName(user)}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignIn()}
                  className="px-3.5 py-2 min-h-[40px] bg-[#151A23]/95 hover:bg-[#1E2532] border border-amber-400/40 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>{authBusy ? 'Signing in...' : 'Sign in to Sync'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="relative z-10 px-6 sm:px-12 max-w-2xl my-auto">
            <div className="mb-5">
              <ModuleSvgEmblem moduleId={module.id} className="w-16 h-16" />
            </div>
            <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white mb-4 [text-wrap:balance]">
              {module.title}
            </h1>
            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl mb-8">
              {module.description}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={startSession}
                className="px-7 py-3.5 min-h-[48px] studio-accent-btn text-base font-bold rounded-lg transition-colors inline-flex items-center gap-2.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
              >
                <Play className="w-5 h-5 fill-current" aria-hidden="true" />
                <span>Open Module</span>
              </button>

              <button
                type="button"
                onClick={() => setPairPanelOpen((v) => !v)}
                className={`px-5 py-3.5 min-h-[48px] bg-[#151A23]/95 hover:bg-[#1E2532] border rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  activePairRoom
                    ? 'border-amber-400/50 text-amber-300'
                    : 'border-white/20 text-slate-200'
                }`}
              >
                <Swords className="w-4 h-4 text-amber-400" aria-hidden="true" />
                <span>{activePairRoom ? `Room ${activePairRoom.roomCode}` : 'Benchmark Pair'}</span>
              </button>
            </div>

            {pairPanelOpen && (
              <div className="mt-5 p-4 rounded-xl bg-[#111621]/95 border border-white/15 max-w-xl">
                {activePairRoom ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
                        <Swords className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          Benchmark Pair {activePairRoom.roomCode} ·{' '}
                          {activePairRoom.status === 'waiting'
                            ? 'Waiting for Guest'
                            : activePairRoom.status === 'active'
                            ? 'Pair Active'
                            : 'Concluded'}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Detach pair room"
                        onClick={() => {
                          setActivePairRoom(null);
                          onAttachPairRoom?.(null);
                        }}
                        className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Leave</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-[#0A0D13] border border-white/10 rounded-lg p-2.5">
                        <div className="text-slate-400 truncate">{activePairRoom.hostName || 'Host'}</div>
                        <div className="font-mono font-bold text-white mt-0.5 tabular-nums">
                          {activePairRoom.hostSubmitted
                            ? TIMED_MODULES.has(module.id) && activePairRoom.hostTimeMs > 0
                              ? formatRaceTime(activePairRoom.hostTimeMs / 1000)
                              : activePairRoom.hostScore.toLocaleString()
                            : 'Not logged yet'}
                        </div>
                      </div>
                      <div className="bg-[#0A0D13] border border-white/10 rounded-lg p-2.5">
                        <div className="text-slate-400 truncate">
                          {activePairRoom.guestName || 'Open Guest Seat'}
                        </div>
                        <div className="font-mono font-bold text-white mt-0.5 tabular-nums">
                          {activePairRoom.guestSubmitted
                            ? TIMED_MODULES.has(module.id) && activePairRoom.guestTimeMs > 0
                              ? formatRaceTime(activePairRoom.guestTimeMs / 1000)
                              : activePairRoom.guestScore.toLocaleString()
                            : activePairRoom.guestUid
                            ? 'In progress'
                            : 'Share invite link'}
                        </div>
                      </div>
                    </div>

                    {activePairRoom.status === 'finished' && activePairRoom.resultReason && (
                      <div className="text-xs font-semibold text-emerald-300">
                        {activePairRoom.resultReason}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyPair('code', activePairRoom)}
                        className="px-3 py-1.5 bg-[#1B2230] hover:bg-[#252E40] border border-white/15 rounded-md text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedPair === 'code' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedPair === 'code' ? 'Copied Code' : 'Copy Code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyPair('link', activePairRoom)}
                        className="px-3 py-1.5 bg-[#1B2230] hover:bg-[#252E40] border border-white/15 rounded-md text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedPair === 'link' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedPair === 'link' ? 'Copied Invite URL' : 'Copy Invite Link'}</span>
                      </button>
                    </div>
                  </div>
                ) : !user ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-300">
                      Sign in to open or join live Benchmark Pair rooms for {module.title}.
                    </div>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void onSignIn()}
                      className="px-3.5 py-2 studio-accent-btn text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{authBusy ? 'Signing in...' : 'Sign in'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Host or Join a {module.title} Pair Room
                      </span>
                      <button
                        type="button"
                        disabled={pairBusy}
                        onClick={() => void handleHostPair()}
                        className="px-3.5 py-1.5 studio-accent-btn text-xs font-bold rounded-md cursor-pointer disabled:opacity-50"
                      >
                        {pairBusy ? 'Creating...' : 'Open New Pair'}
                      </button>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (pairCodeInput.trim()) void handleJoinPair(pairCodeInput);
                      }}
                      className="flex items-center gap-2"
                    >
                      <label htmlFor="title-pair-code" className="sr-only">
                        Benchmark Pair Room Code
                      </label>
                      <input
                        id="title-pair-code"
                        type="text"
                        value={pairCodeInput}
                        onChange={(e) => setPairCodeInput(e.target.value.toUpperCase())}
                        placeholder="Enter PAIR-XXXX code"
                        className="flex-1 px-3 py-1.5 bg-[#0A0D13] border border-white/15 rounded-md text-xs text-white placeholder:text-slate-500 font-mono uppercase focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="submit"
                        disabled={pairBusy || !pairCodeInput.trim()}
                        className="px-3.5 py-1.5 bg-[#1E2532] hover:bg-[#273041] disabled:opacity-45 text-xs font-semibold text-white rounded-md cursor-pointer"
                      >
                        Join Room
                      </button>
                    </form>
                    {pairMessage && <p className="text-xs text-rose-300">{pairMessage}</p>}
                  </div>
                )}
              </div>
            )}
            {/* Inline Studio Modifier Quick-Switcher */}
            <div className="mt-6 max-w-2xl">
              <div className="text-[11px] font-medium text-slate-400 mb-2">
                Studio Modifier · {activeModifier.shortDesc}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {STUDIO_MODIFIERS.map((mod) => {
                  const unlocked = isModifierUnlocked(mod.id, progState.xp);
                  const active = activeModifier.id === mod.id;
                  const tempoLabel = `${mod.tempoMultiplier.toFixed(2).replace(/\.?0+$/, '')}×`;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      disabled={!unlocked}
                      title={unlocked ? mod.shortDesc : `Unlocks at ${mod.unlockPoints} studio pts`}
                      onClick={() => handleSelectModifier(mod.id)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                        active
                          ? 'bg-amber-400 text-[#0A0D13] border-amber-300 cursor-pointer'
                          : unlocked
                          ? 'bg-[#131924]/90 text-slate-200 border-white/15 hover:border-white/35 cursor-pointer'
                          : 'bg-[#0E131D]/70 text-slate-500 border-white/5 cursor-not-allowed'
                      }`}
                    >
                      {!unlocked && <Lock className="w-3 h-3" aria-hidden="true" />}
                      <span>{mod.name}</span>
                      <span className="font-mono text-[10px] opacity-80">{tempoLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="relative z-10 px-6 sm:px-12 pb-6 text-xs sm:text-sm text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              {module.controlsSummary}
              {activeModifier && activeModifier.id !== 'standard' && (
                <span className="text-amber-300/90 font-medium">
                  {' '}
                  · {activeModifier.name} {activeModifier.tempoMultiplier.toFixed(2).replace(/\.?0+$/, '')}× tempo
                </span>
              )}
            </span>
            {gpSummary.connected && (
              <span className="text-emerald-300 font-medium">
                {gpSummary.isSwitchPro ? 'Switch Pro USB Active' : 'USB Controller Active'} · A Open · + Pause
              </span>
            )}
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {phase === 'paused' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-modal-title"
          className="fixed inset-0 z-40 bg-[#07090E]/80 flex items-center justify-center p-6"
        >
          <div className="w-full max-w-sm bg-[#151A23] border border-white/15 rounded-xl p-7 shadow-2xl">
            <p className="text-xs font-medium text-amber-400 mb-1">{module.title}</p>
            <h2 id="pause-modal-title" className="font-display text-2xl font-bold text-white mb-2">
              Paused
            </h2>
            <p className="text-xs text-slate-400 mb-4">{module.controlsSummary}</p>

            {/* In-Pause Modifier Quick-Switcher */}
            <div className="mb-5 pt-3 border-t border-white/10">
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                <span>Modifier</span>
                <span className="text-amber-300 font-medium">
                  {activeModifier.name} · {activeModifier.tempoMultiplier.toFixed(2).replace(/\.?0+$/, '')}× tempo
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_MODIFIERS.map((mod) => {
                  const unlocked = isModifierUnlocked(mod.id, progState.xp);
                  const active = activeModifier.id === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => handleSelectModifier(mod.id)}
                      className={`px-2 py-1.5 rounded-md text-[11px] font-semibold border transition-colors inline-flex items-center justify-center gap-1 truncate ${
                        active
                          ? 'bg-amber-400 text-[#0A0D13] border-amber-300 cursor-pointer'
                          : unlocked
                          ? 'bg-[#1E2532] text-slate-200 border-white/10 hover:border-white/30 cursor-pointer'
                          : 'bg-[#10151F] text-slate-500 border-white/5 cursor-not-allowed'
                      }`}
                    >
                      {!unlocked && <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />}
                      <span className="truncate">{mod.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={togglePause}
                className="w-full py-3 px-4 min-h-[44px] studio-accent-btn text-sm font-bold rounded-lg transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={restartSession}
                className="w-full py-3 px-4 min-h-[44px] bg-[#1E2532] hover:bg-[#273041] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Reset Run
              </button>
              <button
                type="button"
                data-testid="pause-vault-btn"
                onClick={() => setVaultOpen(true)}
                className="w-full py-3 px-4 min-h-[44px] bg-[#1E2532] hover:bg-[#273041] border border-amber-400/35 text-amber-200 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-400" aria-hidden="true" />
                <span>Studio Vault · {progState.coins.toLocaleString()} coins</span>
              </button>
              <button
                type="button"
                onClick={() => setBenchmarksOpen(true)}
                className="w-full py-3 px-4 min-h-[44px] bg-[#1E2532] hover:bg-[#273041] text-amber-300 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trophy className="w-4 h-4" aria-hidden="true" />
                <span>Benchmarks &amp; Account</span>
              </button>
              <button
                type="button"
                onClick={() => setControllerModalOpen(true)}
                className="w-full py-3 px-4 min-h-[44px] bg-[#1E2532] hover:bg-[#273041] text-slate-200 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Controller Mapping</span>
              </button>
              {onOpenHub && (
                <button
                  type="button"
                  onClick={onOpenHub}
                  className="w-full py-3 px-4 min-h-[44px] bg-[#1E2532] hover:bg-[#273041] text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LayoutGrid className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <span>Studio Hub</span>
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="w-full py-3 px-4 min-h-[44px] border border-white/15 hover:border-white/30 text-slate-300 hover:text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
              >
                Back to Calculator
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Session Complete Modal */}
      {phase === 'complete' && outcome && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="outcome-modal-title"
          className="fixed inset-0 z-40 bg-[#07090E]/85 flex items-center justify-center p-6"
        >
          <div className="w-full max-w-md bg-[#151A23] border border-white/15 rounded-xl p-7 shadow-2xl">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-xs font-medium text-amber-400">{module.title}</p>
              {outcome.isNewBest && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                  New Best
                </span>
              )}
            </div>
            <h2 id="outcome-modal-title" className="font-display text-3xl font-bold text-white mb-1">
              {outcome.won ? 'Objective Cleared' : 'Session Complete'}
            </h2>
            <p className="text-sm text-slate-400 mb-5">{outcome.summaryLabel}</p>

            <div className="grid grid-cols-3 gap-3 mb-4">
              {outcome.metrics.slice(0, 3).map((m) => (
                <div key={m.label} className="bg-[#0E1219] border border-white/10 rounded-lg p-3">
                  <div className="text-[11px] text-slate-400 mb-1">{m.label}</div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums truncate">
                    {m.value}
                  </div>
                </div>
              ))}
            </div>

            {outcome.progressionUpdate && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#0E1219] border border-white/10 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                    <Award className="w-3.5 h-3.5 studio-accent-text shrink-0" aria-hidden="true" />
                    <span>Studio Progress</span>
                  </span>
                  <span className="font-mono font-bold studio-accent-text tabular-nums">
                    +{outcome.progressionUpdate.xpGained} pts · Total {outcome.progressionUpdate.nextState.xp}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-white/10">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                    <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>
                      Vault Coins
                      {outcome.progressionUpdate.streakMultiplier > 1
                        ? ` (${outcome.progressionUpdate.streakMultiplier.toFixed(2).replace(/\.?0+$/, '')}× streak)`
                        : ''}
                    </span>
                  </span>
                  <span className="font-mono font-bold text-amber-300 tabular-nums">
                    +{outcome.progressionUpdate.coinsGained} coins · Balance {outcome.progressionUpdate.nextState.coins.toLocaleString()}
                  </span>
                </div>
                {(outcome.progressionUpdate.dailyBundleBonusCoins > 0 ||
                  outcome.progressionUpdate.newlyCompletedTasks.length > 0 ||
                  outcome.progressionUpdate.newlyUnlockedMilestones.length > 0 ||
                  outcome.progressionUpdate.newlyUnlockedThemes.length > 0) && (
                  <div className="mt-1.5 pt-1.5 border-t border-white/10 space-y-1 text-[11px] text-emerald-300">
                    {outcome.progressionUpdate.dailyBundleBonusCoins > 0 && (
                      <div className="font-semibold text-amber-300">
                        Daily Brief 3/3 Bundle: +{outcome.progressionUpdate.dailyBundleBonusCoins} bonus coins!
                      </div>
                    )}
                    {outcome.progressionUpdate.newlyCompletedTasks.map((ch) => (
                      <div key={ch.id}>Daily Brief Clear: {ch.title} (+{ch.xpReward} pts)</div>
                    ))}
                    {outcome.progressionUpdate.newlyUnlockedMilestones.map((ach) => (
                      <div key={ach.id}>Milestone Unlocked: {ach.title} (+{ach.xpReward} pts)</div>
                    ))}
                    {outcome.progressionUpdate.newlyUnlockedThemes.map((th) => (
                      <div key={th.id}>Theme Unlocked: {th.name}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activePairRoom && activePairRoom.gameId === module.id && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#0E1219] border border-amber-400/30 text-xs">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                    <Swords className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Benchmark Pair {activePairRoom.roomCode}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 uppercase">
                    {activePairRoom.status}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-slate-200 tabular-nums">
                  <span>
                    {activePairRoom.hostName || 'Host'}:{' '}
                    <strong className="font-mono">
                      {activePairRoom.hostSubmitted
                        ? TIMED_MODULES.has(module.id) && activePairRoom.hostTimeMs > 0
                          ? formatRaceTime(activePairRoom.hostTimeMs / 1000)
                          : activePairRoom.hostScore.toLocaleString()
                        : 'Pending'}
                    </strong>
                  </span>
                  <span>
                    {activePairRoom.guestName || 'Guest'}:{' '}
                    <strong className="font-mono">
                      {activePairRoom.guestSubmitted
                        ? TIMED_MODULES.has(module.id) && activePairRoom.guestTimeMs > 0
                          ? formatRaceTime(activePairRoom.guestTimeMs / 1000)
                          : activePairRoom.guestScore.toLocaleString()
                        : 'Pending'}
                    </strong>
                  </span>
                </div>
                {activePairRoom.status === 'finished' && activePairRoom.resultReason ? (
                  <div className="mt-1 text-emerald-300 font-semibold">
                    {activePairRoom.resultReason}
                  </div>
                ) : (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      Share link so another member can compare results.
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyPair('link', activePairRoom)}
                      className="px-2.5 py-1 bg-[#1B2230] hover:bg-[#252E40] rounded text-[11px] font-semibold text-amber-300 cursor-pointer shrink-0"
                    >
                      {copiedPair === 'link' ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {user ? (
              <div className="mb-5 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between text-xs text-emerald-300">
                <span className="inline-flex items-center gap-1.5">
                  <CloudCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Synced to {sanitizeOperatorName(user)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setBenchmarksOpen(true)}
                  className="font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer"
                >
                  Benchmarks
                </button>
              </div>
            ) : (
              <div className="mb-5 px-3 py-2.5 rounded-lg bg-[#0E1219] border border-amber-400/30 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-300">
                  Sign in to save progress &amp; log benchmarks
                </span>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignIn()}
                  className="px-3 py-1.5 studio-accent-btn text-xs font-bold rounded-md inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <LogIn className="w-3 h-3" aria-hidden="true" />
                  <span>{authBusy ? '...' : 'Sign in'}</span>
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                data-start="true"
                onClick={startSession}
                className="flex-1 py-3 px-4 min-h-[44px] studio-accent-btn text-sm font-bold rounded-lg transition-colors cursor-pointer"
              >
                Run Again
              </button>
              <button
                type="button"
                onClick={() => setBenchmarksOpen(true)}
                className="py-3 px-4 min-h-[44px] bg-[#1E2532] hover:bg-[#273041] text-amber-300 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trophy className="w-4 h-4" aria-hidden="true" />
                <span>Benchmarks</span>
              </button>
              <button
                type="button"
                onClick={onExit}
                className="flex-1 py-3 px-4 min-h-[44px] border border-white/15 hover:border-white/30 text-slate-200 hover:text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Back to Calculator
              </button>
            </div>
          </div>
        </div>
      )}

      <BenchmarksModal
        open={benchmarksOpen}
        onClose={() => setBenchmarksOpen(false)}
        user={user}
        initialModuleId={module.id}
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
        progression={progState}
        onClose={() => setVaultOpen(false)}
        onUpdateProgression={(next) => setProgState(next)}
      />
    </div>
  );
}
