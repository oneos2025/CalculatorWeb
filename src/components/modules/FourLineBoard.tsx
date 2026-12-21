import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { Copy, Link2, LogIn, RefreshCw, Shield, Users } from 'lucide-react';
import * as THREE from 'three';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import { loadProgression, subscribeProgression } from '../../utils/progression';
import {
  BotDifficulty,
  calculateFourLineScore,
  checkWinner,
  chooseBotColumn,
  COLS,
  createFourLineState,
  dropDisc,
  FourLineState,
  getAvailableRow,
  ROWS,
} from '../../engines/four-line/engine';
import { soundEngine } from '../../utils/audio';
import { sanitizeOperatorName } from '../../utils/cloudSync';
import { subscribeGamepadActions } from '../../utils/gamepad';
import {
  buildRoomInviteUrl,
  decodeFourLineBoard,
  SharedRoomDoc,
} from '../../utils/roomLogic';
import {
  cancelOrLeaveRoom,
  commitFourLineOnlineMove,
  createSharedRoom,
  joinSharedRoom,
} from '../../utils/roomService';
import { createWoodPBRTextures } from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import { StagePackBar } from '../StagePackBar';

interface FourLineBoardProps {
  phase: ShellPhase;
  runId: number;
  initialRoomCode?: string | null;
  onSessionEnd: (outcome: RunOutcome) => void;
  onRequestSignIn?: () => void;
}

type FourLineMode = 'ai' | 'local2p' | 'online';

const DIFFICULTIES: { id: BotDifficulty; label: string }[] = [
  { id: 'casual', label: 'Casual' },
  { id: 'tactician', label: 'Tactician' },
  { id: 'master', label: 'Master' },
];

const COL_STEP = 1.08;
const ROW_STEP = 1.04;

function colToX(c: number): number {
  return (c - 3) * COL_STEP;
}

function rowToY(r: number): number {
  return (2.5 - r) * ROW_STEP;
}

interface DiscVisual {
  group: THREE.Group;
  ring: THREE.Mesh;
  y: number;
  targetY: number;
  vy: number;
  owner: 1 | 2;
}

export function FourLineBoard({
  phase,
  runId,
  initialRoomCode = null,
  onSessionEnd,
  onRequestSignIn,
}: FourLineBoardProps) {
  const [playMode, setPlayMode] = useState<FourLineMode>(
    initialRoomCode ? 'online' : 'ai'
  );
  const [difficulty, setDifficulty] = useState<BotDifficulty>('tactician');
  const [boardState, setBoardState] = useState<FourLineState>(() =>
    createFourLineState('tactician')
  );
  const [hoverCol, setHoverCol] = useState<number | null>(3);
  const [botThinking, setBotThinking] = useState(false);
  const [studioXp, setStudioXp] = useState(() => loadProgression().xp);
  const [packId, setPackId] = useState<'default' | 'master'>('default');
  const packRef = useRef<'default' | 'master'>('default');
  packRef.current = packId;
  const masterUnlocked = studioXp >= 450;

  useEffect(() => {
    return subscribeProgression((p) => setStudioXp(p.xp));
  }, []);

  // Online shared room state
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [openRooms, setOpenRooms] = useState<SharedRoomDoc[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<SharedRoomDoc | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState(initialRoomCode ?? '');
  const [lobbyBusy, setLobbyBusy] = useState(false);
  const [uiStatus, setUiStatus] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<'code' | 'link' | null>(null);
  const autoJoinedRef = useRef<string | null>(null);

  const mountRef = useRef<HTMLDivElement>(null);
  const boardStateRef = useRef(boardState);
  boardStateRef.current = boardState;
  const hoverColRef = useRef<number | null>(hoverCol);
  hoverColRef.current = hoverCol;
  const botThinkingRef = useRef(botThinking);
  botThinkingRef.current = botThinking;
  const playModeRef = useRef<FourLineMode>(playMode);
  playModeRef.current = playMode;
  const activeRoomRef = useRef<SharedRoomDoc | null>(activeRoom);
  activeRoomRef.current = activeRoom;
  const userRef = useRef<User | null>(user);
  userRef.current = user;

  const requestRenderRef = useRef<() => void>(() => {});
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;
  const botTimerRef = useRef<number | null>(null);
  const reportedRef = useRef(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (initialRoomCode) {
      setPlayMode('online');
      setJoinCodeInput(initialRoomCode);
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (playMode !== 'online') {
      setBoardState(createFourLineState(difficulty));
      setBotThinking(false);
      reportedRef.current = false;
    }
  }, [runId, difficulty, playMode]);

  useEffect(() => {
    requestRenderRef.current();
  }, [boardState, hoverCol, botThinking]);

  useEffect(() => {
    return () => {
      if (botTimerRef.current !== null) window.clearTimeout(botTimerRef.current);
    };
  }, []);

  const refreshLobby = useCallback(async () => {
    if (!auth.currentUser) return;
    setLobbyBusy(true);
    setUiStatus(null);
    const uid = auth.currentUser.uid;
    try {
      const [waitSnap, hostSnap, guestSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'multiplayer_rooms'),
            where('status', '==', 'waiting'),
            limit(15)
          )
        ),
        getDocs(
          query(
            collection(db, 'multiplayer_rooms'),
            where('hostUid', '==', uid),
            limit(15)
          )
        ),
        getDocs(
          query(
            collection(db, 'multiplayer_rooms'),
            where('guestUid', '==', uid),
            limit(15)
          )
        ),
      ]);

      const merged = new Map<string, SharedRoomDoc>();
      for (const snap of [hostSnap, guestSnap, waitSnap]) {
        snap.docs.forEach((d) => {
          const r = d.data() as SharedRoomDoc;
          if (r.gameId === 'four-line' && r.mode === 'turn_2p' && r.status !== 'finished') {
            merged.set(d.id, r);
          }
        });
      }
      setOpenRooms(Array.from(merged.values()));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'multiplayer_rooms');
      } catch {
        setUiStatus('Unable to load online Four-Line rooms right now.');
      }
    } finally {
      setLobbyBusy(false);
    }
  }, []);

  useEffect(() => {
    if (playMode === 'online' && authReady && user && !activeRoomId) {
      void refreshLobby();
    }
  }, [playMode, authReady, user, activeRoomId, refreshLobby]);

  const handleJoinRoom = useCallback(async (rawCode: string) => {
    if (!auth.currentUser) return;
    setLobbyBusy(true);
    setUiStatus(null);
    try {
      const joined = await joinSharedRoom(rawCode, auth.currentUser);
      if (joined.gameId !== 'four-line' || joined.mode !== 'turn_2p') {
        setUiStatus(`Room ${joined.roomCode} is for ${joined.gameId}, not Four-Line.`);
        return;
      }
      reportedRef.current = joined.status === 'finished';
      setActiveRoomId(joined.roomId);
    } catch (err) {
      setUiStatus(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setLobbyBusy(false);
    }
  }, []);

  useEffect(() => {
    if (
      playMode === 'online' &&
      authReady &&
      user &&
      initialRoomCode &&
      !activeRoomId &&
      autoJoinedRef.current !== initialRoomCode
    ) {
      autoJoinedRef.current = initialRoomCode;
      void handleJoinRoom(initialRoomCode);
    }
  }, [playMode, authReady, user, initialRoomCode, activeRoomId, handleJoinRoom]);

  // Live Firestore onSnapshot sync for online Four-Line room
  useEffect(() => {
    if (playMode !== 'online' || !authReady || !user || !activeRoomId) return;
    const roomPath = `multiplayer_rooms/${activeRoomId}`;
    const unsub = onSnapshot(
      doc(db, 'multiplayer_rooms', activeRoomId),
      (snap) => {
        if (!snap.exists()) {
          setActiveRoom(null);
          setActiveRoomId(null);
          setUiStatus('Room was closed by host.');
          return;
        }
        const data = snap.data() as SharedRoomDoc;
        setActiveRoom(data);

        const decodedBoard = decodeFourLineBoard(data.boardState);
        const { winner, cells } = checkWinner(decodedBoard);
        const isDraw = winner === 0 && data.moveCount >= ROWS * COLS;

        setBoardState((prev) => {
          if (data.moveCount > prev.moves) {
            soundEngine.play('drop');
          }
          return {
            board: decodedBoard,
            currentTurn: data.turn === '2' ? 2 : 1,
            winner:
              data.result === 'host_win'
                ? 1
                : data.result === 'guest_win'
                ? 2
                : winner,
            isDraw: data.result === 'draw' || isDraw,
            winningCells: cells,
            moves: data.moveCount,
            lastDrop: prev.lastDrop,
            difficulty: 'tactician',
          };
        });

        if (data.status === 'finished' && !reportedRef.current) {
          reportedRef.current = true;
          const myWinnerSide = data.winnerUid === user.uid;
          const score =
            data.result === 'draw'
              ? 420
              : myWinnerSide
              ? Math.max(500, 1200 - data.moveCount * 14)
              : 180;
          setTimeout(() => {
            onSessionEndRef.current({
              score,
              won: myWinnerSide,
              summaryLabel:
                data.resultReason ||
                `${data.hostName || 'Host'} vs ${data.guestName || 'Challenger'}`,
              metrics: [
                {
                  label: 'Result',
                  value: myWinnerSide ? 'Win' : data.result === 'draw' ? 'Draw' : 'Defeat',
                },
                { label: 'Moves', value: String(data.moveCount) },
                { label: 'Score', value: score.toLocaleString() },
              ],
            });
          }, 700);
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, roomPath);
        } catch {
          setUiStatus('Connection to match interrupted.');
        }
      }
    );

    return unsub;
  }, [playMode, authReady, user, activeRoomId]);

  const reportMatchEnd = useCallback(
    (finalState: FourLineState, mode: FourLineMode) => {
      if (reportedRef.current) return;
      reportedRef.current = true;
      const won = mode === 'local2p' ? finalState.winner !== 0 : finalState.winner === 1;
      const score = calculateFourLineScore(won, finalState.moves, finalState.difficulty);
      const label =
        mode === 'local2p'
          ? finalState.winner === 1
            ? `Seat 1 (Ivory) Connected Four in ${finalState.moves} Moves`
            : finalState.winner === 2
            ? `Seat 2 (Amber) Connected Four in ${finalState.moves} Moves`
            : 'Board Full · Stalemate Draw'
          : finalState.winner === 1
          ? `Four Connected in ${finalState.moves} Total Moves`
          : finalState.winner === 2
          ? `Bot Connected Four in ${finalState.moves} Moves`
          : 'Board Full · Stalemate Draw';

      setTimeout(() => {
        onSessionEndRef.current({
          score,
          won,
          summaryLabel: label,
          metrics: [
            { label: 'Score', value: score.toLocaleString() },
            {
              label: 'Result',
              value:
                mode === 'local2p'
                  ? finalState.winner === 1
                    ? 'S1 Win'
                    : finalState.winner === 2
                    ? 'S2 Win'
                    : 'Draw'
                  : won
                  ? 'Win'
                  : finalState.isDraw
                  ? 'Draw'
                  : 'Defeat',
            },
            { label: 'Moves', value: String(finalState.moves) },
          ],
        });
      }, 650);
    },
    []
  );

  const handlePlayerDrop = useCallback(
    (col: number) => {
      if (phaseRef.current !== 'active') return;
      if (botThinkingRef.current) return;

      const mode = playModeRef.current;

      if (mode === 'online') {
        const room = activeRoomRef.current;
        const curUser = userRef.current;
        if (!room || !curUser || room.status !== 'active') return;
        const myTurn: '1' | '2' | null =
          room.hostUid === curUser.uid ? '1' : room.guestUid === curUser.uid ? '2' : null;
        if (myTurn !== room.turn) return;
        void commitFourLineOnlineMove({ room, user: curUser, col })
          .then((res) => {
            if (res) soundEngine.play('drop');
          })
          .catch(() => {
            setUiStatus('Move could not be saved. Verify it is your turn.');
          });
        return;
      }

      setBoardState((prev) => {
        if (prev.winner !== 0 || prev.isDraw) return prev;
        if (mode === 'ai' && prev.currentTurn !== 1) return prev;

        const nextState = dropDisc(prev, col);
        if (!nextState) return prev;

        soundEngine.play('drop');

        if (nextState.winner !== 0 || nextState.isDraw) {
          reportMatchEnd(nextState, mode);
          return nextState;
        }

        if (mode === 'ai') {
          setBotThinking(true);
          botTimerRef.current = window.setTimeout(() => {
            setBoardState((cur) => {
              if (cur.winner !== 0 || cur.isDraw || cur.currentTurn !== 2) {
                setBotThinking(false);
                return cur;
              }
              const botCol = chooseBotColumn(cur);
              const afterBot = botCol >= 0 ? dropDisc(cur, botCol) : null;
              setBotThinking(false);
              if (!afterBot) return cur;

              soundEngine.play('drop');
              if (afterBot.winner !== 0 || afterBot.isDraw) {
                reportMatchEnd(afterBot, 'ai');
              }
              return afterBot;
            });
          }, 460);
        }

        return nextState;
      });
    },
    [reportMatchEnd]
  );

  const handleDropRef = useRef(handlePlayerDrop);
  handleDropRef.current = handlePlayerDrop;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'active') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const num = Number(e.key);
      if (num >= 1 && num <= 7) {
        e.preventDefault();
        handlePlayerDrop(num - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePlayerDrop]);

  // Switch Pro Controller column selector + drop
  useEffect(() => {
    if (phase !== 'active') return;
    return subscribeGamepadActions((action) => {
      if (action === 'nav-left') {
        setHoverCol((prev) => Math.max(0, (prev ?? 3) - 1));
      } else if (action === 'nav-right') {
        setHoverCol((prev) => Math.min(COLS - 1, (prev ?? 3) + 1));
      } else if (action === 'confirm') {
        handleDropRef.current(hoverColRef.current ?? 3);
      }
    });
  }, [phase]);

  const handleCreateOnlineRoom = async () => {
    if (!auth.currentUser) return;
    setLobbyBusy(true);
    setUiStatus(null);
    try {
      const created = await createSharedRoom({
        moduleId: 'four-line',
        mode: 'turn_2p',
        user: auth.currentUser,
      });
      reportedRef.current = false;
      setActiveRoom(created);
      setActiveRoomId(created.roomId);
    } catch {
      setUiStatus('Could not create online room. Please try again.');
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleRematchOnline = async () => {
    if (!auth.currentUser) return;
    setLobbyBusy(true);
    setUiStatus(null);
    try {
      const created = await createSharedRoom({
        moduleId: 'four-line',
        mode: 'turn_2p',
        user: auth.currentUser,
      });
      reportedRef.current = false;
      setActiveRoom(created);
      setActiveRoomId(created.roomId);
    } catch {
      setUiStatus('Unable to start rematch room.');
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleResignOrLeave = async () => {
    if (!activeRoom || !user) {
      setActiveRoomId(null);
      setActiveRoom(null);
      return;
    }
    try {
      await cancelOrLeaveRoom(activeRoom, user);
    } catch {
      // Fallback to lobby
    }
    if (activeRoom.status !== 'active') {
      setActiveRoomId(null);
      setActiveRoom(null);
      void refreshLobby();
    }
  };

  const copyRoomValue = (kind: 'code' | 'link', roomCode: string) => {
    const text =
      kind === 'link' && typeof window !== 'undefined'
        ? buildRoomInviteUrl(window.location.origin, 'four-line', roomCode)
        : roomCode;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedInvite(kind);
    setTimeout(() => setCopiedInvite(null), 1800);
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isMaster = packRef.current === 'master' && loadProgression().xp >= 450;

    const studio = createStudioScene(mount, {
      backgroundColor: isMaster ? 0x060b18 : 0x0d1016,
      fogColor: isMaster ? 0x0b152c : 0x141720,
      fogExp2: 0.015,
      exposure: isMaster ? 1.24 : 1.16,
      envTheme: isMaster ? 'neon' : 'warm-parlor',
      bloom: {
        strength: isMaster ? 0.42 : 0.24,
        radius: 0.42,
        threshold: isMaster ? 0.8 : 0.9,
      },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'fourline-canvas');

    const camera = new THREE.PerspectiveCamera(34, 560 / 480, 0.5, 80);
    camera.position.set(0, 1.4, 15.6);
    camera.lookAt(0, -0.05, 0);

    const hemi = new THREE.HemisphereLight(
      isMaster ? 0xbae6fd : 0xffedd5,
      isMaster ? 0x0f172a : 0x291c12,
      isMaster ? 0.88 : 0.95
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isMaster ? 0xe0f2fe : 0xfff7ed, isMaster ? 2.35 : 2.2);
    keyLight.position.set(8, 12, 14);
    if (!studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -7;
      keyLight.shadow.camera.right = 7;
      keyLight.shadow.camera.top = 7;
      keyLight.shadow.camera.bottom = -7;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(isMaster ? 0x38bdf8 : 0xf59e0b, isMaster ? 1.15 : 0.78);
    rimLight.position.set(-10, 4, -8);
    scene.add(rimLight);

    const deskPbr = createWoodPBRTextures(
      isMaster ? '#192233' : '#3a2518',
      isMaster ? '#0e1420' : '#22140c',
      maxAnisotropy,
      5,
      3
    );
    const desk = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 26),
      new THREE.MeshStandardMaterial({
        map: deskPbr.map,
        normalMap: deskPbr.normalMap,
        roughnessMap: deskPbr.roughnessMap,
        roughness: 0.65,
        metalness: 0.08,
      })
    );
    desk.rotation.x = -Math.PI * 0.5;
    desk.position.y = -3.72;
    desk.receiveShadow = true;
    scene.add(desk);

    const backWall = new THREE.Mesh(
      createBeveledBox(38, 14, 0.4, 0.04, 1),
      new THREE.MeshStandardMaterial({ color: 0x161d28, roughness: 0.85 })
    );
    backWall.position.set(0, 3.2, -6.5);
    const backWainscot = new THREE.Mesh(
      createBeveledBox(38, 4.4, 0.48, 0.04, 1),
      new THREE.MeshStandardMaterial({
        map: deskPbr.map,
        normalMap: deskPbr.normalMap,
        roughness: 0.58,
      })
    );
    backWainscot.position.set(0, -1.6, -6.3);
    scene.add(backWall, backWainscot);

    const walnutPbr = createWoodPBRTextures('#684127', '#3f2311', maxAnisotropy, 2, 2);
    const walnutMat = new THREE.MeshPhysicalMaterial({
      map: walnutPbr.map,
      normalMap: walnutPbr.normalMap,
      roughnessMap: walnutPbr.roughnessMap,
      roughness: 0.36,
      metalness: 0.08,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.42, metalness: 0.32 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.22, metalness: 0.88 });

    const boardPanel = new THREE.Mesh(createBeveledBox(7.92, 6.62, 0.44, 0.14, 2), slateMat);
    boardPanel.castShadow = true;
    boardPanel.receiveShadow = true;
    scene.add(boardPanel);

    const postGeo = createBeveledBox(0.46, 7.1, 0.72, 0.09, 2);
    const leftPost = new THREE.Mesh(postGeo, walnutMat);
    leftPost.position.set(-4.16, -0.1, 0);
    leftPost.castShadow = true;
    const rightPost = new THREE.Mesh(postGeo, walnutMat);
    rightPost.position.set(4.16, -0.1, 0);
    rightPost.castShadow = true;

    const basePlinth = new THREE.Mesh(createBeveledBox(9.3, 0.54, 1.68, 0.12, 2), walnutMat);
    basePlinth.position.set(0, -3.45, 0);
    basePlinth.receiveShadow = true;
    const baseSubPlinth = new THREE.Mesh(createBeveledBox(9.7, 0.2, 2.0, 0.06, 2), walnutMat);
    baseSubPlinth.position.set(0, -3.65, 0);

    const topBar = new THREE.Mesh(createBeveledBox(8.75, 0.24, 0.56, 0.08, 2), brassMat);
    topBar.position.set(0, 3.38, 0);

    const finialPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.24, 0),
      new THREE.Vector2(0.18, 0.14),
      new THREE.Vector2(0.24, 0.28),
      new THREE.Vector2(0.08, 0.42),
      new THREE.Vector2(0.01, 0.48),
    ];
    const finialGeo = new THREE.LatheGeometry(finialPts, 14);
    for (const fx of [-4.16, 4.16]) {
      const f = new THREE.Mesh(finialGeo, brassMat);
      f.position.set(fx, 3.45, 0);
      scene.add(f);
    }

    scene.add(leftPost, rightPost, basePlinth, baseSubPlinth, topBar);

    const coasterGeo = new THREE.CylinderGeometry(0.62, 0.68, 0.08, 20);
    for (const side of [-1, 1]) {
      const coaster = new THREE.Mesh(coasterGeo, brassMat);
      coaster.position.set(side * 5.65, -3.68, 0.65);
      scene.add(coaster);
    }

    const wellGeo = new THREE.CylinderGeometry(0.43, 0.43, 0.06, 24);
    wellGeo.rotateX(Math.PI * 0.5);
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x0b0e15, roughness: 0.9 });
    const collarGeo = new THREE.TorusGeometry(0.44, 0.048, 10, 26);
    const collarMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.36, metalness: 0.52 });

    const wellsMesh = new THREE.InstancedMesh(wellGeo, wellMat, ROWS * COLS);
    const collarsMesh = new THREE.InstancedMesh(collarGeo, collarMat, ROWS * COLS);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        dummy.position.set(colToX(c), rowToY(r), 0.22);
        dummy.updateMatrix();
        wellsMesh.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(colToX(c), rowToY(r), 0.24);
        dummy.updateMatrix();
        collarsMesh.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }
    wellsMesh.instanceMatrix.needsUpdate = true;
    collarsMesh.instanceMatrix.needsUpdate = true;
    scene.add(wellsMesh, collarsMesh);

    const discPts = [
      new THREE.Vector2(0.01, -0.1),
      new THREE.Vector2(0.28, -0.1),
      new THREE.Vector2(0.32, -0.14),
      new THREE.Vector2(0.39, -0.13),
      new THREE.Vector2(0.4, 0),
      new THREE.Vector2(0.39, 0.13),
      new THREE.Vector2(0.32, 0.14),
      new THREE.Vector2(0.28, 0.1),
      new THREE.Vector2(0.01, 0.1),
    ];
    const discGeo = new THREE.LatheGeometry(discPts, 28);
    discGeo.rotateX(Math.PI * 0.5);
    const discRimGeo = new THREE.TorusGeometry(0.29, 0.042, 8, 24);
    const winHaloGeo = new THREE.TorusGeometry(0.46, 0.055, 8, 24);

    const ivoryMat = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.2, clearcoat: 0.8, envMapIntensity: 0.5 });
    const ivoryRimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.32, metalness: 0.24, envMapIntensity: 0.45 });
    const amberMat = new THREE.MeshPhysicalMaterial({ color: 0xea580c, roughness: 0.2, clearcoat: 0.85, envMapIntensity: 0.4, emissive: 0x7c2d12, emissiveIntensity: 0.16 });
    const amberRimMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.26, metalness: 0.45, envMapIntensity: 0.45 });
    const winHaloMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });

    const previewDisc = new THREE.Mesh(discGeo, ivoryMat);
    previewDisc.position.set(0, 3.85, 0.28);
    previewDisc.visible = false;
    const previewGhost = new THREE.Mesh(
      new THREE.TorusGeometry(0.38, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.45 })
    );
    previewGhost.visible = false;
    scene.add(previewDisc, previewGhost);

    const discMap = new Map<string, DiscVisual>();

    const syncDiscs = () => {
      const s = boardStateRef.current;
      const aliveKeys = new Set<string>();
      const winSet = new Set(s.winningCells.map((wc) => `${wc.r},${wc.c}`));

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const val = s.board[r][c];
          if (val !== 1 && val !== 2) continue;
          const key = `${r},${c}`;
          aliveKeys.add(key);

          let dv = discMap.get(key);
          if (dv && dv.owner !== val) {
            scene.remove(dv.group);
            discMap.delete(key);
            dv = undefined;
          }
          if (!dv) {
            const group = new THREE.Group();
            const body = new THREE.Mesh(discGeo, val === 1 ? ivoryMat : amberMat);
            body.castShadow = true;
            const innerRim = new THREE.Mesh(discRimGeo, val === 1 ? ivoryRimMat : amberRimMat);
            innerRim.position.z = 0.14;
            const ring = new THREE.Mesh(winHaloGeo, winHaloMat);
            ring.position.z = 0.17;
            ring.visible = false;
            group.add(body, innerRim, ring);

            const targetY = rowToY(r);
            const startY = s.moves <= 1 && r === ROWS - 1 ? 4.0 : 4.2;
            group.position.set(colToX(c), startY, 0.28);
            scene.add(group);
            dv = { group, ring, y: startY, targetY, vy: 0, owner: val };
            discMap.set(key, dv);
          }

          dv.ring.visible = winSet.has(key);
        }
      }

      for (const [key, dv] of discMap.entries()) {
        if (!aliveKeys.has(key)) {
          scene.remove(dv.group);
          discMap.delete(key);
        }
      }

      previewDisc.material = s.currentTurn === 2 ? amberMat : ivoryMat;

      const hc = hoverColRef.current;
      if (hc !== null && !botThinkingRef.current && s.winner === 0 && !s.isDraw) {
        const avRow = getAvailableRow(s.board, hc);
        if (avRow !== -1) {
          previewDisc.visible = true;
          previewDisc.position.set(colToX(hc), 3.92, 0.28);
          previewGhost.visible = true;
          previewGhost.position.set(colToX(hc), rowToY(avRow), 0.29);
        } else {
          previewDisc.visible = false;
          previewGhost.visible = false;
        }
      } else {
        previewDisc.visible = false;
        previewGhost.visible = false;
      }
    };

    const controller = studio.createOnDemandController((dt, elapsed) => {
      syncDiscs();
      let active = false;

      for (const dv of discMap.values()) {
        if (dv.y > dv.targetY || Math.abs(dv.vy) > 0.05) {
          dv.vy -= 72 * dt;
          dv.y += dv.vy * dt;
          if (dv.y <= dv.targetY) {
            dv.y = dv.targetY;
            if (Math.abs(dv.vy) > 3.6) {
              dv.vy = -dv.vy * 0.22;
            } else {
              dv.vy = 0;
            }
          }
          dv.group.position.y = dv.y;
          active = true;
        }
        if (dv.ring.visible) {
          dv.ring.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.07);
          active = true;
        }
      }

      if (previewDisc.visible) {
        previewDisc.position.y = 3.92 + Math.sin(elapsed * 5) * 0.07;
        active = true;
      }

      studio.render(camera);
      return active;
    });

    requestRenderRef.current = controller.requestRender;

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.28);
    const hitPt = new THREE.Vector3();

    const colFromPointer = (clientX: number, clientY: number): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      if (!raycaster.ray.intersectPlane(boardPlane, hitPt)) return null;
      const col = Math.round(hitPt.x / COL_STEP + 3);
      if (col < 0 || col >= COLS) return null;
      if (Math.abs(hitPt.x - colToX(col)) > COL_STEP * 0.55) return null;
      return col;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const col = colFromPointer(e.clientX, e.clientY);
      if (col !== null) setHoverCol(col);
    };
    const onPointerLeave = () => setHoverCol(null);
    const onPointerClick = (e: MouseEvent) => {
      const col = colFromPointer(e.clientX, e.clientY);
      if (col !== null) {
        setHoverCol(col);
        handleDropRef.current(col);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('click', onPointerClick);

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
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('click', onPointerClick);
      studio.dispose();
    };
  }, [packId]);

  const myOnlineSide: 1 | 2 | null =
    playMode === 'online' && activeRoom && user
      ? activeRoom.hostUid === user.uid
        ? 1
        : activeRoom.guestUid === user.uid
        ? 2
        : null
      : null;

  const canDropInteractive =
    boardState.winner === 0 &&
    !boardState.isDraw &&
    !botThinking &&
    (playMode !== 'online' ||
      (activeRoom?.status === 'active' && myOnlineSide === boardState.currentTurn));

  const turnLabel =
    playMode === 'online'
      ? !activeRoom
        ? 'Select or Host Room'
        : activeRoom.status === 'waiting'
        ? `Waiting for Challenger (${activeRoom.roomCode})`
        : activeRoom.status === 'finished'
        ? activeRoom.resultReason || 'Match Finished'
        : myOnlineSide === boardState.currentTurn
        ? `Your Turn (${myOnlineSide === 1 ? 'Ivory' : 'Amber'})`
        : `Opponent's Turn (${boardState.currentTurn === 1 ? 'Ivory' : 'Amber'})`
      : playMode === 'local2p'
      ? boardState.winner === 1
        ? 'Seat 1 (Ivory) Connected Four'
        : boardState.winner === 2
        ? 'Seat 2 (Amber) Connected Four'
        : boardState.isDraw
        ? 'Draw Match'
        : boardState.currentTurn === 1
        ? 'Seat 1 Turn (Ivory)'
        : 'Seat 2 Turn (Amber)'
      : boardState.winner === 1
      ? 'You Connected Four'
      : boardState.winner === 2
      ? 'Bot Connected Four'
      : boardState.isDraw
      ? 'Draw Match'
      : botThinking
      ? 'Bot Thinking...'
      : 'Your Turn (Ivory)';

  return (
    <div className="w-full h-full bg-[#0D1016] flex flex-col items-center justify-start pt-16 pb-5 px-3 sm:px-6 overflow-y-auto touch-manipulation">
      {/* Top Bar: Mode Switch + Turn Status + Difficulty */}
      <div className="w-full max-w-[560px] mb-2.5 bg-[#151A23] border border-white/15 rounded-xl px-3.5 py-2.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StagePackBar
            defaultLabel="Walnut Parlor"
            masterLabel="Midnight Brass"
            activePack={packId}
            unlocked={masterUnlocked}
            unlockPts={450}
            masterAccentClass="bg-sky-400 text-[#0A0D13]"
            onSelect={setPackId}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Four-Line mode" className="flex items-center gap-1 p-1 bg-[#0E1219] border border-white/10 rounded-lg">
            {(
              [
                { id: 'ai', label: 'vs AI Bot' },
                { id: 'local2p', label: 'Local 2-Seat' },
                { id: 'online', label: 'Online 2-Seat' },
              ] as { id: FourLineMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={playMode === m.id}
                onClick={() => setPlayMode(m.id)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  playMode === m.id
                    ? 'studio-accent-btn'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {playMode === 'ai' && (
            <div role="tablist" aria-label="Bot difficulty" className="flex items-center gap-1 p-1 bg-[#0E1219] border border-white/10 rounded-lg">
              {DIFFICULTIES.map((d) => {
                const active = difficulty === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDifficulty(d.id)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                      active ? 'bg-amber-500 text-[#0E1117] font-semibold' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          )}

          {playMode === 'local2p' && (
            <span className="text-[11px] text-emerald-300 font-medium inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              2-Seat Same Screen
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 pt-1 border-t border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-3.5 h-3.5 rounded-full border shrink-0 ${
                boardState.currentTurn === 1 ? 'bg-[#F8FAFC] border-white' : 'bg-amber-500 border-amber-300'
              }`}
              aria-hidden="true"
            />
            <div data-testid="fourline-turn" className="text-xs sm:text-sm font-semibold text-white truncate">
              {turnLabel}
            </div>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
            Moves: {boardState.moves}
          </span>
        </div>
      </div>

      {/* Online 2P Lobby Panel */}
      {playMode === 'online' && (
        <div className="w-full max-w-[560px] mb-2.5 bg-[#151A23] border border-white/15 rounded-xl p-3 flex flex-col gap-2">
          {!user ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <p className="text-xs text-slate-300">
                Sign in to create or join live online Four-Line rooms.
              </p>
              <button
                type="button"
                onClick={() => onRequestSignIn?.()}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-[#0A0D13] text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            </div>
          ) : !activeRoom ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-300">
                  Signed in as <strong className="text-white">{sanitizeOperatorName(user)}</strong>
                </span>
                <button
                  type="button"
                  disabled={lobbyBusy}
                  onClick={() => void handleCreateOnlineRoom()}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0A0D13] text-xs font-bold rounded-lg cursor-pointer"
                >
                  Host Four-Line Room
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleJoinRoom(joinCodeInput);
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="LINE-XXXX"
                  maxLength={16}
                  className="flex-1 px-2.5 py-1.5 bg-[#0E1219] border border-white/15 rounded-lg font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={lobbyBusy || !joinCodeInput.trim()}
                  className="px-3 py-1.5 bg-[#1E2532] hover:bg-[#2A3346] disabled:opacity-40 text-xs font-semibold text-white rounded-lg cursor-pointer"
                >
                  Join
                </button>
                <button
                  type="button"
                  onClick={() => void refreshLobby()}
                  aria-label="Refresh rooms"
                  className="px-2.5 py-1.5 bg-[#1E2532] hover:bg-[#2A3346] text-amber-300 rounded-lg cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${lobbyBusy ? 'animate-spin' : ''}`} />
                </button>
              </form>

              {openRooms.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {openRooms.map((r) => (
                    <button
                      key={r.roomId}
                      type="button"
                      onClick={() => void handleJoinRoom(r.roomCode)}
                      className="px-2.5 py-1 bg-[#0E1219] hover:bg-[#1C2433] border border-white/10 rounded-lg text-[11px] font-mono text-amber-300 cursor-pointer"
                    >
                      {r.roomCode} · {r.hostName}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono font-bold text-amber-400">{activeRoom.roomCode}</span>
                <span className="text-slate-300 truncate">
                  {activeRoom.hostName} (Ivory) vs {activeRoom.guestName || 'Waiting...'} (Amber)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => copyRoomValue('code', activeRoom.roomCode)}
                  className="px-2 py-1 bg-[#1E2532] hover:bg-[#2A3346] rounded text-[11px] text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  {copiedInvite === 'code' ? 'Copied' : 'Code'}
                </button>
                <button
                  type="button"
                  onClick={() => copyRoomValue('link', activeRoom.roomCode)}
                  className="px-2 py-1 bg-[#1E2532] hover:bg-[#2A3346] rounded text-[11px] text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Link2 className="w-3 h-3" />
                  {copiedInvite === 'link' ? 'Copied' : 'Invite'}
                </button>
                {activeRoom.status === 'finished' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleRematchOnline()}
                      className="px-2.5 py-1 bg-amber-500 text-[#0A0D13] rounded text-[11px] font-bold cursor-pointer"
                    >
                      Rematch
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRoomId(null);
                        setActiveRoom(null);
                      }}
                      className="px-2.5 py-1 bg-[#1E2532] text-slate-200 rounded text-[11px] font-semibold cursor-pointer"
                    >
                      Lobby
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleResignOrLeave()}
                    className="px-2.5 py-1 bg-[#26171C] hover:bg-red-900/70 border border-red-400/25 rounded text-[11px] font-semibold text-red-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Shield className="w-3 h-3" />
                    {activeRoom.status === 'active'
                      ? 'Resign'
                      : activeRoom.createdBy === user.uid
                      ? 'Cancel'
                      : 'Leave'}
                  </button>
                )}
              </div>
            </div>
          )}

          {uiStatus && (
            <p className="text-[11px] text-amber-300">{uiStatus}</p>
          )}
        </div>
      )}

      {/* Column Drop Buttons */}
      <div className="w-full max-w-[560px] grid grid-cols-7 gap-1.5 sm:gap-2 px-2 sm:px-3 mb-2">
        {Array.from({ length: COLS }, (_, c) => {
          const valid = getAvailableRow(boardState.board, c) !== -1 && canDropInteractive;
          return (
            <button
              key={c}
              type="button"
              disabled={!valid}
              aria-label={`Drop disc in column ${c + 1}`}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setHoverCol(c);
              }}
              onPointerLeave={() => setHoverCol(null)}
              onClick={() => {
                setHoverCol(null);
                handlePlayerDrop(c);
              }}
              className={`h-10 sm:h-9 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer touch-manipulation border ${
                valid
                  ? hoverCol === c
                    ? 'bg-amber-500 text-[#0A0D13] border-amber-300'
                    : 'bg-[#171D28] text-slate-300 hover:text-white border-white/10'
                  : 'bg-[#11141C] text-slate-600 border-white/5 cursor-not-allowed'
              }`}
            >
              {c + 1}
            </button>
          );
        })}
      </div>

      {/* 3D Board Viewport */}
      <div
        data-testid="fourline-board"
        className="w-full max-w-[560px] aspect-[560/455] rounded-2xl overflow-hidden border border-white/10 bg-[#0D1016] shadow-2xl cursor-pointer shrink-0"
      >
        <div ref={mountRef} className="w-full h-full" />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-400">
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-[#F8FAFC] inline-block" aria-hidden="true" />
          {playMode === 'online'
            ? `${activeRoom?.hostName || 'Host'} (Ivory)`
            : playMode === 'local2p'
            ? 'Seat 1 (Ivory)'
            : 'You (Ivory)'}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" aria-hidden="true" />
          {playMode === 'online'
            ? `${activeRoom?.guestName || 'Challenger'} (Amber)`
            : playMode === 'local2p'
            ? 'Seat 2 (Amber)'
            : 'Bot (Amber)'}
        </span>
      </div>
    </div>
  );
}
