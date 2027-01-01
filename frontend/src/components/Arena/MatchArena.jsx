import { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bot,
  Check,
  Clock3,
  Flag,
  Handshake,
  RotateCcw,
  Swords,
  Users,
  Zap,
  X,
} from 'lucide-react';
import WindowFrame from '../Layout/WindowFrame';
import PreGameSetup from './PreGameSetup';
import ChessClock from './ChessClock';
import { evaluateFen } from '../../utils/stockfishAnalyzer';
import { getEvaluationSign, isMateEvaluation } from '../../utils/formatEvaluation';

function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    const rejectAbort = () => {
      const error = new Error('The request was aborted.');
      error.name = 'AbortError';
      reject(error);
    };

    if (signal.aborted) {
      rejectAbort();
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      rejectAbort();
    };
    signal.addEventListener('abort', abort, { once: true });
  });
}

function getWhiteEvaluationPawns(evaluation) {
  if (!evaluation) return null;
  if (isMateEvaluation(evaluation)) {
    const sign = getEvaluationSign(evaluation);
    return sign === 0 ? null : sign * Infinity;
  }

  const score = Number(
    evaluation.normalizedEval
    ?? (evaluation.value ?? evaluation.evalCp) / 100,
  );
  return Number.isFinite(score) ? score : null;
}

export default function MatchArena({
  fen,
  evaluation,
  evaluationFen,
  turn,
  gameStatus,
  isGameOver,
  onMakeMove,
  onReset,
  onTimeout,
  onGameEnd,
  onReviewGame,
  onGameActiveChange,
  onGameModeChange,
  onPlayerColorChange,
  onBoardOrientationChange,
  onLocalEvaluationChange,
  playerColor,
  moveCount,
  gameOverReason,
  timeoutColor,
  addToast,
}) {
  const [gameMode, setGameMode] = useState('bot');
  const [isSetup, setIsSetup] = useState(true);
  const [timeControl, setTimeControl] = useState(null);
  const [isEngineThinking, setIsEngineThinking] = useState(false);
  const [isAnalyzingPosition, setIsAnalyzingPosition] = useState(false);
  const [isEvaluatingDraw, setIsEvaluatingDraw] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [isResultModalOpen, setIsResultModalOpen] = useState(false);
  const [drawOfferDisabledUntil, setDrawOfferDisabledUntil] = useState(0);
  const engineAbortRef = useRef(null);
  const analyzedFenRef = useRef(null);
  const drawAbortRef = useRef(null);
  const fenRef = useRef(fen);
  const gameIsOver = isGameOver() || Boolean(gameOverReason);
  const gameOverRef = useRef(gameIsOver);
  fenRef.current = fen;
  gameOverRef.current = gameIsOver;

  const aiColor = playerColor === 'white' ? 'b' : 'w';
  const userColor = playerColor === 'white' ? 'w' : 'b';

  useEffect(() => () => {
    engineAbortRef.current?.abort();
    drawAbortRef.current?.abort();
    engineAbortRef.current = null;
    drawAbortRef.current = null;
  }, []);

  const cancelEngineRequest = useCallback(() => {
    const controller = engineAbortRef.current;
    engineAbortRef.current = null;
    controller?.abort();
    analyzedFenRef.current = null;
    setIsAnalyzingPosition(false);
    setIsEngineThinking(false);
  }, []);

  const cancelDrawRequest = useCallback(() => {
    const controller = drawAbortRef.current;
    drawAbortRef.current = null;
    controller?.abort();
    setIsEvaluatingDraw(false);
  }, []);

  const triggerEngine = useCallback(async (force = false) => {
    if (engineAbortRef.current || gameOverRef.current) return;
    const controller = new AbortController();
    const requestFen = fenRef.current;
    const aiToMove = turn() === aiColor;
    if (!force && analyzedFenRef.current === requestFen) return;
    engineAbortRef.current = controller;
    analyzedFenRef.current = requestFen;
    setIsAnalyzingPosition(true);
    setIsEngineThinking(aiToMove);

    try {
      if (aiToMove) {
        await abortableDelay(350 + Math.random() * 200, controller.signal);
      }
      if (
        controller.signal.aborted
        || gameOverRef.current
        || fenRef.current !== requestFen
      ) return;

      const result = await evaluateFen(requestFen, 12, controller.signal);
      if (
        !controller.signal.aborted
        && !gameOverRef.current
        && fenRef.current === requestFen
      ) {
        const nextEvaluation = {
          evalCp: result.evalCp,
          normalizedEval: result.evalCp / 100,
          mateIn: result.mateIn,
          type: result.mateIn === null ? 'cp' : 'mate',
        };
        onLocalEvaluationChange?.(nextEvaluation, requestFen);
        if (aiToMove && result.bestMove) {
          onMakeMove(result.bestMove);
        }
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        analyzedFenRef.current = null;
        addToast?.(`Local Stockfish analysis failed: ${error.message}`, 'error');
      }
    } finally {
      if (engineAbortRef.current === controller) {
        engineAbortRef.current = null;
        setIsAnalyzingPosition(false);
        setIsEngineThinking(false);
      }
    }
  }, [turn, aiColor, onMakeMove, onLocalEvaluationChange, addToast]);

  useEffect(() => {
    if (
      gameMode === 'bot'
      && !isSetup
      && !gameIsOver
    ) {
      triggerEngine();
    }
  }, [fen, gameMode, isSetup, gameIsOver, triggerEngine]);

  useEffect(() => {
    if (gameIsOver) {
      cancelEngineRequest();
      cancelDrawRequest();
      setConfirmResign(false);
      setIsResultModalOpen(true);
    }
  }, [gameIsOver, cancelEngineRequest, cancelDrawRequest]);

  useEffect(() => {
    if (!isResultModalOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsResultModalOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isResultModalOpen]);

  const handleStartGame = useCallback((time, mode, colorChoice) => {
    cancelEngineRequest();
    cancelDrawRequest();
    const resolvedColor = colorChoice === 'random'
      ? (Math.random() < 0.5 ? 'white' : 'black')
      : colorChoice;
    const nextColor = mode === 'bot' ? resolvedColor : 'white';
    setTimeControl(time);
    setGameMode(mode);
    setIsSetup(false);
    setConfirmResign(false);
    setIsResultModalOpen(false);
    setDrawOfferDisabledUntil(0);
    analyzedFenRef.current = null;
    onReset();
    onGameModeChange?.(mode);
    onPlayerColorChange?.(nextColor);
    onBoardOrientationChange?.(nextColor);
    onGameActiveChange?.(true);
  }, [
    cancelEngineRequest,
    cancelDrawRequest,
    onGameModeChange,
    onPlayerColorChange,
    onBoardOrientationChange,
    onGameActiveChange,
    onReset,
  ]);

  const handleReset = useCallback(() => {
    cancelEngineRequest();
    cancelDrawRequest();
    setIsSetup(true);
    setConfirmResign(false);
    setIsResultModalOpen(false);
    setDrawOfferDisabledUntil(0);
    analyzedFenRef.current = null;
    onGameActiveChange?.(false);
    onReset();
  }, [cancelEngineRequest, cancelDrawRequest, onReset, onGameActiveChange]);

  const handleResign = useCallback(() => {
    if (!confirmResign) {
      setConfirmResign(true);
      return;
    }
    cancelEngineRequest();
    cancelDrawRequest();
    setConfirmResign(false);
    onGameEnd?.('resigned');
  }, [confirmResign, cancelEngineRequest, cancelDrawRequest, onGameEnd]);

  const handleOfferDraw = useCallback(async () => {
    if (
      gameOverRef.current
      || isEvaluatingDraw
      || isAnalyzingPosition
      || moveCount < drawOfferDisabledUntil
    ) return;

    const controller = new AbortController();
    const requestFen = fenRef.current;
    drawAbortRef.current = controller;
    setIsEvaluatingDraw(true);

    try {
      let currentEvaluation = evaluationFen === requestFen ? evaluation : null;
      if (!currentEvaluation) {
        const result = await evaluateFen(requestFen, 12, controller.signal);
        currentEvaluation = {
          evalCp: result.evalCp,
          normalizedEval: result.evalCp / 100,
          mateIn: result.mateIn,
          type: result.mateIn === null ? 'cp' : 'mate',
        };
        onLocalEvaluationChange?.(currentEvaluation, requestFen);
      }

      if (
        controller.signal.aborted
        || gameOverRef.current
        || fenRef.current !== requestFen
      ) return;

      const whiteScore = getWhiteEvaluationPawns(currentEvaluation);
      if (whiteScore === null) {
        throw new Error('Could not evaluate the current position.');
      }
      const aiScore = aiColor === 'w' ? whiteScore : -whiteScore;
      const accepted = aiScore <= -1.5
        || (Math.abs(aiScore) < 1.5 && Math.random() < 0.5);

      if (accepted) {
        cancelEngineRequest();
        onGameEnd?.('draw_agreed');
      } else {
        setDrawOfferDisabledUntil(moveCount + 2);
        addToast?.('Draw offer declined — Stockfish wants to play on.', 'info');
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        addToast?.(`Could not evaluate draw offer: ${error.message}`, 'error');
      }
    } finally {
      if (drawAbortRef.current === controller) {
        drawAbortRef.current = null;
        setIsEvaluatingDraw(false);
      }
    }
  }, [
    isEvaluatingDraw,
    moveCount,
    drawOfferDisabledUntil,
    evaluationFen,
    evaluation,
    aiColor,
    isAnalyzingPosition,
    cancelEngineRequest,
    onLocalEvaluationChange,
    onGameEnd,
    addToast,
  ]);

  const handleReviewGame = useCallback(() => {
    cancelEngineRequest();
    cancelDrawRequest();
    onGameActiveChange?.(false);
    onReviewGame?.();
  }, [cancelEngineRequest, cancelDrawRequest, onGameActiveChange, onReviewGame]);

  const handleRematch = useCallback(() => {
    cancelEngineRequest();
    cancelDrawRequest();
    setConfirmResign(false);
    setIsResultModalOpen(false);
    setDrawOfferDisabledUntil(0);
    analyzedFenRef.current = null;
    onReset();
    onGameModeChange?.(gameMode);
    onPlayerColorChange?.(playerColor);
    onBoardOrientationChange?.(playerColor);
    onGameActiveChange?.(true);
    setIsSetup(false);
  }, [
    cancelEngineRequest,
    cancelDrawRequest,
    onReset,
    onGameModeChange,
    gameMode,
    onPlayerColorChange,
    playerColor,
    onBoardOrientationChange,
    onGameActiveChange,
  ]);

  const cooldownMoves = Math.max(0, drawOfferDisabledUntil - moveCount);
  const status = gameStatus();
  const isDrawResult = gameOverReason === 'draw_agreed'
    || status === 'stalemate'
    || status === 'draw';
  const userWon = gameOverReason === 'timeout'
    ? timeoutColor !== userColor
    : status === 'checkmate' && turn() === aiColor;
  const resultTitle = isDrawResult
    ? '🤝 Draw'
    : userWon
      ? '🏆 You Won!'
      : '⚔️ You Lost';
  const resultReason = gameOverReason === 'resigned'
    ? 'By Resignation'
    : gameOverReason === 'draw_agreed'
      ? 'Draw Agreed'
      : gameOverReason === 'timeout'
        ? 'On Time'
        : status === 'checkmate'
          ? 'By Checkmate'
          : status === 'stalemate'
            ? 'Stalemate'
            : status === 'draw'
              ? 'Draw'
              : 'Game Complete';
  const timeControlLabel = timeControl
    ? `${Math.floor(timeControl / 60)} min`
    : 'Unlimited';
  const resultCoachLine = isDrawResult
    ? 'Well fought! Let us check where either side could have pushed for a win.'
    : userWon
      ? 'Nice! Let us review how you secured that win.'
      : 'Tough match! Let us review the key turning points together.';

  return (
    <>
      <WindowFrame title="Match Arena" icon={<Swords size={16} />}>
        <div className="p-4 space-y-4">
        <AnimatePresence mode="wait">
          {isSetup ? (
            <motion.div
              key="setup"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
            >
              <PreGameSetup
                gameMode={gameMode}
                onGameModeChange={(mode) => {
                  setGameMode(mode);
                  onGameModeChange?.(mode);
                }}
                onStart={handleStartGame}
              />
            </motion.div>
          ) : (
            <motion.div
              key="playing"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.25 }}
              className="space-y-4"
            >
              <div className="flex items-center gap-2">
                <span className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold font-heading tracking-wider ${
                  gameMode === 'bot'
                    ? 'bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/20'
                    : 'bg-accent-green/10 text-accent-green border border-accent-green/20'
                }`}>
                  {gameMode === 'bot' ? <Bot size={12} /> : <Users size={12} />}
                  {gameMode === 'bot' ? 'VS MACHINE' : 'PASS & PLAY'}
                </span>
                {gameMode === 'bot' && (
                  <span className="text-xs text-text-muted">
                    Playing {playerColor}
                  </span>
                )}
              </div>

              <ChessClock
                timeControl={timeControl}
                turn={turn()}
                gameStatus={status}
                isGameOver={gameIsOver}
                onTimeout={onTimeout}
              />

              {gameMode === 'bot' && isEngineThinking && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-accent-cyan/5 border border-accent-cyan/15"
                >
                  <div className="w-3 h-3 border-2 border-accent-cyan border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs text-accent-cyan font-mono">Stockfish thinking...</span>
                </motion.div>
              )}

              {gameMode === 'bot' && gameIsOver && !isResultModalOpen && (
                <button
                  type="button"
                  onClick={() => setIsResultModalOpen(true)}
                  className="w-full rounded-lg border border-white/10 bg-bg-surface/70 px-3 py-2 text-sm font-semibold text-text-primary hover:bg-white/10"
                >
                  View Game Result
                </button>
              )}

              <div className="space-y-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleResign}
                    disabled={gameMode !== 'bot' || gameIsOver}
                    className={`flex-1 flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      confirmResign
                        ? 'border-red-400/50 bg-red-500/15 text-red-300'
                        : 'border-red-400/25 bg-red-500/5 text-red-300 hover:bg-red-500/10'
                    }`}
                  >
                    <Flag size={14} />
                    {confirmResign ? 'Confirm Resign?' : 'Resign'}
                  </button>
                  <button
                    type="button"
                    onClick={handleOfferDraw}
                    disabled={
                      gameMode !== 'bot'
                      || gameIsOver
                      || isEngineThinking
                      || isAnalyzingPosition
                      || isEvaluatingDraw
                      || cooldownMoves > 0
                    }
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-border-glass bg-bg-surface/50 px-3 py-2.5 text-xs font-semibold text-text-muted transition-colors hover:border-white/15 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isEvaluatingDraw
                      ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      : <Handshake size={14} />}
                    {isEvaluatingDraw
                      ? 'Evaluating...'
                      : cooldownMoves > 0
                        ? `Draw in ${cooldownMoves} moves`
                        : 'Offer Draw'}
                  </button>
                </div>

                <div className="flex gap-2">
                  {gameMode === 'bot' && turn() === aiColor && !gameIsOver && (
                    <button
                      type="button"
                      onClick={() => triggerEngine(true)}
                      disabled={isEngineThinking}
                      className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-accent-cyan/20 bg-accent-cyan/10 px-4 py-2.5 text-sm font-semibold text-accent-cyan transition-all duration-200 hover:bg-accent-cyan/20 disabled:opacity-40"
                    >
                      <Zap size={14} />
                      Trigger Engine
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-border-glass bg-bg-surface px-4 py-2.5 text-sm font-medium text-text-muted transition-all duration-200 hover:border-white/15 hover:text-text-primary"
                  >
                    <RotateCcw size={14} />
                    New Game
                  </button>
                </div>
              </div>

              {!gameIsOver && gameMode === 'bot' && (
                <div className="flex items-center gap-1.5 text-[10px] text-text-dim">
                  <Check size={12} />
                  {userColor === turn() ? 'Your turn' : 'Stockfish to move'}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </WindowFrame>
      {gameMode === 'bot' && gameIsOver && isResultModalOpen && createPortal(
        <motion.div
          className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/70 p-4"
          style={{ zIndex: 1000 }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsResultModalOpen(false);
          }}
          role="presentation"
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="match-result-title"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative my-auto w-[90%] max-w-[360px] space-y-4 rounded-[14px] border p-5 text-[#F3F4F6] shadow-2xl"
            style={{
              background: '#24262B',
              borderColor: 'rgba(255,255,255,0.08)',
              boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
            }}
          >
            <button
              type="button"
              onClick={() => setIsResultModalOpen(false)}
              aria-label="Close game result"
              className="absolute right-3 top-3 rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>

            <header className="space-y-1 pr-5 text-center">
              <h2 id="match-result-title" className="text-xl font-bold tracking-tight">
                {resultTitle}
              </h2>
              <p className="text-xs font-medium text-slate-400">{resultReason}</p>
            </header>

            <div className="flex items-center justify-center gap-2 rounded-lg bg-black/20 px-3 py-2 text-xs font-medium text-slate-300">
              {timeControl ? <Zap size={14} className="text-amber-300" /> : <Clock3 size={14} className="text-slate-400" />}
              <span>{timeControlLabel}</span>
              <span className="text-slate-500">·</span>
              <span>{Math.ceil(moveCount / 2)} Moves</span>
            </div>

            <div className="flex items-start gap-2.5">
              <div className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
                <Bot size={17} />
              </div>
              <div className="relative rounded-xl bg-white px-3 py-2.5 text-xs leading-relaxed text-gray-800 shadow-sm">
                <span
                  aria-hidden="true"
                  className="absolute -left-1 top-3 h-2 w-2 rotate-45 bg-white"
                />
                <span className="relative">{resultCoachLine}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Moves', value: Math.ceil(moveCount / 2), icon: <Swords size={14} /> },
                { label: 'Played As', value: playerColor, icon: <Users size={14} /> },
                { label: 'Mode', value: 'Stockfish', icon: <Bot size={14} /> },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="min-w-0 rounded-lg border border-white/[0.06] bg-[#1D1F23] px-2 py-2 text-center"
                >
                  <div className="mb-1 flex justify-center text-slate-400">{stat.icon}</div>
                  <div className="truncate text-xs font-semibold capitalize text-slate-100">{stat.value}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500">{stat.label}</div>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={handleReviewGame}
                disabled={moveCount === 0}
                className="flex w-full items-center justify-center gap-2 rounded-lg border-b-4 border-emerald-800 bg-[#22C55E] px-4 py-3 text-sm font-bold text-[#102014] transition-colors hover:bg-[#34D66D] active:translate-y-0.5 active:border-b-2 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span aria-hidden="true">★</span>
                Game Review
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-lg border border-white/[0.06] bg-[#32353C] px-3 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-[#3E424B]"
                >
                  New Game
                </button>
                <button
                  type="button"
                  onClick={handleRematch}
                  className="rounded-lg border border-white/[0.06] bg-[#32353C] px-3 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-[#3E424B]"
                >
                  Rematch
                </button>
              </div>
            </div>
          </motion.section>
        </motion.div>,
        document.body,
      )}
    </>
  );
}
