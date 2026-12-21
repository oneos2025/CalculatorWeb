import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Clock, Copy, Crown, Lightbulb, Link2, LogIn, LogOut, RefreshCw, RotateCcw, Shield, Users } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../../firebase';
import { buildRoomInviteUrl } from '../../utils/roomLogic';
import {
  applyChessMove,
  applyUciMove,
  ChessMove,
  ChessState,
  chooseChessBotMove,
  createInitialChessState,
  evaluateBoardAdvantage,
  findKingSquare,
  getBestHintMove,
  getCapturedPieces,
  getLegalMovesFrom,
  parseFen,
  PieceColor,
  PieceType,
  PromoPiece,
  sqFile,
  sqRank,
  STARTING_FEN,
} from '../../engines/grand-chess/engine';
import { soundEngine } from '../../utils/audio';
import { triggerGamepadRumble } from '../../utils/gamepad';
import {
  getCabinetFinish,
  isExtraEquipped,
  loadProgression,
  subscribeProgression,
} from '../../utils/progression';
import { createWoodPBRTextures } from '../../utils/threeMaterials';
import { createBeveledBox } from '../../utils/threePrimitives';
import { createStudioScene } from '../../utils/threeSetup';
import { RunOutcome, ShellPhase } from '../ModuleShell';
import {
  buildStauntonPieceMesh,
  createChessMaterialPack,
  createCoordinateStripTexture,
  createSharedPieceGeometries,
  createWoodTilePBR,
} from './grandChessAssets';

interface GrandChessBoardProps {
  phase: ShellPhase;
  runId: number;
  initialRoomCode?: string | null;
  onSessionEnd: (outcome: RunOutcome) => void;
  onRequestSignIn?: () => void;
}

type ChessPlayMode = 'ai' | 'local' | 'online';
type BotTier = 'casual' | 'club' | 'master';
type TimeControl = 'untimed' | 'blitz3' | 'rapid10';

const TIME_CONTROL_SECONDS: Record<TimeControl, number> = {
  untimed: 0,
  blitz3: 180,
  rapid10: 600,
};

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

interface OnlineMatchDoc {
  matchId: string;
  roomCode: string;
  fen: string;
  lastMove: string;
  moveLog: string;
  turn: PieceColor;
  status: 'waiting' | 'active' | 'finished';
  result: 'ongoing' | 'white_win' | 'black_win' | 'draw';
  resultReason: string;
  whiteUid: string;
  blackUid: string;
  whiteName: string;
  blackName: string;
  createdBy: string;
  winnerUid: string;
  moveCount: number;
}

interface PendingPromotion {
  from: number;
  to: number;
}

interface VisualPiece {
  key: string;
  group: THREE.Group;
  type: PieceType;
  color: PieceColor;
  x: number;
  y: number;
  z: number;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  animT: number;
  isKnight: boolean;
}

const SQ_SIZE = 1.05;
const BOARD_TOP_Y = 0.14;
const PIECE_UNICODE: Record<PieceColor, Record<PieceType, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

function sqToWorld(sq: number): { x: number; z: number } {
  const r = sqRank(sq);
  const f = sqFile(sq);
  return {
    x: (f - 3.5) * SQ_SIZE,
    z: (r - 3.5) * SQ_SIZE,
  };
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `BRD-${suffix}`;
}

function sanitizeDisplayName(user: User | null): string {
  const raw = user?.displayName?.trim() || 'Operator';
  return raw.slice(0, 40) || 'Operator';
}

export function GrandChessBoard({ phase, runId, initialRoomCode = null, onSessionEnd, onRequestSignIn }: GrandChessBoardProps) {
  const [playMode, setPlayMode] = useState<ChessPlayMode>(initialRoomCode ? 'online' : 'ai');
  const [botTier, setBotTier] = useState<BotTier>('club');
  const [chessState, setChessState] = useState<ChessState>(() => createInitialChessState());
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [selectedSq, setSelectedSq] = useState<number | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [cameraSide, setCameraSide] = useState<'w' | 'b' | 'top'>('w');
  const [hintSquares, setHintSquares] = useState<{ from: number; to: number; san: string } | null>(null);
  const [timeControl, setTimeControl] = useState<TimeControl>('untimed');
  const [whiteClockSec, setWhiteClockSec] = useState<number>(0);
  const [blackClockSec, setBlackClockSec] = useState<number>(0);

  // Firebase Auth & Online Matchmaking State
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [onlineMatches, setOnlineMatches] = useState<OnlineMatchDoc[]>([]);
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [activeMatch, setActiveMatch] = useState<OnlineMatchDoc | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState(initialRoomCode ?? '');
  const [createSide, setCreateSide] = useState<PieceColor>('w');
  const [lobbyBusy, setLobbyBusy] = useState(false);
  const [uiStatus, setUiStatus] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<'code' | 'link' | false>(false);
  const autoJoinedChessRef = useRef<string | null>(null);

  const mountRef = useRef<HTMLDivElement>(null);
  const chessStateRef = useRef(chessState);
  chessStateRef.current = chessState;
  const selectedSqRef = useRef<number | null>(selectedSq);
  selectedSqRef.current = selectedSq;
  const hintSquaresRef = useRef<{ from: number; to: number; san: string } | null>(hintSquares);
  hintSquaresRef.current = hintSquares;
  const phaseRef = useRef<ShellPhase>(phase);
  phaseRef.current = phase;
  const playModeRef = useRef<ChessPlayMode>(playMode);
  playModeRef.current = playMode;
  const activeMatchRef = useRef<OnlineMatchDoc | null>(activeMatch);
  activeMatchRef.current = activeMatch;
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const botThinkingRef = useRef(botThinking);
  botThinkingRef.current = botThinking;
  const onSessionEndRef = useRef(onSessionEnd);
  onSessionEndRef.current = onSessionEnd;

  const requestRenderRef = useRef<() => void>(() => {});
  const setCameraPresetRef = useRef<(side: 'w' | 'b' | 'top') => void>(() => {});
  const botTimerRef = useRef<number | null>(null);
  const reportedOutcomeRef = useRef(false);

  // Legal moves for currently selected square
  const legalMovesForSelection = useMemo(() => {
    if (selectedSq === null) return [];
    return getLegalMovesFrom(chessState, selectedSq);
  }, [chessState, selectedSq]);

  const legalMovesRef = useRef<ChessMove[]>(legalMovesForSelection);
  legalMovesRef.current = legalMovesForSelection;

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Reset local board on runId, mode, or time control switch (when not in active online match)
  useEffect(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (playMode !== 'online') {
      const startSec = TIME_CONTROL_SECONDS[timeControl];
      setChessState(createInitialChessState());
      setMoveHistory([]);
      setSelectedSq(null);
      setHintSquares(null);
      setPendingPromo(null);
      setBotThinking(false);
      setWhiteClockSec(startSec);
      setBlackClockSec(startSec);
      reportedOutcomeRef.current = false;
    }
  }, [runId, playMode, timeControl]);

  // Active Time Control Countdown for AI / Local matches
  useEffect(() => {
    if (playMode === 'online' || timeControl === 'untimed' || phase !== 'active' || chessState.status !== 'active') {
      return;
    }
    const id = window.setInterval(() => {
      if (chessStateRef.current.turn === 'w') {
        setWhiteClockSec((prev) => {
          if (prev <= 1) {
            if (!reportedOutcomeRef.current) {
              reportedOutcomeRef.current = true;
              soundEngine.play('hit');
              triggerGamepadRumble('damage');
              onSessionEndRef.current({
                score: 150,
                won: false,
                summaryLabel: 'Black Wins on Time (White Flagged)',
                metrics: [
                  { label: 'Result', value: 'Time Out' },
                  { label: 'Moves', value: String(chessStateRef.current.fullMoveNumber) },
                  { label: 'Score', value: '150' },
                ],
              });
            }
            return 0;
          }
          return prev - 1;
        });
      } else {
        setBlackClockSec((prev) => {
          if (prev <= 1) {
            if (!reportedOutcomeRef.current) {
              reportedOutcomeRef.current = true;
              const won = true;
              soundEngine.play('win');
              triggerGamepadRumble('win');
              onSessionEndRef.current({
                score: 950,
                won,
                summaryLabel: 'White Wins on Time (Black Flagged)',
                metrics: [
                  { label: 'Result', value: 'Time Win' },
                  { label: 'Moves', value: String(chessStateRef.current.fullMoveNumber) },
                  { label: 'Score', value: '950' },
                ],
              });
            }
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [playMode, timeControl, phase, chessState.status]);

  useEffect(() => {
    return () => {
      if (botTimerRef.current !== null) window.clearTimeout(botTimerRef.current);
    };
  }, []);

  // Load Open Waiting Tables + User's Active Matches (bounded, zero composite index)
  const refreshLobby = useCallback(async () => {
    if (!auth.currentUser) return;
    setLobbyBusy(true);
    setUiStatus(null);
    const path = 'chess_matches';
    try {
      const uid = auth.currentUser.uid;
      const [waitingSnap, whiteSnap, blackSnap] = await Promise.all([
        getDocs(query(collection(db, path), where('status', '==', 'waiting'), limit(15))),
        getDocs(query(collection(db, path), where('whiteUid', '==', uid), limit(15))),
        getDocs(query(collection(db, path), where('blackUid', '==', uid), limit(15))),
      ]);

      const merged = new Map<string, OnlineMatchDoc>();
      for (const snap of [whiteSnap, blackSnap, waitingSnap]) {
        snap.docs.forEach((d) => {
          const data = d.data() as OnlineMatchDoc;
          merged.set(d.id, data);
        });
      }
      const list = Array.from(merged.values()).filter((m) => m.status !== 'finished');
      list.sort((a, b) => {
        const aMine = a.whiteUid === uid || a.blackUid === uid ? 0 : 1;
        const bMine = b.whiteUid === uid || b.blackUid === uid ? 0 : 1;
        return aMine - bMine || b.moveCount - a.moveCount;
      });
      setOnlineMatches(list);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        setUiStatus('Unable to load online tables. Please try signing in again.');
      }
    } finally {
      setLobbyBusy(false);
    }
  }, []);

  useEffect(() => {
    if (initialRoomCode) {
      setPlayMode('online');
      setJoinCodeInput(initialRoomCode);
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (playMode === 'online' && authReady && user && !activeMatchId) {
      void refreshLobby();
    }
  }, [playMode, authReady, user, activeMatchId, refreshLobby]);

  // Live onSnapshot Sync for Active Online Match
  useEffect(() => {
    if (playMode !== 'online' || !authReady || !user || !activeMatchId) return;
    const matchPath = `chess_matches/${activeMatchId}`;
    const docRef = doc(db, 'chess_matches', activeMatchId);

    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) {
          setActiveMatch(null);
          setActiveMatchId(null);
          setUiStatus('Match room was closed.');
          return;
        }
        const data = snap.data() as OnlineMatchDoc;
        setActiveMatch(data);
        const parsed = parseFen(data.fen);
        if (data.status === 'finished') {
          parsed.status = 'finished';
          parsed.result = data.result;
          parsed.resultReason = data.resultReason;
        }
        setChessState(parsed);
        setMoveHistory(data.moveLog ? data.moveLog.trim().split(/\s+/).filter(Boolean) : []);
        setSelectedSq(null);
        setPendingPromo(null);

        if (data.status === 'active' || data.status === 'finished') {
          const mySide: 'w' | 'b' = data.blackUid === user.uid ? 'b' : 'w';
          setCameraSide(mySide);
          setCameraPresetRef.current(mySide);
        }

        if (data.status === 'finished' && !reportedOutcomeRef.current) {
          reportedOutcomeRef.current = true;
          const mySide: PieceColor | null =
            data.whiteUid === user.uid ? 'w' : data.blackUid === user.uid ? 'b' : null;
          const won =
            mySide !== null &&
            ((mySide === 'w' && data.result === 'white_win') ||
              (mySide === 'b' && data.result === 'black_win'));
          const draw = data.result === 'draw';
          const score = won ? Math.max(400, 1200 - data.moveCount * 6) : draw ? 500 : 180;
          setTimeout(() => {
            onSessionEndRef.current({
              score,
              won,
              summaryLabel: `${data.resultReason} · ${data.whiteName || 'White'} vs ${data.blackName || 'Black'}`,
              metrics: [
                { label: 'Result', value: won ? 'Victory' : draw ? 'Draw' : 'Defeat' },
                { label: 'Moves', value: String(Math.ceil(data.moveCount / 2)) },
                { label: 'Score', value: score.toLocaleString() },
              ],
            });
          }, 700);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, matchPath);
        } catch {
          setUiStatus('Connection to match interrupted.');
        }
      }
    );

    return unsubscribe;
  }, [playMode, authReady, user, activeMatchId]);

  const handleReportLocalOutcome = useCallback((finalState: ChessState, mode: ChessPlayMode, tier: BotTier) => {
    if (reportedOutcomeRef.current) return;
    reportedOutcomeRef.current = true;
    const won =
      mode === 'ai'
        ? finalState.result === 'white_win'
        : finalState.result === 'white_win' || finalState.result === 'black_win';
    const tierMul = tier === 'master' ? 1.5 : tier === 'club' ? 1.2 : 1;
    const score =
      finalState.result === 'draw'
        ? 450
        : won
        ? Math.round(Math.max(450, 1200 - finalState.fullMoveNumber * 12) * tierMul)
        : 150;

    const headline =
      finalState.result === 'white_win'
        ? `White Wins by ${finalState.resultReason}`
        : finalState.result === 'black_win'
        ? `Black Wins by ${finalState.resultReason}`
        : `Draw by ${finalState.resultReason}`;

    setTimeout(() => {
      onSessionEndRef.current({
        score,
        won,
        summaryLabel: `${headline} in ${finalState.fullMoveNumber} Moves`,
        metrics: [
          { label: 'Result', value: finalState.result === 'draw' ? 'Draw' : finalState.result === 'white_win' ? 'White' : 'Black' },
          { label: 'Reason', value: finalState.resultReason || 'Finished' },
          { label: 'Score', value: score.toLocaleString() },
        ],
      });
    }, 650);
  }, []);

  // Commit a chosen legal move (local, AI, or Firestore online)
  const commitMove = useCallback(
    async (fromSq: number, toSq: number, promo?: PromoPiece) => {
      const cur = chessStateRef.current;
      const mode = playModeRef.current;
      const match = activeMatchRef.current;
      const curUser = userRef.current;

      if (mode === 'online') {
        if (!match || !curUser || match.status !== 'active') return;
        const myColor: PieceColor | null =
          match.whiteUid === curUser.uid ? 'w' : match.blackUid === curUser.uid ? 'b' : null;
        if (myColor !== cur.turn) return;

        const applied = applyChessMove(cur, fromSq, toSq, promo);
        if (!applied) return;

        if (isExtraEquipped(loadProgression(), 'chess-marble-obsidian')) {
          soundEngine.playExtraCue('chess-marble-obsidian');
        } else {
          soundEngine.play(applied.move.captured ? 'hit' : 'drop');
        }
        setSelectedSq(null);
        setPendingPromo(null);

        const nextLog = (match.moveLog ? `${match.moveLog} ` : '') + applied.move.san;
        const isFinished = applied.next.status === 'finished';
        const winnerUid =
          applied.next.result === 'white_win'
            ? match.whiteUid
            : applied.next.result === 'black_win'
            ? match.blackUid
            : '';

        const matchPath = `chess_matches/${match.matchId}`;
        try {
          await updateDoc(doc(db, 'chess_matches', match.matchId), {
            fen: applied.next.fen,
            lastMove: applied.move.uci,
            moveLog: nextLog.slice(-3900),
            turn: applied.next.turn,
            moveCount: match.moveCount + 1,
            status: isFinished ? 'finished' : 'active',
            result: applied.next.result,
            resultReason: applied.next.resultReason,
            winnerUid,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.UPDATE, matchPath);
          } catch {
            setUiStatus('Move could not be saved. Verify it is your turn.');
          }
        }
        return;
      }

      // AI or Local Pass-and-Play
      if (mode === 'ai' && (cur.turn !== 'w' || botThinkingRef.current)) return;
      const applied = applyChessMove(cur, fromSq, toSq, promo);
      if (!applied) return;

      if (isExtraEquipped(loadProgression(), 'chess-marble-obsidian')) {
        soundEngine.playExtraCue('chess-marble-obsidian');
      } else {
        soundEngine.play(applied.move.captured ? 'hit' : 'drop');
      }
      if (applied.next.inCheck) triggerGamepadRumble('damage');
      else if (applied.move.captured) triggerGamepadRumble('hit');
      setSelectedSq(null);
      setHintSquares(null);
      setPendingPromo(null);
      setChessState(applied.next);
      setMoveHistory((prev) => [...prev, applied.move.san]);

      if (applied.next.status === 'finished') {
        triggerGamepadRumble('win');
        handleReportLocalOutcome(applied.next, mode, botTier);
        return;
      }

      if (mode === 'ai' && applied.next.turn === 'b') {
        setBotThinking(true);
        const depth = botTier === 'master' ? 3 : botTier === 'club' ? 2 : 1;
        botTimerRef.current = window.setTimeout(() => {
          const latest = chessStateRef.current;
          const aiMove = chooseChessBotMove(latest, depth);
          setBotThinking(false);
          if (!aiMove) return;
          const aiApplied = applyUciMove(latest, aiMove.uci);
          if (!aiApplied) return;
          if (isExtraEquipped(loadProgression(), 'chess-marble-obsidian')) {
            soundEngine.playExtraCue('chess-marble-obsidian');
          } else {
            soundEngine.play(aiApplied.move.captured ? 'hit' : 'drop');
          }
          if (aiApplied.next.inCheck) triggerGamepadRumble('damage');
          else if (aiApplied.move.captured) triggerGamepadRumble('hit');
          setChessState(aiApplied.next);
          setMoveHistory((prev) => [...prev, aiApplied.move.san]);
          if (aiApplied.next.status === 'finished') {
            triggerGamepadRumble('win');
            handleReportLocalOutcome(aiApplied.next, 'ai', botTier);
          }
        }, 420);
      }
    },
    [botTier, handleReportLocalOutcome]
  );

  const handleSquareClick = useCallback(
    (sq: number) => {
      if (phaseRef.current !== 'active') return;
      const cur = chessStateRef.current;
      if (cur.status === 'finished') return;

      const mode = playModeRef.current;
      if (mode === 'ai' && (cur.turn !== 'w' || botThinkingRef.current)) return;
      if (mode === 'online') {
        const match = activeMatchRef.current;
        const curUser = userRef.current;
        if (!match || !curUser || match.status !== 'active') return;
        const myColor: PieceColor | null =
          match.whiteUid === curUser.uid ? 'w' : match.blackUid === curUser.uid ? 'b' : null;
        if (myColor !== cur.turn) return;
      }

      const sel = selectedSqRef.current;
      const legal = legalMovesRef.current;

      if (sel !== null) {
        const targetMoves = legal.filter((m) => m.to === sq);
        if (targetMoves.length > 0) {
          if (targetMoves.some((m) => m.promotion)) {
            setPendingPromo({ from: sel, to: sq });
            return;
          }
          void commitMove(sel, sq);
          return;
        }
      }

      const clickedPiece = cur.board[sq];
      if (clickedPiece && clickedPiece.color === cur.turn) {
        if (sel === sq) {
          setSelectedSq(null);
        } else {
          soundEngine.play('click');
          setSelectedSq(sq);
        }
      } else {
        setSelectedSq(null);
      }
    },
    [commitMove]
  );

  const handleSquareClickRef = useRef(handleSquareClick);
  handleSquareClickRef.current = handleSquareClick;

  // Online Actions: Sign In / Create / Join / Resign / Cancel
  const handleSignIn = async () => {
    setUiStatus(null);
    if (onRequestSignIn) {
      onRequestSignIn();
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      setUiStatus('Sign-in was cancelled or blocked by popup settings.');
    }
  };

  const handleCreateRoom = async () => {
    if (!auth.currentUser) return;
    setLobbyBusy(true);
    setUiStatus(null);
    const roomCode = generateRoomCode();
    const uid = auth.currentUser.uid;
    const playerName = sanitizeDisplayName(auth.currentUser);
    const matchPath = `chess_matches/${roomCode}`;

    const newMatch = {
      matchId: roomCode,
      roomCode,
      fen: STARTING_FEN,
      lastMove: '',
      moveLog: '',
      turn: 'w' as PieceColor,
      status: 'waiting' as const,
      result: 'ongoing' as const,
      resultReason: '',
      whiteUid: createSide === 'w' ? uid : '',
      blackUid: createSide === 'b' ? uid : '',
      whiteName: createSide === 'w' ? playerName : '',
      blackName: createSide === 'b' ? playerName : '',
      createdBy: uid,
      winnerUid: '',
      moveCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'chess_matches', roomCode), newMatch);
      reportedOutcomeRef.current = false;
      setActiveMatchId(roomCode);
      setCameraSide(createSide);
      setCameraPresetRef.current(createSide);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, matchPath);
      } catch {
        setUiStatus('Could not create room. Please try again.');
      }
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleJoinRoom = async (rawCode: string) => {
    if (!auth.currentUser) return;
    const roomCode = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,16}$/.test(roomCode)) {
      setUiStatus('Enter a valid room code (e.g. BRD-AB12).');
      return;
    }

    setLobbyBusy(true);
    setUiStatus(null);
    const uid = auth.currentUser.uid;
    const playerName = sanitizeDisplayName(auth.currentUser);
    const matchPath = `chess_matches/${roomCode}`;
    const ref = doc(db, 'chess_matches', roomCode);

    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        setUiStatus(`No table found with code ${roomCode}.`);
        setLobbyBusy(false);
        return;
      }
      const data = snap.data() as OnlineMatchDoc;

      // Rejoin if already seated
      if (data.whiteUid === uid || data.blackUid === uid) {
        reportedOutcomeRef.current = data.status === 'finished';
        setActiveMatchId(roomCode);
        setLobbyBusy(false);
        return;
      }

      if (data.status !== 'waiting') {
        setUiStatus('This match is already active or finished.');
        setLobbyBusy(false);
        return;
      }

      const patch =
        data.whiteUid === ''
          ? { whiteUid: uid, whiteName: playerName, status: 'active', updatedAt: serverTimestamp() }
          : { blackUid: uid, blackName: playerName, status: 'active', updatedAt: serverTimestamp() };

      await updateDoc(ref, patch);
      reportedOutcomeRef.current = false;
      setActiveMatchId(roomCode);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, matchPath);
      } catch {
        setUiStatus('Unable to join table — it may have already started.');
      }
    } finally {
      setLobbyBusy(false);
    }
  };

  const handleResignOrLeave = async () => {
    if (!activeMatch || !user) {
      setActiveMatchId(null);
      setActiveMatch(null);
      return;
    }
    const matchPath = `chess_matches/${activeMatch.matchId}`;
    const ref = doc(db, 'chess_matches', activeMatch.matchId);
    try {
      if (activeMatch.status === 'waiting' && activeMatch.createdBy === user.uid) {
        await deleteDoc(ref);
      } else if (activeMatch.status === 'active') {
        const iAmWhite = activeMatch.whiteUid === user.uid;
        await updateDoc(ref, {
          status: 'finished',
          result: iAmWhite ? 'black_win' : 'white_win',
          resultReason: iAmWhite ? 'White resigned' : 'Black resigned',
          winnerUid: iAmWhite ? activeMatch.blackUid : activeMatch.whiteUid,
          updatedAt: serverTimestamp(),
        });
        return;
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, matchPath);
      } catch {
        // Fallback exit to lobby
      }
    }
    setActiveMatchId(null);
    setActiveMatch(null);
    void refreshLobby();
  };

  const handleCopyCode = (code: string, kind: 'code' | 'link' = 'code') => {
    const text =
      kind === 'link' && typeof window !== 'undefined'
        ? buildRoomInviteUrl(window.location.origin, 'grand-chess', code)
        : code;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedCode(kind);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  useEffect(() => {
    if (
      playMode === 'online' &&
      authReady &&
      user &&
      initialRoomCode &&
      !activeMatchId &&
      autoJoinedChessRef.current !== initialRoomCode
    ) {
      autoJoinedChessRef.current = initialRoomCode;
      void handleJoinRoom(initialRoomCode);
    }
  });

  const resetLocalMatch = () => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    const startSec = TIME_CONTROL_SECONDS[timeControl];
    setChessState(createInitialChessState());
    setMoveHistory([]);
    setSelectedSq(null);
    setHintSquares(null);
    setPendingPromo(null);
    setBotThinking(false);
    setWhiteClockSec(startSec);
    setBlackClockSec(startSec);
    reportedOutcomeRef.current = false;
  };

  const handleRequestHint = () => {
    if (playMode === 'online' || botThinking || chessState.status !== 'active') return;
    if (playMode === 'ai' && chessState.turn !== 'w') return;
    const hint = getBestHintMove(chessState, 2);
    if (!hint) return;
    soundEngine.play('click');
    setSelectedSq(hint.from);
    setHintSquares({ from: hint.from, to: hint.to, san: hint.san });
  };

  // Trigger render whenever React board state changes
  useEffect(() => {
    requestRenderRef.current();
  }, [chessState, selectedSq, legalMovesForSelection, hintSquares]);

  // 3D Staunton Chessboard Scene
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const studio = createStudioScene(mount, {
      backgroundColor: 0x0b0e14,
      fogColor: 0x13161f,
      fogExp2: 0.012,
      exposure: 1.06,
      envTheme: 'warm-parlor',
      bloom: { strength: 0.22, radius: 0.35, threshold: 0.9 },
    });
    const { scene, renderer, maxAnisotropy } = studio;
    renderer.domElement.setAttribute('data-testid', 'grand-chess-canvas');

    const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 90);
    const getCameraDistanceScale = () => {
      const aspect = mount.clientWidth / Math.max(1, mount.clientHeight);
      return aspect < 1 ? Math.min(1.58, 1.06 / Math.max(0.65, aspect)) : 1.0;
    };
    const initialScale = getCameraDistanceScale();
    camera.position.set(0, 10.2 * initialScale, 11.4 * initialScale);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.25, 0);
    controls.enableDamping = !studio.isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 8.5;
    controls.maxDistance = 24;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.update();

    setCameraPresetRef.current = (side: 'w' | 'b' | 'top') => {
      const distMul = getCameraDistanceScale();
      if (side === 'w') {
        camera.position.set(0, 10.2 * distMul, 11.4 * distMul);
      } else if (side === 'b') {
        camera.position.set(0, 10.2 * distMul, -11.4 * distMul);
      } else {
        camera.position.set(0, 15.2 * distMul, 0.01);
      }
      controls.target.set(0, 0.25, 0);
      controls.update();
      requestRenderRef.current();
    };

    // Studio Lighting
    const hemi = new THREE.HemisphereLight(0xfff7ed, 0x1e293b, 0.78);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.65);
    keyLight.position.set(7.5, 13.5, 8.5);
    if (!studio.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -6.5;
      keyLight.shadow.camera.right = 6.5;
      keyLight.shadow.camera.top = 6.5;
      keyLight.shadow.camera.bottom = -6.5;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.78);
    rimLight.position.set(-9, 6, -8);
    scene.add(rimLight);

    // Warm Grandmaster Salon Hardwood Table & Parlor Felt Runner
    const salonWoodPbr = createWoodPBRTextures('#3d2516', '#211209', maxAnisotropy, 6, 6);
    const tableMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 46),
      new THREE.MeshStandardMaterial({
        map: salonWoodPbr.map,
        normalMap: salonWoodPbr.normalMap,
        roughnessMap: salonWoodPbr.roughnessMap,
        roughness: 0.62,
        metalness: 0.06,
      })
    );
    tableMesh.rotation.x = -Math.PI * 0.5;
    tableMesh.position.y = -0.35;
    tableMesh.receiveShadow = true;
    scene.add(tableMesh);

    // Walnut & Brass Beveled Board Plinth + Corner Brackets + Side Felt Trays
    const mats = createChessMaterialPack();
    const initialFinish = getCabinetFinish(loadProgression().selectedThemeId);
    let walnutPlinthPbr = createWoodPBRTextures(
      initialFinish.woodBaseHex,
      initialFinish.woodStreakHex,
      maxAnisotropy,
      2,
      2
    );
    const walnutFrameMat = new THREE.MeshPhysicalMaterial({
      map: walnutPlinthPbr.map,
      normalMap: walnutPlinthPbr.normalMap,
      roughnessMap: walnutPlinthPbr.roughnessMap,
      color: initialFinish.trimTintHex,
      roughness: 0.36,
      metalness: 0.06,
      clearcoat: 0.5,
      clearcoatRoughness: 0.22,
    });
    const applyChessExtras = (prog: ReturnType<typeof loadProgression>, finishHex: number) => {
      const marbleSet = isExtraEquipped(prog, 'chess-marble-obsidian');
      mats.ivory.color.setHex(marbleSet ? 0xf8fafc : 0xdccdb4);
      mats.ivory.roughness = marbleSet ? 0.14 : 0.36;
      mats.ivory.clearcoat = marbleSet ? 0.94 : 0.32;
      mats.ivory.needsUpdate = true;

      mats.ebony.color.setHex(marbleSet ? 0x0b1120 : 0x1b2029);
      mats.ebony.roughness = marbleSet ? 0.1 : 0.28;
      mats.ebony.metalness = marbleSet ? 0.36 : 0.08;
      mats.ebony.clearcoat = marbleSet ? 1.0 : 0.58;
      mats.ebony.needsUpdate = true;

      mats.brass.color.setHex(marbleSet ? 0xf5d07a : finishHex);
    };
    applyChessExtras(loadProgression(), initialFinish.metalHex);
    const unsubFinish = subscribeProgression((prog) => {
      const f = getCabinetFinish(prog.selectedThemeId);
      const nextPbr = createWoodPBRTextures(f.woodBaseHex, f.woodStreakHex, maxAnisotropy, 2, 2);
      walnutFrameMat.map = nextPbr.map;
      walnutFrameMat.normalMap = nextPbr.normalMap;
      walnutFrameMat.roughnessMap = nextPbr.roughnessMap;
      walnutFrameMat.color.setHex(f.trimTintHex);
      walnutFrameMat.needsUpdate = true;
      walnutPlinthPbr.map.dispose();
      walnutPlinthPbr.normalMap.dispose();
      walnutPlinthPbr.roughnessMap.dispose();
      walnutPlinthPbr = nextPbr;
      applyChessExtras(prog, f.metalHex);
      requestRenderRef.current();
    });
    const plinth = new THREE.Mesh(createBeveledBox(9.7, 0.48, 9.7, 0.08, 2), walnutFrameMat);
    plinth.position.y = -0.1;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const brassTrim = new THREE.Mesh(createBeveledBox(8.58, 0.29, 8.58, 0.04, 2), mats.brass);
    brassTrim.position.y = 0.01;
    scene.add(brassTrim);

    // Brass corner inlays & felt-lined capture trays beside board
    const cornerGeo = createBeveledBox(0.55, 0.5, 0.55, 0.04, 1);
    for (const [cx, cz] of [
      [-4.65, -4.65],
      [4.65, -4.65],
      [-4.65, 4.65],
      [4.65, 4.65],
    ] as [number, number][]) {
      const cb = new THREE.Mesh(cornerGeo, mats.brass);
      cb.position.set(cx, -0.09, cz);
      scene.add(cb);
    }
    for (const side of [-1, 1]) {
      const trayRim = new THREE.Mesh(createBeveledBox(1.5, 0.16, 6.2, 0.05, 2), walnutFrameMat);
      trayRim.position.set(side * 6.0, -0.27, 0);
      const trayFelt = new THREE.Mesh(createBeveledBox(1.16, 0.06, 5.8, 0.02, 1), mats.felt);
      trayFelt.position.set(side * 6.0, -0.2, 0);
      scene.add(trayRim, trayFelt);
    }

    // 64 Maple & Walnut Wood Squares with grain relief normals
    const lightPbr = createWoodTilePBR(true, maxAnisotropy);
    const darkPbr = createWoodTilePBR(false, maxAnisotropy);
    const lightTex = lightPbr.map as THREE.CanvasTexture;
    const darkTex = darkPbr.map as THREE.CanvasTexture;
    const lightSqMat = new THREE.MeshStandardMaterial({
      map: lightTex,
      normalMap: lightPbr.normalMap,
      roughness: 0.38,
      metalness: 0.04,
    });
    const darkSqMat = new THREE.MeshStandardMaterial({
      map: darkTex,
      normalMap: darkPbr.normalMap,
      roughness: 0.4,
      metalness: 0.04,
    });
    const sqGeo = new THREE.BoxGeometry(SQ_SIZE, 0.16, SQ_SIZE);

    const squareMeshes: THREE.Mesh[] = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = r * 8 + f;
        const isLight = (r + f) % 2 === 0;
        const mesh = new THREE.Mesh(sqGeo, isLight ? lightSqMat : darkSqMat);
        const { x, z } = sqToWorld(sq);
        mesh.position.set(x, 0.08, z);
        mesh.receiveShadow = true;
        mesh.userData.square = sq;
        scene.add(mesh);
        squareMeshes.push(mesh);
      }
    }

    // Coordinate Strips (A-H & 1-8)
    const filesTex = createCoordinateStripTexture(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], maxAnisotropy);
    const ranksTex = createCoordinateStripTexture(['8', '7', '6', '5', '4', '3', '2', '1'], maxAnisotropy);
    const coordGeo = new THREE.PlaneGeometry(8 * SQ_SIZE, 0.5);
    const filesMat = new THREE.MeshBasicMaterial({ map: filesTex, transparent: true });
    const ranksMat = new THREE.MeshBasicMaterial({ map: ranksTex, transparent: true });

    const filesSouth = new THREE.Mesh(coordGeo, filesMat);
    filesSouth.rotation.x = -Math.PI * 0.5;
    filesSouth.position.set(0, 0.15, 4.52);
    const ranksWest = new THREE.Mesh(coordGeo, ranksMat);
    ranksWest.rotation.x = -Math.PI * 0.5;
    ranksWest.rotation.z = -Math.PI * 0.5;
    ranksWest.position.set(-4.52, 0.15, 0);
    scene.add(filesSouth, ranksWest);

    // Visual Square Markers (Selection, Last Move, Check, Legal Moves)
    const selBorder = new THREE.Mesh(
      new THREE.RingGeometry(0.41, 0.5, 4),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
    );
    selBorder.rotation.x = -Math.PI * 0.5;
    selBorder.rotation.z = Math.PI * 0.25;
    selBorder.position.y = BOARD_TOP_Y + 0.032;
    selBorder.visible = false;

    const lastFromMarker = new THREE.Mesh(
      new THREE.PlaneGeometry(SQ_SIZE * 0.94, SQ_SIZE * 0.94),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
    );
    lastFromMarker.rotation.x = -Math.PI * 0.5;
    lastFromMarker.position.y = BOARD_TOP_Y + 0.024;
    lastFromMarker.visible = false;

    const lastToMarker = lastFromMarker.clone();
    lastToMarker.visible = false;

    const checkMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.49, 24),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide })
    );
    checkMarker.rotation.x = -Math.PI * 0.5;
    checkMarker.position.y = BOARD_TOP_Y + 0.034;
    checkMarker.visible = false;

    const hintFromMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.47, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    hintFromMarker.rotation.x = -Math.PI * 0.5;
    hintFromMarker.position.y = BOARD_TOP_Y + 0.036;
    hintFromMarker.visible = false;

    const hintToMarker = hintFromMarker.clone();
    hintToMarker.visible = false;

    scene.add(selBorder, lastFromMarker, lastToMarker, checkMarker, hintFromMarker, hintToMarker);

    // Legal Target Dots / Capture Rings Pool (up to 28)
    const dotGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.03, 18);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.88 });
    const capRingGeo = new THREE.RingGeometry(0.36, 0.46, 24);
    const capRingMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, side: THREE.DoubleSide });

    const moveDots: THREE.Mesh[] = [];
    const capRings: THREE.Mesh[] = [];
    for (let i = 0; i < 28; i++) {
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.visible = false;
      scene.add(dot);
      moveDots.push(dot);

      const cr = new THREE.Mesh(capRingGeo, capRingMat);
      cr.rotation.x = -Math.PI * 0.5;
      cr.visible = false;
      scene.add(cr);
      capRings.push(cr);
    }

    // Piece Management
    const pieceGeos = createSharedPieceGeometries();
    const pieceVisuals = new Map<number, VisualPiece>();
    let lastBoardFingerprint = '';

    const syncBoardToMeshes = () => {
      const s = chessStateRef.current;

      // Sync highlights
      const sel = selectedSqRef.current;
      if (sel !== null) {
        const p = sqToWorld(sel);
        selBorder.position.x = p.x;
        selBorder.position.z = p.z;
        selBorder.visible = true;
      } else {
        selBorder.visible = false;
      }

      if (s.lastMove) {
        const pf = sqToWorld(s.lastMove.from);
        const pt = sqToWorld(s.lastMove.to);
        lastFromMarker.position.set(pf.x, BOARD_TOP_Y + 0.024, pf.z);
        lastToMarker.position.set(pt.x, BOARD_TOP_Y + 0.024, pt.z);
        lastFromMarker.visible = true;
        lastToMarker.visible = true;
      } else {
        lastFromMarker.visible = false;
        lastToMarker.visible = false;
      }

      if (s.inCheck) {
        const kSq = findKingSquare(s.board, s.turn);
        if (kSq >= 0) {
          const pk = sqToWorld(kSq);
          checkMarker.position.set(pk.x, BOARD_TOP_Y + 0.034, pk.z);
          checkMarker.visible = true;
        }
      } else {
        checkMarker.visible = false;
      }

      const hintSq = hintSquaresRef.current;
      if (hintSq) {
        const hf = sqToWorld(hintSq.from);
        const ht = sqToWorld(hintSq.to);
        hintFromMarker.position.set(hf.x, BOARD_TOP_Y + 0.036, hf.z);
        hintToMarker.position.set(ht.x, BOARD_TOP_Y + 0.036, ht.z);
        hintFromMarker.visible = true;
        hintToMarker.visible = true;
      } else {
        hintFromMarker.visible = false;
        hintToMarker.visible = false;
      }

      const legal = legalMovesRef.current;
      const seenTargets = new Set<number>();
      let dIdx = 0;
      let cIdx = 0;
      for (const m of legal) {
        if (seenTargets.has(m.to)) continue;
        seenTargets.add(m.to);
        const pos = sqToWorld(m.to);
        if (m.captured) {
          if (cIdx < capRings.length) {
            capRings[cIdx].position.set(pos.x, BOARD_TOP_Y + 0.03, pos.z);
            capRings[cIdx].visible = true;
            cIdx++;
          }
        } else {
          if (dIdx < moveDots.length) {
            moveDots[dIdx].position.set(pos.x, BOARD_TOP_Y + 0.03, pos.z);
            moveDots[dIdx].visible = true;
            dIdx++;
          }
        }
      }
      for (let i = dIdx; i < moveDots.length; i++) moveDots[i].visible = false;
      for (let i = cIdx; i < capRings.length; i++) capRings[i].visible = false;

      if (s.fen === lastBoardFingerprint) return;
      const isFreshBoard = lastBoardFingerprint === '' || s.fen.startsWith(STARTING_FEN.split(' ')[0]);
      lastBoardFingerprint = s.fen;

      // Preserve smooth slide when a piece moved from s.lastMove.from -> s.lastMove.to
      const movedFrom = !isFreshBoard && s.lastMove ? s.lastMove.from : -1;
      const movedTo = !isFreshBoard && s.lastMove ? s.lastMove.to : -1;
      const reusedFromVisual =
        movedFrom >= 0 && movedTo >= 0 ? pieceVisuals.get(movedFrom) : undefined;

      // Remove old meshes that are gone or replaced
      const nextMap = new Map<number, VisualPiece>();
      for (let sq = 0; sq < 64; sq++) {
        const p = s.board[sq];
        if (!p) continue;
        const target = sqToWorld(sq);

        if (sq === movedTo && reusedFromVisual && reusedFromVisual.color === p.color && reusedFromVisual.type === p.type) {
          reusedFromVisual.startX = reusedFromVisual.x;
          reusedFromVisual.startZ = reusedFromVisual.z;
          reusedFromVisual.targetX = target.x;
          reusedFromVisual.targetZ = target.z;
          reusedFromVisual.animT = 0;
          reusedFromVisual.isKnight = p.type === 'n';
          nextMap.set(sq, reusedFromVisual);
          pieceVisuals.delete(movedFrom);
          continue;
        }

        const existing = pieceVisuals.get(sq);
        if (existing && existing.type === p.type && existing.color === p.color) {
          existing.targetX = target.x;
          existing.targetZ = target.z;
          nextMap.set(sq, existing);
          pieceVisuals.delete(sq);
          continue;
        }

        const group = buildStauntonPieceMesh(p.type, p.color, pieceGeos, mats, !studio.isSoftwareGl);
        const startPos =
          sq === movedTo && movedFrom >= 0 ? sqToWorld(movedFrom) : target;
        group.position.set(startPos.x, BOARD_TOP_Y, startPos.z);
        scene.add(group);
        nextMap.set(sq, {
          key: `${sq}-${p.color}${p.type}`,
          group,
          type: p.type,
          color: p.color,
          x: startPos.x,
          y: BOARD_TOP_Y,
          z: startPos.z,
          startX: startPos.x,
          startZ: startPos.z,
          targetX: target.x,
          targetZ: target.z,
          animT: sq === movedTo && movedFrom >= 0 ? 0 : 1,
          isKnight: p.type === 'n',
        });
      }

      // Clean up captured / displaced old meshes
      for (const stale of pieceVisuals.values()) {
        scene.remove(stale.group);
      }
      pieceVisuals.clear();
      for (const [sq, vp] of nextMap.entries()) {
        pieceVisuals.set(sq, vp);
      }
    };

    const controller = studio.createOnDemandController((dt) => {
      syncBoardToMeshes();
      const damped = controls.update();
      let animating = damped;

      for (const vp of pieceVisuals.values()) {
        if (vp.animT < 1) {
          vp.animT = Math.min(1, vp.animT + dt * 4.8);
          const ease = 1 - Math.pow(1 - vp.animT, 3);
          vp.x = vp.startX + (vp.targetX - vp.startX) * ease;
          vp.z = vp.startZ + (vp.targetZ - vp.startZ) * ease;
          vp.y = BOARD_TOP_Y + (vp.isKnight ? Math.sin(vp.animT * Math.PI) * 0.72 : Math.sin(vp.animT * Math.PI) * 0.14);
          vp.group.position.set(vp.x, vp.y, vp.z);
          animating = true;
        }
      }

      studio.render(camera);
      return animating;
    });

    requestRenderRef.current = controller.requestRender;
    controls.addEventListener('change', controller.requestRender);

    // Raycasting for Square Picking (distinguishes click vs OrbitControls drag)
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 7) return; // User orbited camera

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(squareMeshes, false);
      if (hits.length > 0) {
        const sq = hits[0].object.userData.square as number | undefined;
        if (typeof sq === 'number') {
          handleSquareClickRef.current(sq);
          controller.requestRender();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const updateSize = () => {
      studio.resize(mount.clientWidth, mount.clientHeight, camera);
      controller.requestRender();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);
    controller.requestRender();

    return () => {
      unsubFinish();
      requestRenderRef.current = () => {};
      controller.dispose();
      controls.dispose();
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      walnutPlinthPbr.map.dispose();
      walnutPlinthPbr.normalMap.dispose();
      walnutPlinthPbr.roughnessMap.dispose();
      lightTex.dispose();
      darkTex.dispose();
      filesTex.dispose();
      ranksTex.dispose();
      studio.dispose();
    };
  }, []);

  const captured = useMemo(() => getCapturedPieces(chessState.board), [chessState.board]);
  const advantage = useMemo(() => evaluateBoardAdvantage(chessState), [chessState]);

  const turnBadge = useMemo(() => {
    if (chessState.status === 'finished') {
      return chessState.result === 'white_win'
        ? `White Wins · ${chessState.resultReason}`
        : chessState.result === 'black_win'
        ? `Black Wins · ${chessState.resultReason}`
        : `Draw · ${chessState.resultReason}`;
    }
    if (playMode === 'online') {
      if (!activeMatch) return 'Online Lobby';
      if (activeMatch.status === 'waiting') return 'Waiting for Opponent...';
      const mySide = user?.uid === activeMatch.whiteUid ? 'w' : user?.uid === activeMatch.blackUid ? 'b' : null;
      if (mySide) {
        return chessState.turn === mySide ? 'Your Turn' : "Opponent's Turn";
      }
      return chessState.turn === 'w' ? 'White to Move' : 'Black to Move';
    }
    if (playMode === 'ai') {
      if (botThinking) return 'Engine Thinking...';
      return chessState.turn === 'w' ? 'Your Turn (White)' : 'Bot Turn (Black)';
    }
    return chessState.turn === 'w' ? 'White to Move' : 'Black to Move';
  }, [chessState, playMode, activeMatch, user, botThinking]);

  const movePairs = useMemo(() => {
    const pairs: { num: number; w: string; b?: string }[] = [];
    for (let i = 0; i < moveHistory.length; i += 2) {
      pairs.push({
        num: i / 2 + 1,
        w: moveHistory[i],
        b: moveHistory[i + 1],
      });
    }
    return pairs;
  }, [moveHistory]);

  return (
    <div className="w-full h-full bg-[#0B0E14] text-slate-100 flex flex-col lg:flex-row pt-14 sm:pt-16 pb-3 px-3 sm:px-5 gap-3 sm:gap-4 overflow-y-auto lg:overflow-hidden">
      {/* Left/Center: 3D Staunton Board Stage */}
      <div className="shrink-0 lg:shrink lg:flex-1 flex flex-col gap-2.5">
        {/* Compact Top Bar: Mode Tabs + Turn Status + Camera Angles */}
        <div className="bg-[#141923] border border-white/12 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <span
              className={`w-3.5 h-3.5 rounded-full border ${
                chessState.turn === 'w'
                  ? 'bg-[#F4ECDD] border-white'
                  : 'bg-[#1D232D] border-slate-400'
              }`}
              aria-hidden="true"
            />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                {chessState.inCheck && chessState.status === 'active' ? 'Check!' : 'Board State'}
              </div>
              <div className="text-sm font-semibold text-white">{turnBadge}</div>
            </div>
          </div>

          {/* Mode Switcher */}
          <div role="tablist" aria-label="board session mode" className="flex items-center gap-1 p-1 bg-[#0C1018] border border-white/10 rounded-lg">
            {(
              [
                { id: 'ai', label: 'vs AI Bot' },
                { id: 'local', label: 'Local 2-Seat' },
                { id: 'online', label: 'Online 2P' },
              ] as { id: ChessPlayMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={playMode === m.id}
                onClick={() => {
                  setPlayMode(m.id);
                  setUiStatus(null);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  playMode === m.id
                    ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Camera View Presets */}
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'w', label: 'White' },
                { id: 'b', label: 'Black' },
                { id: 'top', label: 'Top' },
              ] as const
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setCameraSide(v.id);
                  setCameraPresetRef.current(v.id);
                }}
                className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                  cameraSide === v.id
                    ? 'bg-slate-200 text-[#0B0E14] border-white'
                    : 'bg-[#19202D] text-slate-300 border-white/10 hover:text-white'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* 3D Canvas Container */}
        <div className="relative h-[330px] sm:h-[420px] lg:h-auto lg:flex-1 rounded-2xl overflow-hidden border border-white/12 bg-[#0B0E14] shadow-2xl">
          <div ref={mountRef} className="w-full h-full" />

          {/* Pawn Promotion Picker */}
          {pendingPromo && (
            <div className="absolute inset-0 bg-[#070A10]/80 flex items-center justify-center p-4 z-20">
              <div className="bg-[#151B26] border border-white/20 rounded-xl p-5 shadow-2xl text-center">
                <p className="text-xs uppercase tracking-wider text-amber-400 mb-1">Pawn Promotion</p>
                <p className="text-sm font-semibold text-white mb-4">Choose promotion piece</p>
                <div className="grid grid-cols-4 gap-2.5">
                  {(['q', 'r', 'b', 'n'] as PromoPiece[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void commitMove(pendingPromo.from, pendingPromo.to, p)}
                      className="w-14 h-14 rounded-lg bg-[#1E2636] hover:bg-amber-500 hover:text-[#0B0E14] border border-white/15 text-3xl flex items-center justify-center transition-colors cursor-pointer"
                    >
                      {PIECE_UNICODE[chessState.turn][p]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Sidebar: Online Lobby / Bot Controls, Captured Material & Move Log */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-[#141923] border border-white/12 rounded-2xl p-4 flex flex-col gap-3.5 lg:max-h-full overflow-y-auto">
        {playMode === 'ai' && (
          <div className="pb-3 border-b border-white/10">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                Engine Strength
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRequestHint}
                  disabled={botThinking || chessState.turn !== 'w' || chessState.status !== 'active'}
                  className="px-2 py-1 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 border border-sky-400/30 rounded text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Lightbulb className="w-3 h-3" />
                  Hint
                </button>
                <button
                  type="button"
                  onClick={resetLocalMatch}
                  className="px-2.5 py-1 bg-[#1D2534] hover:bg-[#273145] rounded text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  New
                </button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'casual', label: 'Casual' },
                  { id: 'club', label: 'Club' },
                  { id: 'master', label: 'Master' },
                ] as { id: BotTier; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setBotTier(t.id);
                    resetLocalMatch();
                  }}
                  className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    botTier === t.id
                      ? 'studio-accent-btn border-transparent font-semibold'
                      : 'bg-[#0E131D] text-slate-300 border-white/10 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {playMode === 'local' && (
          <div className="pb-3 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-amber-400" />
              Same-Device Local 2-Seat
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleRequestHint}
                disabled={chessState.status !== 'active'}
                className="px-2 py-1 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 border border-sky-400/30 rounded text-[11px] font-semibold text-sky-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <Lightbulb className="w-3 h-3" />
                Hint
              </button>
              <button
                type="button"
                onClick={resetLocalMatch}
                className="px-2.5 py-1 bg-[#1D2534] hover:bg-[#273145] rounded text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
          </div>
        )}

        {/* Position Evaluation & Optional Time Control (AI / Local) */}
        <div className="bg-[#0E131D] border border-white/10 rounded-xl p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Evaluation</span>
            <span className="font-mono font-bold text-slate-100 tabular-nums">
              {advantage.label}
              {hintSquares ? ` · Suggested: ${hintSquares.san}` : ''}
            </span>
          </div>
          <div className="h-2.5 rounded bg-[#232A38] overflow-hidden flex border border-white/10">
            <div
              className="h-full bg-[#F4ECDD] transition-all duration-300"
              style={{ width: `${advantage.whitePercent}%` }}
            />
          </div>

          {playMode !== 'online' && (
            <div className="pt-2 border-t border-white/10 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Clock
                </span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'untimed', label: 'Off' },
                      { id: 'blitz3', label: '3m' },
                      { id: 'rapid10', label: '10m' },
                    ] as { id: TimeControl; label: string }[]
                  ).map((tc) => (
                    <button
                      key={tc.id}
                      type="button"
                      onClick={() => setTimeControl(tc.id)}
                      className={`px-2 py-0.5 text-[11px] rounded font-medium cursor-pointer ${
                        timeControl === tc.id
                          ? 'studio-accent-btn font-semibold'
                          : 'bg-[#19202D] text-slate-300 hover:text-white'
                      }`}
                    >
                      {tc.label}
                    </button>
                  ))}
                </div>
              </div>
              {timeControl !== 'untimed' && (
                <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                  <div
                    className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between ${
                      chessState.turn === 'w' && chessState.status === 'active'
                        ? 'bg-[#F4ECDD]/12 border-amber-400/50 text-white'
                        : 'bg-[#141A26] border-white/10 text-slate-400'
                    }`}
                  >
                    <span>White</span>
                    <span className="font-bold tabular-nums">{formatClock(whiteClockSec)}</span>
                  </div>
                  <div
                    className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between ${
                      chessState.turn === 'b' && chessState.status === 'active'
                        ? 'bg-amber-500/12 border-amber-400/50 text-white'
                        : 'bg-[#141A26] border-white/10 text-slate-400'
                    }`}
                  >
                    <span>Black</span>
                    <span className="font-bold tabular-nums">{formatClock(blackClockSec)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {playMode === 'online' && (
          <div className="pb-3 border-b border-white/10 flex flex-col gap-2.5">
            {!user ? (
              <div className="bg-[#0E131D] border border-white/10 rounded-xl p-3.5">
                <p className="text-xs text-slate-300 mb-3 leading-relaxed">
                  Sign in with email or Google to host live 3D chess tables, share room codes, and play real-time shared rooms.
                </p>
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="w-full py-2.5 px-3 bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-bold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign in / Create Account
                </button>
              </div>
            ) : !activeMatch ? (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 truncate font-medium">
                    Signed in as <strong className="text-white">{sanitizeDisplayName(user)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => void signOut(auth)}
                    className="text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <LogOut className="w-3 h-3" />
                    Sign out
                  </button>
                </div>

                {/* Create New Online Room */}
                <div className="bg-[#0E131D] border border-white/10 rounded-xl p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Host Table
                    </span>
                    <div className="flex items-center gap-1">
                      {(['w', 'b'] as PieceColor[]).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCreateSide(c)}
                          className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                            createSide === c
                              ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                              : 'bg-[#19202D] text-slate-300'
                          }`}
                        >
                          {c === 'w' ? 'White' : 'Black'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={lobbyBusy}
                    onClick={() => void handleCreateRoom()}
                    className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0E14] text-xs font-bold rounded-lg cursor-pointer"
                  >
                    Create Room &amp; Get Code
                  </button>
                </div>

                {/* Join by Room Code */}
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
                    placeholder="BRD-XXXX"
                    maxLength={16}
                    className="flex-1 px-2.5 py-2 bg-[#0E131D] border border-white/15 rounded-lg font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={lobbyBusy || !joinCodeInput.trim()}
                    className="px-3 py-2 bg-[#1D2636] hover:bg-[#283449] disabled:opacity-40 text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Join
                  </button>
                </form>

                {/* Open Tables List */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Open &amp; Active Tables
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshLobby()}
                      className="text-[11px] text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>
                  {onlineMatches.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">No open tables yet — host one above!</p>
                  ) : (
                    <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                      {onlineMatches.map((m) => {
                        const mine = m.whiteUid === user.uid || m.blackUid === user.uid;
                        const hostLabel = m.whiteName || m.blackName || 'Operator';
                        return (
                          <button
                            key={m.matchId}
                            type="button"
                            onClick={() => void handleJoinRoom(m.roomCode)}
                            className="w-full px-2.5 py-2 bg-[#0E131D] hover:bg-[#192233] border border-white/10 rounded-lg flex items-center justify-between text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-bold text-amber-300">{m.roomCode}</div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {mine ? 'Your match' : `Host: ${hostLabel}`} · {m.status}
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold text-white bg-[#232D42] px-2 py-1 rounded">
                              {mine ? 'Open' : 'Join'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Inside Live Online Match */
              <div className="bg-[#0E131D] border border-white/10 rounded-xl p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">Room Code</div>
                    <div className="font-mono text-sm font-bold text-amber-400">{activeMatch.roomCode}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyCode(activeMatch.roomCode, 'code')}
                      className="px-2 py-1.5 bg-[#1B2334] hover:bg-[#253047] rounded-lg text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedCode === 'code' ? 'Copied' : 'Code'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(activeMatch.roomCode, 'link')}
                      className="px-2 py-1.5 bg-[#1B2334] hover:bg-[#253047] rounded-lg text-[11px] font-medium text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      {copiedCode === 'link' ? 'Copied' : 'Invite'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-white/10">
                  <div>
                    <div className="text-[10px] text-slate-400">White</div>
                    <div className="font-medium text-white truncate">
                      {activeMatch.whiteName || 'Waiting...'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Black</div>
                    <div className="font-medium text-white truncate">
                      {activeMatch.blackName || 'Waiting...'}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  {activeMatch.status !== 'finished' ? (
                    <button
                      type="button"
                      onClick={() => void handleResignOrLeave()}
                      className="flex-1 py-1.5 px-2.5 bg-[#26171C] hover:bg-red-900/70 border border-red-400/25 rounded-lg text-[11px] font-semibold text-red-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Shield className="w-3 h-3" />
                      {activeMatch.status === 'active'
                        ? 'Resign'
                        : activeMatch.createdBy === user.uid
                        ? 'Cancel Room'
                        : 'Leave Table'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={lobbyBusy}
                        onClick={() => void handleCreateRoom()}
                        className="flex-1 py-1.5 px-2.5 bg-amber-500 hover:bg-amber-400 text-[#0B0E14] rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Rematch Room
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMatchId(null);
                          setActiveMatch(null);
                        }}
                        className="flex-1 py-1.5 px-2.5 bg-[#1B2334] hover:bg-[#253047] text-slate-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                      >
                        Lobby
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {uiStatus && (
              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2.5 py-2">
                {uiStatus}
              </p>
            )}
          </div>
        )}

        {/* Captured Pieces & Material Advantage */}
        <div className="bg-[#0E131D] border border-white/10 rounded-xl p-3 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">White Captures</span>
            <span className="font-mono text-amber-300">
              {captured.materialDiff > 0 ? `+${captured.materialDiff}` : ''}
            </span>
          </div>
          <div className="min-h-[22px] text-lg leading-none text-slate-200 tracking-wide">
            {captured.capturedByWhite.length > 0
              ? captured.capturedByWhite.map((p, i) => <span key={i}>{PIECE_UNICODE.b[p]}</span>)
              : <span className="text-xs text-slate-600">—</span>}
          </div>

          <div className="flex items-center justify-between text-xs pt-1.5 border-t border-white/10">
            <span className="text-slate-400">Black Captures</span>
            <span className="font-mono text-amber-300">
              {captured.materialDiff < 0 ? `+${Math.abs(captured.materialDiff)}` : ''}
            </span>
          </div>
          <div className="min-h-[22px] text-lg leading-none text-slate-200 tracking-wide">
            {captured.capturedByBlack.length > 0
              ? captured.capturedByBlack.map((p, i) => <span key={i}>{PIECE_UNICODE.w[p]}</span>)
              : <span className="text-xs text-slate-600">—</span>}
          </div>
        </div>

        {/* Move History */}
        <div className="flex-1 min-h-[110px] bg-[#0E131D] border border-white/10 rounded-xl p-3 flex flex-col">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">Move Log</div>
          {movePairs.length === 0 ? (
            <p className="text-xs text-slate-500">Click any piece to view legal moves. Drag to orbit 3D board.</p>
          ) : (
            <div className="overflow-y-auto max-h-44 flex flex-col gap-1 font-mono text-xs">
              {movePairs.map((pair) => (
                <div key={pair.num} className="grid grid-cols-[28px_1fr_1fr] gap-2 py-0.5 border-b border-white/5">
                  <span className="text-slate-500 tabular-nums">{pair.num}.</span>
                  <span className="text-slate-100">{pair.w}</span>
                  <span className="text-slate-300">{pair.b ?? ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
