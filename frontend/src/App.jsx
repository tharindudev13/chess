import { useState, useCallback, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import Workspace from './components/Layout/Workspace';
import NavTabs from './components/Layout/NavTabs';
import BoardPanel from './components/Board/BoardPanel';
import MatchArena from './components/Arena/MatchArena';
import NextMoveTerminal from './components/Terminal/NextMoveTerminal';
import ReviewPanel from './components/Review/ReviewPanel';
import CoachCommentary from './components/Review/CoachCommentary';
import { useChessGame } from './hooks/useChessGame';
import { useToast } from './components/ui/Toast';
import { evaluateFen } from './utils/stockfishAnalyzer';

const TAB_VARIANTS = {
  enter: { opacity: 0, y: 12 },
  center: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -12 },
};

const ACTIVE_TAB_STORAGE_KEY = 'chess-review-active-tab';

export default function App() {
  const [activeTab, setActiveTab] = useState(() => {
    const savedTab = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    return ['arena', 'terminal', 'review'].includes(savedTab) ? savedTab : 'arena';
  });
  const [evaluation, setEvaluation] = useState(null);
  const [evaluationFen, setEvaluationFen] = useState(null);
  const [hintSquares, setHintSquares] = useState(null);
  const [moveBadge, setMoveBadge] = useState(null);
  const [boardOrientation, setBoardOrientation] = useState('white');
  const [playerColor, setPlayerColor] = useState('white');
  const [matchMode, setMatchMode] = useState('bot');
  const [reviewPlayers, setReviewPlayers] = useState({ white: null, black: null });
  const [isMatchActive, setIsMatchActive] = useState(false);
  const [reviewBoardVisible, setReviewBoardVisible] = useState(false);
  const [selectedReviewMove, setSelectedReviewMove] = useState(null);
  const [mobileTimeline, setMobileTimeline] = useState(null);
  const [gameOverReason, setGameOverReason] = useState(null);
  const [timeoutColor, setTimeoutColor] = useState(null);
  const [reviewPgn, setReviewPgn] = useState(null);
  const [linkedUsername, setLinkedUsername] = useState(localStorage.getItem('chesscom_username') || '');
  const { addToast, ToastContainer } = useToast();

  const {
    fen,
    game,
    history,
    lastMove,
    turn,
    gameStatus,
    isGameOver,
    makeMove,
    makeMoveUci,
    getLegalMoves,
    loadFen,
    reset,
  } = useChessGame();

  // Restrict "Next Move" tab strictly to username "tharindudev"
  const showNextMove = linkedUsername.trim().toLowerCase() === 'tharindudev';

  useEffect(() => {
    localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
  }, [activeTab]);

  useEffect(() => {
    localStorage.removeItem('gemini_api_key');
  }, []);

  // Automatically fall back to arena if user loses authorization for terminal
  useEffect(() => {
    if (activeTab === 'terminal' && !showNextMove) {
      setActiveTab('arena');
    }
  }, [activeTab, showNextMove]);

  // Clear board highlights & badges when switching tabs
  const handleTabChange = useCallback((tab) => {
    setHintSquares(null);
    setMoveBadge(null);
    setMobileTimeline(null);
    setSelectedReviewMove(null);
    if (tab === 'review') {
      setEvaluation(null);
      setEvaluationFen(null);
    }
    setActiveTab(tab);
  }, []);

  // Automatically update Stockfish position evaluation whenever the board FEN changes (debounced 150ms)
  useEffect(() => {
    const matchUsesLocalEngine = activeTab === 'arena'
      && isMatchActive
      && matchMode === 'bot';
    if (activeTab === 'review' || matchUsesLocalEngine || gameOverReason || isGameOver()) {
      return undefined;
    }
    let isMounted = true;
    const controller = new AbortController();
    setEvaluationFen(null);
    const timer = setTimeout(() => {
      evaluateFen(fen, 12, controller.signal)
        .then((result) => {
          if (isMounted) {
            setEvaluation({
              evalCp: result.evalCp,
              normalizedEval: result.evalCp / 100,
              mateIn: result.mateIn,
              type: result.mateIn === null ? 'cp' : 'mate',
            });
            setEvaluationFen(fen);
          }
        })
        .catch((error) => {
          if (isMounted && error.name !== 'AbortError') {
            addToast(`Local Stockfish evaluation failed: ${error.message}`, 'error');
          }
        });
    }, 150);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [fen, activeTab, isMatchActive, matchMode, gameOverReason, isGameOver, addToast]);

  const handleLocalEvaluationChange = useCallback((nextEvaluation, evaluatedFen) => {
    setEvaluation(nextEvaluation);
    setEvaluationFen(evaluatedFen);
  }, []);

  // Handle piece drop on board
  const handlePieceDrop = useCallback(
    (sourceSquare, targetSquare) => {
      const move = makeMove(sourceSquare, targetSquare);
      if (move) {
        setHintSquares(null);
        setMoveBadge(null);
        return true;
      }
      return false;
    },
    [makeMove]
  );

  // Handle move execution from Match Arena
  const handleEngineMove = useCallback(
    (moveUci) => {
      const move = makeMoveUci(moveUci);
      if (move) {
        setHintSquares(null);
        setMoveBadge(null);
      }
    },
    [makeMoveUci]
  );

  // Handle reset game
  const handleReset = useCallback(() => {
    reset();
    setEvaluation(null);
    setEvaluationFen(null);
    setHintSquares(null);
    setMoveBadge(null);
    setGameOverReason(null);
    setTimeoutColor(null);
    setPlayerColor('white');
    setBoardOrientation('white');
  }, [reset]);

  // Handle clock timeout
  const handleTimeout = useCallback((color) => {
    setGameOverReason('timeout');
    setTimeoutColor(color);
  }, []);

  const handleGameEnd = useCallback((reason) => {
    setGameOverReason(reason);
  }, []);

  const handleReviewCurrentGame = useCallback(() => {
    const pgn = game.pgn();
    if (!pgn) {
      addToast?.('There are no moves to review yet.', 'info');
      return;
    }
    localStorage.removeItem('chess-active-review-v1');
    setReviewPgn(pgn);
    handleTabChange('review');
  }, [game, addToast, handleTabChange]);

  const consumeReviewPgn = useCallback(() => {
    setReviewPgn(null);
  }, []);

  // Handle hint squares from Next Move Terminal
  const handleHintSquares = useCallback((squares) => {
    setHintSquares(squares);
  }, []);

  // Handle loading specific FEN (from review timeline or terminal)
  const handleLoadFen = useCallback((newFen) => {
    loadFen(newFen);
  }, [loadFen]);

  const currentTurn = turn();
  const isOver = isGameOver() || Boolean(gameOverReason);
  const isGameOverNow = useCallback(() => isOver, [isOver]);
  const playerTurnColor = playerColor === 'white' ? 'w' : 'b';
  const allowBoardMoves = !isOver && (
    activeTab !== 'arena'
    || !isMatchActive
    || matchMode !== 'bot'
    || currentTurn === playerTurnColor
  );
  const getPlayerDisplay = (color) => {
    const savedPlayer = activeTab === 'review'
      ? reviewPlayers[color === 'w' ? 'white' : 'black']
      : null;
    if (typeof savedPlayer === 'string') return { name: savedPlayer, rating: null };
    return {
      name: savedPlayer?.name || (color === 'w' ? 'White' : 'Black'),
      rating: savedPlayer?.rating ?? null,
    };
  };
  const topPlayerColor = boardOrientation === 'black' ? 'w' : 'b';
  const bottomPlayerColor = boardOrientation === 'black' ? 'b' : 'w';
  const topPlayer = getPlayerDisplay(topPlayerColor);
  const bottomPlayer = getPlayerDisplay(bottomPlayerColor);
  const boardVisible = activeTab === 'review'
    ? reviewBoardVisible
    : activeTab === 'terminal' || (activeTab === 'arena' && isMatchActive);

  return (
    <>
      <ToastContainer />
      <Workspace
        boardVisible={boardVisible}
        isReview={activeTab === 'review'}
        headerAction={activeTab === 'review' && (
          <button
            type="button"
            onClick={() => handleTabChange('arena')}
            className="flex items-center gap-1.5 rounded-md border border-[#2e2e2e] bg-[#1e1e1e] px-2.5 py-1.5 text-xs font-medium text-[#d4d4d8] transition-colors hover:bg-[#262626] hover:text-[#f3f4f6]"
          >
            <ArrowLeft size={14} />
            Back
          </button>
        )}
        leftColumn={boardVisible && (
          <BoardPanel
            fen={fen}
            evaluation={evaluation}
            onPieceDrop={handlePieceDrop}
            boardOrientation={boardOrientation}
            getLegalMoves={getLegalMoves}
            hintSquares={hintSquares}
            lastMove={activeTab === 'review'
              ? moveBadge?.from_square && moveBadge?.to_square
                ? { from: moveBadge.from_square, to: moveBadge.to_square }
                : null
              : lastMove}
            moveBadge={moveBadge}
            allowMoves={allowBoardMoves}
            showAnimations
            turn={currentTurn}
            topPlayer={topPlayer}
            topPlayerColor={topPlayerColor}
            bottomPlayer={bottomPlayer}
            bottomPlayerColor={bottomPlayerColor}
            isReview={activeTab === 'review'}
            isOver={isOver}
            mobileCoach={selectedReviewMove
              ? <CoachCommentary move={selectedReviewMove} />
              : null}
            mobileTimeline={mobileTimeline}
          />
        )}
        rightColumn={
          <>
            {/* Tab Navigation */}
            {activeTab !== 'review' && (
              <NavTabs
                activeTab={activeTab}
                onTabChange={handleTabChange}
                showNextMove={showNextMove}
              />
            )}

            {/* Tab Content */}
            <AnimatePresence mode="wait">
              {activeTab === 'arena' && (
                <motion.div
                  key="arena"
                  variants={TAB_VARIANTS}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                >
                  <MatchArena
                    fen={fen}
                    evaluation={evaluation}
                    evaluationFen={evaluationFen}
                    turn={turn}
                    gameStatus={gameStatus}
                    isGameOver={isGameOverNow}
                    onMakeMove={handleEngineMove}
                    onReset={handleReset}
                    onTimeout={handleTimeout}
                    onGameEnd={handleGameEnd}
                    onReviewGame={handleReviewCurrentGame}
                    onGameActiveChange={setIsMatchActive}
                    onGameModeChange={setMatchMode}
                    onPlayerColorChange={setPlayerColor}
                    onBoardOrientationChange={setBoardOrientation}
                    onLocalEvaluationChange={handleLocalEvaluationChange}
                    playerColor={playerColor}
                    moveCount={history.length}
                    gameOverReason={gameOverReason}
                    timeoutColor={timeoutColor}
                    addToast={addToast}
                  />
                </motion.div>
              )}

              {activeTab === 'terminal' && showNextMove && (
                <motion.div
                  key="terminal"
                  variants={TAB_VARIANTS}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                >
                  <NextMoveTerminal
                    fen={fen}
                    onLoadFen={handleLoadFen}
                    onOrientationChange={setBoardOrientation}
                    onHintSquares={handleHintSquares}
                    addToast={addToast}
                  />
                </motion.div>
              )}

              {activeTab === 'review' && (
                <motion.div
                  key="review"
                  variants={TAB_VARIANTS}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                >
                  <ReviewPanel
                    onBack={() => handleTabChange('arena')}
                    initialPgn={reviewPgn}
                    initialPgnPlayerColor={playerColor}
                    onInitialPgnConsumed={consumeReviewPgn}
                    onLoadFen={handleLoadFen}
                    onEvaluationChange={setEvaluation}
                    onLoadBadge={setMoveBadge}
                    onOrientationChange={setBoardOrientation}
                    onPlayersChange={setReviewPlayers}
                    onUsernameChange={setLinkedUsername}
                    onBoardVisibilityChange={setReviewBoardVisible}
                    onSelectedMoveChange={setSelectedReviewMove}
                    onMobileTimelineChange={setMobileTimeline}
                    boardOrientation={boardOrientation}
                    addToast={addToast}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </>
        }
      />
    </>
  );
}
