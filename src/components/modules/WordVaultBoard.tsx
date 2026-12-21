import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Delete, Lightbulb } from 'lucide-react';
import {
  backspaceWordLetter,
  createWordVaultState,
  LetterStatus,
  MAX_GUESSES,
  revealWordHint,
  submitWordGuess,
  typeWordLetter,
  WORD_LENGTH,
  WordVaultState,
} from '../../engines/word-vault/engine';
import { soundEngine } from '../../utils/audio';
import { loadProgression, subscribeProgression } from '../../utils/progression';
import { createMetalPBRTextures } from '../../utils/threeMaterials';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface WordVaultBoardProps {
  phase: ShellPhase;
  runId: number;
  onSessionEnd: (outcome: RunOutcome) => void;
}

const KEY_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
];

const COL_STEP = 1.04;
const ROW_STEP = 1.04;

function keyClassForStatus(status: LetterStatus | undefined): string {
  switch (status) {
    case 'correct':
      return 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white';
    case 'present':
      return 'bg-amber-500 hover:bg-amber-400 border-amber-300 text-[#0A0D13]';
    case 'absent':
      return 'bg-[#0E131D] border-white/10 text-slate-500';
    default:
      return 'bg-[#1F2737] hover:bg-[#2B354A] border-white/15 text-slate-100';
  }
}

function getCubePalette(status: LetterStatus): {
  bg: string;
  border: string;
  fg: string;
  bodyHex: number;
} {
  switch (status) {
    case 'correct':
      return { bg: '#059669', border: '#34D399', fg: '#FFFFFF', bodyHex: 0x059669 };
    case 'present':
      return { bg: '#F59E0B', border: '#FCD34D', fg: '#0A0D13', bodyHex: 0xd97706 };
    case 'absent':
      return { bg: '#334155', border: '#475569', fg: '#CBD5E1', bodyHex: 0x334155 };
    case 'tbd':
      return { bg: '#1B2333', border: '#94A3B8', fg: '#FFFFFF', bodyHex: 0x1e293b };
    case 'empty':
      return { bg: '#1e293b', border: '#475569', fg: '#FFFFFF', bodyHex: 0x263449 };
  }
}

interface CubeVisual {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  faceMesh: THREE.Mesh;
  shownLetter: string;
  shownStatus: LetterStatus;
  targetLetter: string;
  targetStatus: LetterStatus;
  flipDelay: number;
  flipTime: number;
  flipDuration: number;
  flipping: boolean;
  swappedMidFlip: boolean;
  scale: number;
}

export function WordVaultBoard({ phase, runId, onSessionEnd }: WordVaultBoardProps) {
  const [state, setState] = useState<WordVaultState>(() => createWordVaultState());
  const [wordsSolved, setWordsSolved] = useState(0);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 400;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const requestRenderRef = useRef<() => void>(() => {});

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const reportedRef = useRef(false);
  const lossTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (lossTimerRef.current !== null) {
      window.clearTimeout(lossTimerRef.current);
      lossTimerRef.current = null;
    }
    setState(createWordVaultState());
    setWordsSolved(0);
    reportedRef.current = false;
  }, [runId]);

  useEffect(() => {
    requestRenderRef.current();
  }, [state]);

  useEffect(() => {
    return () => {
      if (lossTimerRef.current !== null) window.clearTimeout(lossTimerRef.current);
    };
  }, []);

  const finishRun = useCallback(
    (finalState: WordVaultState, solvedCount: number) => {
      if (reportedRef.current) return;
      reportedRef.current = true;
      const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;
      const finalScore = isMaster ? Math.round(finalState.score * 1.25) : finalState.score;
      onSessionEndRef.current({
        score: finalScore,
        won: solvedCount > 0 || finalState.won,
        summaryLabel: `${isMaster ? 'Gold Cipher · ' : ''}${solvedCount} ${
          solvedCount === 1 ? 'Word' : 'Words'
        } Unlocked · Target: ${finalState.targetWord}`,
        metrics: [
          { label: 'Score', value: finalScore.toLocaleString() },
          { label: 'Solved', value: String(solvedCount) },
          { label: 'Guesses', value: `${finalState.guesses.length}/${MAX_GUESSES}` },
        ],
      });
    },
    []
  );

  const handleKeyPress = useCallback(
    (key: string) => {
      if (phaseRef.current !== 'active') return;

      setState((prev) => {
        if (prev.ended) return prev;
        if (key === 'BACK' || key === 'Backspace') {
          const next = backspaceWordLetter(prev);
          if (next !== prev) soundEngine.play('click');
          return next;
        }
        if (key === 'ENTER' || key === 'Enter') {
          const res = submitWordGuess(prev);
          if (!res.accepted) {
            soundEngine.play('hit');
            return res.state;
          }
          if (res.wonNow) {
            soundEngine.play('win');
            setWordsSolved((c) => c + 1);
          } else if (res.lostNow) {
            soundEngine.play('hurt');
            const solvedSoFar = wordsSolved;
            lossTimerRef.current = window.setTimeout(() => {
              finishRun(res.state, solvedSoFar);
            }, 1150);
          } else {
            soundEngine.play('drop');
          }
          return res.state;
        }
        if (/^[A-Za-z]$/.test(key)) {
          const next = typeWordLetter(prev, key);
          if (next !== prev) soundEngine.play('click');
          return next;
        }
        return prev;
      });
    },
    [finishRun, wordsSolved]
  );

  const handleNextWord = () => {
    soundEngine.play('click');
    setState((prev) => createWordVaultState(prev.streak, prev.score, prev.targetWord));
  };

  const handleHint = () => {
    if (phaseRef.current !== 'active') return;
    setState((prev) => {
      const next = revealWordHint(prev);
      if (next !== prev) soundEngine.play('pickup');
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' || e.key === 'Backspace' || /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        handleKeyPress(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKeyPress]);

  // 3D Vault Letter Cube Matrix
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 400;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x16110a : 0x0d1016,
      exposure: isMaster ? 1.18 : 0.96,
      envTheme: isMaster ? 'warm-parlor' : 'neon',
      bloom: {
        strength: isMaster ? 0.36 : 0.16,
        radius: 0.38,
        threshold: isMaster ? 0.8 : 0.9,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'wordvault-canvas');

    const camera = new THREE.PerspectiveCamera(32, 5 / 6, 0.5, 60);
    camera.position.set(0, -0.35, 13.4);
    camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(
      isMaster ? 0xfef3c7 : 0xe2e8f0,
      isMaster ? 0x291a0d : 0x1e293b,
      isMaster ? 0.98 : 0.92
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isMaster ? 0xffe4a0 : 0xfffbeb, isMaster ? 1.7 : 1.38);
    keyLight.position.set(5, 8, 12);
    scene.add(keyLight);

    const steelPbr = createMetalPBRTextures(isMaster ? '#5c4628' : '#2c3a52', maxAnisotropy, 2, 2);

    // Metallic Vault Backing Bezel
    const vaultFrame = new THREE.Mesh(
      new THREE.BoxGeometry(5.65, 6.72, 0.36),
      new THREE.MeshStandardMaterial({
        map: steelPbr.map,
        normalMap: steelPbr.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: steelPbr.roughnessMap,
        roughness: 0.48,
        metalness: 0.42,
        envMapIntensity: 0.55,
      })
    );
    vaultFrame.position.set(0, 0, -0.44);
    scene.add(vaultFrame);

    const cubeGeo = new THREE.BoxGeometry(0.92, 0.92, 0.46);
    const faceGeo = new THREE.PlaneGeometry(0.86, 0.86);

    const texCache = new Map<string, THREE.CanvasTexture>();
    const faceMatCache = new Map<string, THREE.MeshStandardMaterial>();
    const bodyMatCache = new Map<LetterStatus, THREE.MeshPhysicalMaterial>();

    const getCubeMaterials = (letter: string, status: LetterStatus) => {
      if (!bodyMatCache.has(status)) {
        const pal = getCubePalette(status);
        bodyMatCache.set(
          status,
          new THREE.MeshPhysicalMaterial({
            color: pal.bodyHex,
            roughness: 0.42,
            metalness: 0.16,
            clearcoat: 0.35,
            envMapIntensity: 0.2,
          })
        );
      }

      const key = `${letter}:${status}`;
      if (!faceMatCache.has(key)) {
        const pal = getCubePalette(status);
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 6;
        ctx.strokeRect(4, 4, 120, 120);

        if (letter) {
          ctx.fillStyle = pal.fg;
          ctx.font = '800 68px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(letter, 64, 67);
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        texCache.set(key, tex);

        faceMatCache.set(
          key,
          new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.92,
            metalness: 0.0,
            envMapIntensity: 0.04,
          })
        );
      }

      return {
        bodyMat: bodyMatCache.get(status)!,
        faceMat: faceMatCache.get(key)!,
      };
    };

    const cubes: CubeVisual[][] = [];
    for (let r = 0; r < MAX_GUESSES; r++) {
      const row: CubeVisual[] = [];
      for (let c = 0; c < WORD_LENGTH; c++) {
        const mats = getCubeMaterials('', 'empty');
        const group = new THREE.Group();
        const bodyMesh = new THREE.Mesh(cubeGeo, mats.bodyMat);
        const faceMesh = new THREE.Mesh(faceGeo, mats.faceMat);
        faceMesh.position.z = 0.235;
        group.add(bodyMesh, faceMesh);
        group.position.set((c - 2) * COL_STEP, (2.5 - r) * ROW_STEP, 0);
        scene.add(group);
        row.push({
          group,
          bodyMesh,
          faceMesh,
          shownLetter: '',
          shownStatus: 'empty',
          targetLetter: '',
          targetStatus: 'empty',
          flipDelay: 0,
          flipTime: 0,
          flipDuration: 0.36,
          flipping: false,
          swappedMidFlip: false,
          scale: 1,
        });
      }
      cubes.push(row);
    }

    const syncStateToCubes = () => {
      const s = stateRef.current;
      for (let r = 0; r < MAX_GUESSES; r++) {
        const submitted = s.guesses[r];
        const isCurrent = r === s.guesses.length && !s.ended;
        for (let c = 0; c < WORD_LENGTH; c++) {
          const cv = cubes[r][c];
          let letter = '';
          let status: LetterStatus = 'empty';
          if (submitted) {
            letter = submitted.word[c] ?? '';
            status = submitted.statuses[c] ?? 'empty';
          } else if (isCurrent) {
            letter = s.currentGuess[c] ?? '';
            status = letter ? 'tbd' : 'empty';
          }

          if (letter !== cv.targetLetter || status !== cv.targetStatus) {
            const isReveal = status === 'correct' || status === 'present' || status === 'absent';
            const wasReveal = cv.targetStatus === 'correct' || cv.targetStatus === 'present' || cv.targetStatus === 'absent';
            cv.targetLetter = letter;
            cv.targetStatus = status;

            if (isReveal && !wasReveal) {
              cv.flipping = true;
              cv.flipDelay = c * 0.085;
              cv.flipTime = 0;
              cv.swappedMidFlip = false;
            } else {
              cv.flipping = false;
              cv.shownLetter = letter;
              cv.shownStatus = status;
              const mats = getCubeMaterials(letter, status);
              cv.bodyMesh.material = mats.bodyMat;
              cv.faceMesh.material = mats.faceMat;
              cv.group.rotation.x = 0;
              if (letter && status === 'tbd') {
                cv.scale = 1.15;
              }
            }
          }
        }
      }
    };

    const controller = studio.createOnDemandController((dt) => {
      syncStateToCubes();
      let animating = false;

      for (let r = 0; r < MAX_GUESSES; r++) {
        for (let c = 0; c < WORD_LENGTH; c++) {
          const cv = cubes[r][c];
          if (cv.flipping) {
            animating = true;
            if (cv.flipDelay > 0) {
              cv.flipDelay = Math.max(0, cv.flipDelay - dt);
            } else {
              cv.flipTime += dt;
              const p = Math.min(1, cv.flipTime / cv.flipDuration);
              if (p < 0.5) {
                cv.group.rotation.x = p * Math.PI;
              } else {
                if (!cv.swappedMidFlip) {
                  cv.swappedMidFlip = true;
                  cv.shownLetter = cv.targetLetter;
                  cv.shownStatus = cv.targetStatus;
                  const mats = getCubeMaterials(cv.shownLetter, cv.shownStatus);
                  cv.bodyMesh.material = mats.bodyMat;
                  cv.faceMesh.material = mats.faceMat;
                }
                cv.group.rotation.x = -(1 - p) * Math.PI;
              }
              if (p >= 1) {
                cv.flipping = false;
                cv.group.rotation.x = 0;
              }
            }
          }

          if (Math.abs(cv.scale - 1) > 0.004) {
            cv.scale = THREE.MathUtils.damp(cv.scale, 1, 22, dt);
            animating = true;
          } else {
            cv.scale = 1;
          }
          cv.group.scale.setScalar(cv.scale);
        }
      }

      studio.render(camera);
      return animating;
    });

    requestRenderRef.current = controller.requestRender;

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
      controller.requestRender();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    controller.requestRender();

    return () => {
      requestRenderRef.current = () => {};
      controller.dispose();
      ro.disconnect();
      texCache.forEach((t) => t.dispose());
      faceMatCache.forEach((m) => m.dispose());
      bodyMatCache.forEach((m) => m.dispose());
      studio.dispose();
    };
  }, [packId]);

  return (
    <div className="w-full h-full bg-[#0D1016] flex flex-col items-center justify-between sm:justify-center pt-16 pb-3 px-2.5 sm:p-5 overflow-y-auto touch-manipulation select-none">
      {/* Telemetry Dock */}
      <div className="w-full max-w-[500px] bg-[#151A23] border border-white/15 rounded-xl px-3.5 py-2 sm:px-4 sm:py-2.5 flex items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-4">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
            <div data-testid="wordvault-score" className="font-mono text-base sm:text-xl font-bold text-amber-400 tabular-nums">
              {state.score.toLocaleString()}
            </div>
          </div>
          <div className="h-6 w-px bg-white/10" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Streak</div>
            <div data-testid="wordvault-streak" className="font-mono text-base sm:text-lg font-bold text-emerald-400 tabular-nums">
              {state.streak}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={state.hintUsed || state.ended}
          onClick={(e) => {
            e.currentTarget.blur();
            handleHint();
          }}
          className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0E1219] hover:border-amber-400/50 disabled:opacity-45 text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
        >
          <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{state.hintUsed ? 'Clue Used' : 'Clue'}</span>
        </button>
      </div>

      <div className="mt-2 shrink-0">
        <StagePackBar
          defaultLabel="Steel Vault"
          masterLabel="Gold Cipher"
          activePack={packId}
          unlocked={masterUnlocked}
          unlockPts={400}
          masterAccentClass="bg-amber-400 text-[#0A0D13]"
          onSelect={setPackId}
        />
      </div>

      {/* Status Notice */}
      <div className="min-h-[24px] my-1.5 flex items-center justify-center text-center">
        {state.notice && (
          <span
            data-testid="wordvault-notice"
            className={`text-xs font-semibold ${state.won ? 'text-emerald-400' : 'text-amber-300'}`}
          >
            {state.notice}
          </span>
        )}
      </div>

      {/* 3D Vault Cube Grid */}
      <div
        data-testid="wordvault-grid"
        className="w-full max-w-[295px] sm:max-w-[335px] aspect-[5/6] mb-2 sm:mb-4 shrink-0 rounded-xl overflow-hidden"
      >
        <div ref={mountRef} className="w-full h-full" />
      </div>

      {/* Post-win streak continuation OR QWERTY touch keyboard */}
      {state.won ? (
        <div className="w-full max-w-[380px] my-2 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleNextWord}
            className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#0A0D13] font-bold text-sm rounded-xl transition-colors cursor-pointer"
          >
            Next Word
          </button>
          <button
            type="button"
            onClick={() => finishRun(state, wordsSolved)}
            className="flex-1 py-3 px-4 bg-[#1A2230] hover:bg-[#232D3F] border border-white/15 text-white font-semibold text-sm rounded-xl transition-colors cursor-pointer"
          >
            Finish Run
          </button>
        </div>
      ) : (
        <div data-testid="wordvault-keyboard" className="w-full max-w-[500px] flex flex-col gap-1.5 shrink-0">
          {KEY_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="flex items-center justify-center gap-1 sm:gap-1.5">
              {row.map((keyLabel) => {
                const isAction = keyLabel === 'ENTER' || keyLabel === 'BACK';
                const status = !isAction ? state.keyStatuses[keyLabel] : undefined;
                return (
                  <button
                    key={keyLabel}
                    type="button"
                    aria-label={keyLabel === 'BACK' ? 'Backspace' : keyLabel}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      handleKeyPress(keyLabel);
                    }}
                    className={`h-11 sm:h-12 ${
                      isAction ? 'px-2.5 sm:px-3.5 text-[11px] font-bold' : 'flex-1 max-w-[44px] text-xs sm:text-sm font-bold'
                    } rounded-lg border transition-colors inline-flex items-center justify-center cursor-pointer touch-manipulation ${keyClassForStatus(
                      status
                    )}`}
                  >
                    {keyLabel === 'BACK' ? <Delete className="w-4 h-4" aria-hidden="true" /> : keyLabel}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
