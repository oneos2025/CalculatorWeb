import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { AuthModal } from './components/AuthModal';
import { CalculatorView } from './components/CalculatorView';
import { ModuleShell, RunOutcome, ShellPhase } from './components/ModuleShell';
import { QuickSwitcherModal } from './components/QuickSwitcherModal';
import { ApexCircuitCanvas } from './components/modules/ApexCircuitCanvas';
import { BubbleShooterCanvas } from './components/modules/BubbleShooterCanvas';
import { CinderLeapCanvas } from './components/modules/CinderLeapCanvas';
import { FourLineBoard } from './components/modules/FourLineBoard';
import { GrandChessBoard } from './components/modules/GrandChessBoard';
import { IronOrbitCanvas } from './components/modules/IronOrbitCanvas';
import { PulseDashCanvas } from './components/modules/PulseDashCanvas';
import { SerpentCanvas } from './components/modules/SerpentCanvas';
import { TilesmithBoard } from './components/modules/TilesmithBoard';
import { WordVaultBoard } from './components/modules/WordVaultBoard';
import { StudioHubView } from './components/StudioHubView';
import { getModuleById, MODULES_CATALOG } from './data/modulesCatalog';
import { formatRaceTime } from './engines/apex-circuit/engine';
import { auth } from './firebase';
import {
  resetUserCloudProgress,
  signOutAccount,
  syncModuleOutcomeToCloud,
  syncUserProgressOnLogin,
} from './utils/cloudSync';
import { retainGamepadBridge } from './utils/gamepad';
import {
  HubPrefs,
  loadHubPrefs,
  recordRecentModule,
  saveHubPrefs,
  toggleFavorite,
} from './utils/hubPrefs';
import {
  clearModuleRecords,
  loadModuleRecords,
  ModuleId,
  ModuleRecords,
  recordModuleOutcome,
  saveModuleRecords,
  TIMED_MODULES,
} from './utils/metrics';
import {
  applyStudioAccentTheme,
  evaluateProgressionRun,
  isModifierUnlocked,
  isThemeUnlocked,
  loadProgression,
  ProgressionState,
  ProgressionUpdateResult,
  saveProgression,
  subscribeProgression,
  StudioModifierId,
  StudioThemeId,
} from './utils/progression';
import { parseInviteParams } from './utils/roomLogic';
import { inspectRoomByCode } from './utils/roomService';

const SkyAce3D = lazy(() => import('./components/modules/SkyAce3D').then((m) => ({ default: m.SkyAce3D })));
const DuneRally3D = lazy(() => import('./components/modules/DuneRally3D').then((m) => ({ default: m.DuneRally3D })));
const VortexCore3D = lazy(() => import('./components/modules/VortexCore3D').then((m) => ({ default: m.VortexCore3D })));
const BastionArmor3D = lazy(() => import('./components/modules/BastionArmor3D').then((m) => ({ default: m.BastionArmor3D })));
const CitadelSiege3D = lazy(() => import('./components/modules/CitadelSiege3D').then((m) => ({ default: m.CitadelSiege3D })));
const FairwayLinks3D = lazy(() => import('./components/modules/FairwayLinks3D').then((m) => ({ default: m.FairwayLinks3D })));
const BilliardsClub3D = lazy(() => import('./components/modules/BilliardsClub3D').then((m) => ({ default: m.BilliardsClub3D })));
const BowlingAlley3D = lazy(() => import('./components/modules/BowlingAlley3D').then((m) => ({ default: m.BowlingAlley3D })));
const GlacierDownhill3D = lazy(() => import('./components/modules/GlacierDownhill3D').then((m) => ({ default: m.GlacierDownhill3D })));
const CrimsonWake3D = lazy(() => import('./components/modules/CrimsonWake3D').then((m) => ({ default: m.CrimsonWake3D })));
const MechArena3D = lazy(() => import('./components/modules/MechArena3D').then((m) => ({ default: m.MechArena3D })));
const HexaStack3D = lazy(() => import('./components/modules/HexaStack3D').then((m) => ({ default: m.HexaStack3D })));
const ChronoMarble3D = lazy(() => import('./components/modules/ChronoMarble3D').then((m) => ({ default: m.ChronoMarble3D })));
const NovaTrench3D = lazy(() => import('./components/modules/NovaTrench3D').then((m) => ({ default: m.NovaTrench3D })));
const SolarisTable3D = lazy(() => import('./components/modules/SolarisTable3D').then((m) => ({ default: m.SolarisTable3D })));
const StrataBreaker3D = lazy(() => import('./components/modules/StrataBreaker3D').then((m) => ({ default: m.StrataBreaker3D })));
const AetherRelay3D = lazy(() => import('./components/modules/AetherRelay3D').then((m) => ({ default: m.AetherRelay3D })));
const DriftRink3D = lazy(() => import('./components/modules/DriftRink3D').then((m) => ({ default: m.DriftRink3D })));
const DuskArchery3D = lazy(() => import('./components/modules/DuskArchery3D').then((m) => ({ default: m.DuskArchery3D })));
const AbyssalTrench3D = lazy(() => import('./components/modules/AbyssalTrench3D').then((m) => ({ default: m.AbyssalTrench3D })));

interface ActiveSession {
  moduleId: ModuleId;
  autostart: boolean;
  roomCode?: string | null;
  pairRoomId?: string | null;
}

function getInitialSessionFromUrl(): ActiveSession | null {
  if (typeof window === 'undefined') return null;
  const { moduleId, roomCode, autostart } = parseInviteParams(window.location.search);
  const matched = getModuleById(moduleId);
  if (matched) {
    const isTurnInvite =
      Boolean(roomCode) &&
      !roomCode!.startsWith('PAIR-') &&
      (matched.id === 'grand-chess' || matched.id === 'four-line');
    return {
      moduleId: matched.id,
      autostart: autostart || isTurnInvite,
      roomCode: isTurnInvite ? roomCode : null,
      pairRoomId: roomCode && !isTurnInvite ? roomCode : null,
    };
  }
  if (autostart) {
    return { moduleId: MODULES_CATALOG[0].id, autostart: true };
  }
  return null;
}

export default function App() {
  const [records, setRecords] = useState<ModuleRecords>(() => loadModuleRecords());
  const [progression, setProgression] = useState<ProgressionState>(() => loadProgression());
  const [hubPrefs, setHubPrefs] = useState<HubPrefs>(() => loadHubPrefs());
  const [session, setSession] = useState<ActiveSession | null>(() => getInitialSessionFromUrl());
  const [hubOpen, setHubOpen] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authBusy, setAuthBusy] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSwitcherOpen((prev) => !prev);
      }
    };
    const onOpenEvent = () => setQuickSwitcherOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('studio:quick-switcher', onOpenEvent);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('studio:quick-switcher', onOpenEvent);
    };
  }, []);

  useEffect(() => {
    applyStudioAccentTheme(progression.selectedThemeId);
  }, [progression.selectedThemeId]);

  useEffect(() => {
    return subscribeProgression((next) => {
      setProgression(next);
    });
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        void syncUserProgressOnLogin(nextUser, loadModuleRecords())
          .then((merged) => {
            saveModuleRecords(merged);
            setRecords(merged);
          })
          .catch(() => {
            // Keep local records if sync encounters a transient failure
          });
      }
    });
    const releaseController = retainGamepadBridge();
    return () => {
      unsubAuth();
      releaseController();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const { moduleId, roomCode } = parseInviteParams(window.location.search);
    if (!roomCode || moduleId) return;
    let cancelled = false;
    void inspectRoomByCode(roomCode).then((found) => {
      if (cancelled || !found) return;
      const isTurnInvite =
        found.kind === 'board' ||
        (found.moduleId === 'four-line' && found.roomCode.startsWith('LINE-'));
      setSession({
        moduleId: found.moduleId,
        autostart: isTurnInvite,
        roomCode: isTurnInvite ? found.roomCode : null,
        pairRoomId: isTurnInvite ? null : found.roomCode,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenSignIn = useCallback(async () => {
    setAuthModalOpen(true);
  }, []);

  const handleAuthenticated = useCallback(async (signedInUser: User) => {
    setUser(signedInUser);
    try {
      const merged = await syncUserProgressOnLogin(signedInUser, loadModuleRecords());
      saveModuleRecords(merged);
      setRecords(merged);
    } catch {
      // Keep local records if sync encounters a transient failure
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutAccount();
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleLaunchModule = useCallback((moduleId: ModuleId, autostart = false) => {
    setHubPrefs((prev) => {
      const next = recordRecentModule(prev, moduleId);
      saveHubPrefs(next);
      return next;
    });
    setSession({ moduleId, autostart, roomCode: null, pairRoomId: null });
  }, []);

  const handleToggleFavorite = useCallback((moduleId: ModuleId) => {
    setHubPrefs((prev) => {
      const next = toggleFavorite(prev, moduleId);
      saveHubPrefs(next);
      return next;
    });
  }, []);

  const handleLaunchSharedRoom = useCallback(
    (moduleId: ModuleId, roomCode: string, mode: 'board' | 'turn_2p' | 'score_duel') => {
      setHubPrefs((prev) => {
        const next = recordRecentModule(prev, moduleId);
        saveHubPrefs(next);
        return next;
      });
      if (mode === 'board' || mode === 'turn_2p') {
        setSession({ moduleId, autostart: true, roomCode, pairRoomId: null });
      } else {
        setSession({ moduleId, autostart: false, roomCode: null, pairRoomId: roomCode });
      }
    },
    []
  );

  const handleOpenStudioHub = useCallback(() => {
    setSession(null);
    setHubOpen(true);
  }, []);

  const handleExitToCalculator = useCallback(() => {
    setSession(null);
    setHubOpen(false);
  }, []);

  const handleResetRecords = useCallback(() => {
    setRecords(clearModuleRecords());
    if (auth.currentUser) {
      void resetUserCloudProgress(auth.currentUser).catch(() => {});
    }
  }, []);

  const handleSelectStudioTheme = useCallback((themeId: StudioThemeId) => {
    setProgression((prev) => {
      if (!isThemeUnlocked(themeId, prev.xp)) return prev;
      const next: ProgressionState = { ...prev, selectedThemeId: themeId };
      saveProgression(next);
      return next;
    });
  }, []);

  const handleSelectStudioModifier = useCallback((modifierId: StudioModifierId) => {
    setProgression((prev) => {
      if (!isModifierUnlocked(modifierId, prev.xp)) return prev;
      const next: ProgressionState = { ...prev, selectedModifierId: modifierId };
      saveProgression(next);
      return next;
    });
  }, []);

  const handleRecordMetric = useCallback(
    (
      moduleId: ModuleId,
      value: number,
      cleared: boolean,
      timeMs?: number
    ): { isNewBest: boolean; bestValue: number; progressionUpdate: ProgressionUpdateResult } => {
      const { records: updated, isNewBest } = recordModuleOutcome(moduleId, value, cleared, timeMs);
      setRecords(updated);
      const currentProg = loadProgression();
      const progressionUpdate = evaluateProgressionRun(currentProg, updated, {
        moduleId,
        value,
        cleared,
      });
      saveProgression(progressionUpdate.nextState);
      setProgression(progressionUpdate.nextState);
      if (auth.currentUser) {
        void syncModuleOutcomeToCloud(auth.currentUser, moduleId, updated).catch(() => {});
      }
      return {
        isNewBest,
        bestValue: updated[moduleId].bestValue,
        progressionUpdate,
      };
    },
    []
  );

  const activeModule = session ? getModuleById(session.moduleId) ?? MODULES_CATALOG[0] : null;
  const activeRecord = activeModule ? records[activeModule.id] : null;
  const bestValue = activeRecord ? activeRecord.bestValue : 0;
  const bestLabel =
    activeModule && TIMED_MODULES.has(activeModule.id) && activeRecord
      ? activeRecord.bestTimeMs
        ? `Best ${formatRaceTime(activeRecord.bestTimeMs / 1000)}`
        : 'No Time'
      : undefined;

  return (
    <>
      {session && activeModule ? (
        <ModuleShell
          module={activeModule}
          bestValue={bestValue}
          bestLabel={bestLabel}
          initialAutostart={session.autostart}
          activePairRoomId={session.pairRoomId ?? null}
          onAttachPairRoom={(roomId) =>
            setSession((prev) => (prev ? { ...prev, pairRoomId: roomId } : prev))
          }
          user={user}
          authBusy={authBusy}
          authModalOpen={authModalOpen}
          onSignIn={handleOpenSignIn}
          onSignOut={handleSignOut}
          onRecordMetric={(value, cleared, timeMs) => handleRecordMetric(activeModule.id, value, cleared, timeMs)}
          onExit={handleExitToCalculator}
          onOpenHub={handleOpenStudioHub}
          renderModule={({
            phase,
            runId,
            touchControls,
            onSessionEnd,
          }: {
            phase: ShellPhase;
            runId: number;
            touchControls: boolean;
            onSessionEnd: (outcome: RunOutcome) => void;
          }) => {
            const lazyFallback = (
              <div className="w-full h-full flex items-center justify-center bg-[#0A0D13] text-xs font-medium text-slate-400">
                Loading 3D engine...
              </div>
            );
            switch (activeModule.id) {
              case 'iron-orbit':
                return <IronOrbitCanvas phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />;
              case 'cinder-leap':
                return <CinderLeapCanvas phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />;
              case 'tilesmith':
                return (
                  <TilesmithBoard
                    phase={phase}
                    runId={runId}
                    bestScore={bestValue}
                    onSessionEnd={onSessionEnd}
                  />
                );
              case 'four-line':
                return (
                  <FourLineBoard
                    phase={phase}
                    runId={runId}
                    initialRoomCode={session.roomCode}
                    onSessionEnd={onSessionEnd}
                    onRequestSignIn={handleOpenSignIn}
                  />
                );
              case 'apex-circuit':
                return <ApexCircuitCanvas phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />;
              case 'prism-pop':
                return <BubbleShooterCanvas phase={phase} runId={runId} onSessionEnd={onSessionEnd} />;
              case 'serpent':
                return <SerpentCanvas phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />;
              case 'word-vault':
                return <WordVaultBoard phase={phase} runId={runId} onSessionEnd={onSessionEnd} />;
              case 'pulse-dash':
                return <PulseDashCanvas phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />;
              case 'grand-chess':
                return (
                  <GrandChessBoard
                    phase={phase}
                    runId={runId}
                    initialRoomCode={session.roomCode}
                    onSessionEnd={onSessionEnd}
                    onRequestSignIn={handleOpenSignIn}
                  />
                );
              case 'sky-ace':
                return (
                  <Suspense fallback={lazyFallback}>
                    <SkyAce3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'dune-rally':
                return (
                  <Suspense fallback={lazyFallback}>
                    <DuneRally3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'tunnel-rush-3d':
                return (
                  <Suspense fallback={lazyFallback}>
                    <VortexCore3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'tank-bastion':
                return (
                  <Suspense fallback={lazyFallback}>
                    <BastionArmor3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'voxel-tower':
                return (
                  <Suspense fallback={lazyFallback}>
                    <CitadelSiege3D phase={phase} runId={runId} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'golf-links':
                return (
                  <Suspense fallback={lazyFallback}>
                    <FairwayLinks3D phase={phase} runId={runId} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'billiards-club':
                return (
                  <Suspense fallback={lazyFallback}>
                    <BilliardsClub3D phase={phase} runId={runId} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'bowling-alley':
                return (
                  <Suspense fallback={lazyFallback}>
                    <BowlingAlley3D phase={phase} runId={runId} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'alpine-slalom':
                return (
                  <Suspense fallback={lazyFallback}>
                    <GlacierDownhill3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'harbor-patrol':
                return (
                  <Suspense fallback={lazyFallback}>
                    <CrimsonWake3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'mech-arena':
                return (
                  <Suspense fallback={lazyFallback}>
                    <MechArena3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'cube-cascade':
                return (
                  <Suspense fallback={lazyFallback}>
                    <HexaStack3D phase={phase} runId={runId} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'marble-labyrinth':
                return (
                  <Suspense fallback={lazyFallback}>
                    <ChronoMarble3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'star-trench':
                return (
                  <Suspense fallback={lazyFallback}>
                    <NovaTrench3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'solaris-table':
                return (
                  <Suspense fallback={lazyFallback}>
                    <SolarisTable3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'strata-breaker':
                return (
                  <Suspense fallback={lazyFallback}>
                    <StrataBreaker3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'aether-relay':
                return (
                  <Suspense fallback={lazyFallback}>
                    <AetherRelay3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'drift-rink':
                return (
                  <Suspense fallback={lazyFallback}>
                    <DriftRink3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'dusk-archery':
                return (
                  <Suspense fallback={lazyFallback}>
                    <DuskArchery3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
              case 'abyssal-trench':
                return (
                  <Suspense fallback={lazyFallback}>
                    <AbyssalTrench3D phase={phase} runId={runId} touchControls={touchControls} onSessionEnd={onSessionEnd} />
                  </Suspense>
                );
            }
          }}
        />
      ) : hubOpen ? (
        <StudioHubView
          records={records}
          progression={progression}
          favoriteIds={hubPrefs.favoriteIds}
          recentIds={hubPrefs.recentIds}
          user={user}
          authBusy={authBusy}
          onSignIn={handleOpenSignIn}
          onSignOut={handleSignOut}
          onLaunchModule={handleLaunchModule}
          onToggleFavorite={handleToggleFavorite}
          onLaunchSharedRoom={handleLaunchSharedRoom}
          onSelectTheme={handleSelectStudioTheme}
          onSelectModifier={handleSelectStudioModifier}
          onResetRecords={handleResetRecords}
          onBackToCalculator={handleExitToCalculator}
        />
      ) : (
        <CalculatorView
          authModalOpen={authModalOpen}
          onOpenStudioHub={handleOpenStudioHub}
        />
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <QuickSwitcherModal
        open={quickSwitcherOpen}
        records={records}
        onClose={() => setQuickSwitcherOpen(false)}
        onLaunchModule={handleLaunchModule}
        onOpenHub={handleOpenStudioHub}
        onOpenCalculator={handleExitToCalculator}
      />
    </>
  );
}
