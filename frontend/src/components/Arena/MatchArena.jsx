import { useState, useCallback, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  Bot,
  Check,
  Eye,
  Flag,
  Handshake,
  RotateCcw,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import WindowFrame from '../Layout/WindowFrame';
import PreGameSetup from './PreGameSetup';
import ChessClock from './ChessClock';
import { getEngineMove, getEngineSuggestion } from '../../api';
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
  playerColor,
  moveCount,
  gameOverReason,
  addToast,
}) {
  const [gameMode, setGameMode] = useState('bot');
  const [isSetup, setIsSetup] = useState(true);
  const [timeControl, setTimeControl] = useState(null);
  const [isEngineThinking, setIsEngineThinking] = useState(false);
  const [isEvaluatingDraw, setIsEvaluatingDraw] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [drawOfferDisabledUntil, setDrawOfferDisabledUntil] = useState(0);
  const hasTriggeredRef = useRef(false);
  const engineAbortRef = useRef(null);
  const drawAbortRef = useRef(null);
  const fenRef = useRef(fen);
  const gameIsOver = isGameOver() || Boolean(gameOverReason);
  const gameOverRef = useRef(gameIsOver);
  fenRef.current = fen;
  gameOverRef.current = gameIsOver;

  const aiColor = playerColor === 'white' ? 'b' : 'w';
  const userColor = playerColor === 'white' ? 'w' : 'b';

  const cancelEngineRequest = useCallback(() => {
    const controller = engineAbortRef.current;
    engineAbortRef.current = null;
    controller?.abort();
    setIsEngineThinking(false);
  }, []);

  const cancelDrawRequest = useCallback(() => {
    const controller = drawAbortRef.current;
    drawAbortRef.current = null;
    controller?.abort();
    setIsEvaluatingDraw(false);
  }, []);

  const triggerEngine = useCallback(async () => {
    if (engineAbortRef.current || gameOverRef.current) return;
    const controller = new AbortController();
    const requestFen = fenRef.current;
    engineAbortRef.current = controller;
    hasTriggeredRef.current = true;
    setIsEngineThinking(true);

    try {
      await abortableDelay(350 + Math.random() * 200, controller.signal);
      if (
        controller.signal.aborted
        || gameOverRef.current
        || fenRef.current !== requestFen
      ) return;

      const data = await getEngineMove(requestFen, { signal: controller.signal });
      if (
        !controller.signal.aborted
        && !gameOverRef.current
        && fenRef.current === requestFen
        && data.move
      ) {
        onMakeMove(data.move);
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        addToast?.(`Engine Error: ${error.message}`, 'error');
      }
    } finally {
      if (engineAbortRef.current === controller) {
        engineAbortRef.current = null;
        setIsEngineThinking(false);
      }
    }
  }, [onMakeMove, addToast]);

  useEffect(() => {
    if (
      gameMode === 'bot'
      && !isSetup
      && turn() === aiColor
      && !gameIsOver
      && !isEngineThinking
      && !hasTriggeredRef.current
    ) {
      triggerEngine();
    }
  }, [fen, gameMode, isSetup, aiColor, gameIsOver, isEngineThinking, turn, triggerEngine]);

  useEffect(() => {
    if (turn() === userColor) {
      hasTriggeredRef.current = false;
    }
  }, [fen, turn, userColor]);

  useEffect(() => {
    if (gameIsOver) {
      cancelEngineRequest();
      cancelDrawRequest();
      setConfirmResign(false);
    }
  }, [gameIsOver, cancelEngineRequest, cancelDrawRequest]);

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
    setDrawOfferDisabledUntil(0);
    hasTriggeredRef.current = false;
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
    setDrawOfferDisabledUntil(0);
    hasTriggeredRef.current = false;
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
    if (gameOverRef.current || isEvaluatingDraw || moveCount < drawOfferDisabledUntil) return;

    const controller = new AbortController();
    const requestFen = fenRef.current;
    drawAbortRef.current = controller;
    setIsEvaluatingDraw(true);

    try {
      let currentEvaluation = evaluationFen === requestFen ? evaluation : null;
      if (!currentEvaluation) {
        const response = await getEngineSuggestion({
          fen: requestFen,
          color: playerColor,
          signal: controller.signal,
        });
        currentEvaluation = response.evaluation;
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
    playerColor,
    aiColor,
    cancelEngineRequest,
    onGameEnd,
    addToast,
  ]);

  const cooldownMoves = Math.max(0, drawOfferDisabledUntil - moveCount);
  const status = gameStatus();
  const gameOverMessage = gameOverReason === 'resigned'
    ? 'You resigned — Stockfish wins.'
    : gameOverReason === 'draw_agreed'
      ? 'Draw agreed — your offer was accepted.'
      : gameOverReason === 'timeout'
        ? 'Time expired — the game is over.'
        : status === 'checkmate'
          ? (turn() === aiColor ? 'You win by checkmate.' : 'Stockfish wins by checkmate.')
          : status === 'stalemate' || status === 'draw'
            ? 'The game is drawn.'
            : 'Game over.';

  return (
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

              {gameMode === 'bot' && gameIsOver && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-3 rounded-xl border border-white/10 bg-bg-surface/70 p-3"
                  role="status"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                    {gameOverReason === 'draw_agreed'
                      ? <Handshake size={16} className="text-accent-cyan" />
                      : <AlertTriangle size={16} className="text-accent-amber" />}
                    {gameOverMessage}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleReset}
                      className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-accent-green/25 bg-accent-green/10 px-3 py-2 text-xs font-semibold text-accent-green transition-colors hover:bg-accent-green/15"
                    >
                      <RotateCcw size={14} />
                      Play Again
                    </button>
                    <button
                      type="button"
                      onClick={onReviewGame}
                      disabled={moveCount === 0}
                      className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-border-glass bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Eye size={14} />
                      Review Game
                    </button>
                  </div>
                </motion.div>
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
                      onClick={triggerEngine}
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
  );
}
