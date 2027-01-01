import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Chess } from 'chess.js';
import {
  MOVE_QUALITY,
  QUALITY_COLORS,
  normalizeMoveQuality,
} from '../../utils/constants';
import {
  ArrowLeft,
  Rocket,
  FileText,
  AlertCircle,
  User,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  RotateCcw,
  Volume2,
  VolumeX,
  BarChart2,
  Sparkles,
  X,
} from 'lucide-react';
import WindowFrame from '../Layout/WindowFrame';
import MoveTimeline from './MoveTimeline';
import CoachCommentary from './CoachCommentary';
import ChessTip from './ChessTip';
import EvaluationGraph from './EvaluationGraph';
import GameResultModal from './GameResultModal';
import SkeletonLoader from '../ui/SkeletonLoader';
import { reviewGame, generateCoaching, fetchUserGames, getCachedHashes } from '../../api';
import {
  analyzeGamePgn,
  evaluateFen,
  terminateStockfishWorker,
} from '../../utils/stockfishAnalyzer';

// SHA-256 hash helper using Web Crypto API (matches backend's hashlib.sha256)
async function sha256(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

const SAMPLE_PGN = `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O`;
const REVIEW_STORAGE_KEY = 'chess-active-review-v1';

function loadSavedReview() {
  const savedReview = localStorage.getItem(REVIEW_STORAGE_KEY);
  if (!savedReview) return null;

  try {
    const parsedReview = JSON.parse(savedReview);
    if (Array.isArray(parsedReview.reviews) && parsedReview.reviews.length > 0 && parsedReview.pgn) {
      return parsedReview;
    }
  } catch (restoreError) {
    console.warn('Saved review could not be restored:', restoreError);
  }
  localStorage.removeItem(REVIEW_STORAGE_KEY);
  return null;
}

const QUALITY_CATEGORIES = [
  { key: MOVE_QUALITY.BOOK, label: 'Book' },
  { key: MOVE_QUALITY.BRILLIANT, label: 'Brilliant' },
  { key: MOVE_QUALITY.GREAT, label: 'Great' },
  { key: MOVE_QUALITY.BEST, label: 'Best' },
  { key: MOVE_QUALITY.EXCELLENT, label: 'Excellent' },
  { key: MOVE_QUALITY.GOOD, label: 'Good' },
  { key: MOVE_QUALITY.INACCURACY, label: 'Inaccuracy' },
  { key: MOVE_QUALITY.MISS, label: 'Miss' },
  { key: MOVE_QUALITY.MISTAKE, label: 'Mistake' },
  { key: MOVE_QUALITY.BLUNDER, label: 'Blunder' },
];

function getGameMetadata(pgn, playerColor, gameDetails, summary, activeUsername) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const headers = chess.header();
  const getPgnElo = (tag) => pgn.match(new RegExp(`\\[${tag}\\s+"(\\d+)"\\]`))?.[1];
  const whiteElo = getPgnElo('WhiteElo') || headers.WhiteElo;
  const blackElo = getPgnElo('BlackElo') || headers.BlackElo;
  const whiteMatchRating = gameDetails?.white?.rating ?? gameDetails?.white_rating;
  const blackMatchRating = gameDetails?.black?.rating ?? gameDetails?.black_rating;
  const getPlayerName = (headerName, matchPlayer, summaryName, fallback) => (
    headerName
    || (typeof matchPlayer === 'string' ? matchPlayer : matchPlayer?.username || matchPlayer?.name)
    || summaryName
    || fallback
  );
  const whitePlayerName = getPlayerName(
    headers.White,
    gameDetails?.white,
    summary?.white_player,
    'White',
  );
  const blackPlayerName = getPlayerName(
    headers.Black,
    gameDetails?.black,
    summary?.black_player,
    'Black',
  );
  const normalizedUsername = String(activeUsername || '').trim().toLocaleLowerCase();
  const matchedUsernameColor = normalizedUsername
    && normalizedUsername === String(whitePlayerName).trim().toLocaleLowerCase()
    ? 'white'
    : normalizedUsername
      && normalizedUsername === String(blackPlayerName).trim().toLocaleLowerCase()
      ? 'black'
      : null;
  const gameDetailsColor = typeof gameDetails?.user_is_white === 'boolean'
    ? gameDetails.user_is_white ? 'white' : 'black'
    : null;
  const color = matchedUsernameColor
    || gameDetailsColor
    || (playerColor === 'black' ? 'black' : playerColor === 'white' ? 'white' : 'white');
  let result = headers.Result || '*';
  if (result === '*') {
    if (chess.isCheckmate()) {
      result = chess.turn() === 'w' ? '0-1' : '1-0';
    } else if (chess.isDraw()) {
      result = '1/2-1/2';
    }
  }
  const declaredOutcome = gameDetails?.user_outcome
    || (result === '1/2-1/2' ? 'draw' : null);
  const winnerColor = result === '1-0'
    ? 'white'
    : result === '0-1'
      ? 'black'
      : declaredOutcome === 'win'
        ? color
        : declaredOutcome === 'loss'
          ? color === 'white' ? 'black' : 'white'
          : null;
  const userOutcome = declaredOutcome
    || (winnerColor ? (winnerColor === color ? 'win' : 'loss') : null);
  const resultLabel = winnerColor
    ? `${winnerColor === 'white' ? 'White' : 'Black'} Won`
    : result === '1/2-1/2' || userOutcome === 'draw'
      ? 'Draw'
      : 'Game Complete';
  const rawReason = gameDetails?.reason_text
    || headers.Termination
    || (chess.isCheckmate()
      ? 'checkmate'
      : chess.isStalemate()
        ? 'stalemate'
        : result === '1/2-1/2'
          ? 'draw'
          : '');
  const reasonLower = rawReason.toLowerCase();
  let reason = '';
  if (reasonLower.includes('checkmate')) reason = 'by Checkmate';
  else if (reasonLower.includes('resign')) reason = 'by Resignation';
  else if (reasonLower.includes('time') || reasonLower.includes('timeout')) reason = 'on Time';
  else if (reasonLower.includes('stalemate')) reason = 'by Stalemate';
  else if (reasonLower.includes('repetition')) reason = 'by Repetition';
  else if (reasonLower.includes('agreement')) reason = 'by Agreement';
  else if (rawReason && reasonLower !== 'normal') {
    reason = `by ${rawReason.replace(/^(won|lost|drawn?)\s+(by|on)\s+/i, '')}`;
  }
  if (!reason && chess.isCheckmate()) reason = 'by Checkmate';
  else if (!reason && chess.isStalemate()) reason = 'by Stalemate';
  else if (!reason && result === '1/2-1/2') reason = 'Draw';

  const matchRating = color === 'white' ? whiteMatchRating : blackMatchRating;
  const pgnRating = color === 'white' ? whiteElo : blackElo;
  const rawRatingChangeCandidates = color === 'white'
    ? [
      headers.WhiteRatingDiff,
      headers.WhiteRatingChange,
      gameDetails?.ratingDiff,
      gameDetails?.rating_diff,
      gameDetails?.white_rating_change,
    ]
    : [
      headers.BlackRatingDiff,
      headers.BlackRatingChange,
      gameDetails?.ratingDiff,
      gameDetails?.rating_diff,
      gameDetails?.black_rating_change,
    ];
  const rawRatingChange = rawRatingChangeCandidates.find((value) => (
    value !== undefined
    && value !== null
    && value !== ''
    && Number.isFinite(Number(value))
  ));
  const ratedHeader = String(headers.Rated || '').trim().toLowerCase();
  const rated = typeof gameDetails?.rated === 'boolean'
    ? gameDetails.rated
    : ratedHeader
      ? ratedHeader === 'true' || ratedHeader === '1'
      : rawRatingChange !== undefined;
  const parsedRatingChange = Number(rawRatingChange);
  const parsedMatchRating = Number(matchRating);
  const parsedPgnRating = Number(pgnRating);
  const ratingValue = matchRating !== undefined
    && matchRating !== null
    && matchRating !== ''
    && Number.isFinite(parsedMatchRating)
    ? parsedMatchRating
    : Number.isFinite(parsedPgnRating)
      ? parsedPgnRating + (Number.isFinite(parsedRatingChange) ? parsedRatingChange : 0)
      : null;
  const getPlayerRating = (headerRating, metadataRating) => {
    const rating = headerRating || metadataRating;
    return rating !== undefined && rating !== null && rating !== ''
      && Number.isFinite(Number(rating)) ? rating : null;
  };
  const players = {
    white: {
      name: whitePlayerName,
      rating: getPlayerRating(whiteElo, whiteMatchRating),
    },
    black: {
      name: blackPlayerName,
      rating: getPlayerRating(blackElo, blackMatchRating),
    },
  };

  return {
    resultLabel,
    reason,
    userOutcome,
    rating: ratingValue,
    ratingChange: rawRatingChange !== undefined && rawRatingChange !== null && rawRatingChange !== ''
      && Number.isFinite(parsedRatingChange) ? parsedRatingChange : null,
    ratingDiff: rawRatingChange !== undefined && rawRatingChange !== null && rawRatingChange !== ''
      && Number.isFinite(parsedRatingChange) ? parsedRatingChange : null,
    rated,
    timeClass: gameDetails?.time_class
      || gameDetails?.timeClass
      || headers.TimeClass
      || getTimeClassFromControl(headers.TimeControl || gameDetails?.time_control || gameDetails?.timeControl),
    timeControl: gameDetails?.time_control || gameDetails?.timeControl || headers.TimeControl || null,
    playerColor: color,
    players,
  };
}

function getTimeClassFromControl(timeControl) {
  const control = String(timeControl || '').trim();
  if (!control) return null;
  if (control.includes('/')) return 'daily';

  const match = control.match(/^(\d+)(?:\+(\d+))?$/);
  if (!match) return null;
  const estimatedSeconds = Number(match[1]) + 40 * Number(match[2] || 0);
  if (estimatedSeconds < 180) return 'bullet';
  if (estimatedSeconds < 600) return 'blitz';
  return 'rapid';
}

function attachRatingDifferences(games) {
  const enrichedGames = games.map((game) => ({ ...game }));
  const gamesByTimeClass = new Map();

  enrichedGames.forEach((game, index) => {
    const timeClass = String(
      game.time_class
      || game.timeClass
      || getTimeClassFromControl(game.time_control || game.timeControl)
      || '',
    ).toLowerCase();
    if (!timeClass) return;
    const indices = gamesByTimeClass.get(timeClass) || [];
    indices.push(index);
    gamesByTimeClass.set(timeClass, indices);
  });

  gamesByTimeClass.forEach((indices) => {
    indices.sort((leftIndex, rightIndex) => (
      Number(enrichedGames[leftIndex].end_time ?? enrichedGames[leftIndex].endTime ?? 0)
      - Number(enrichedGames[rightIndex].end_time ?? enrichedGames[rightIndex].endTime ?? 0)
    ));

    let previousRating = null;
    indices.forEach((index) => {
      const game = enrichedGames[index];
      if (game.rated === false) return;
      const ratingValue = game.user_is_white
        ? game.white_rating ?? game.white?.rating
        : game.black_rating ?? game.black?.rating;
      const currentRating = ratingValue === '' || ratingValue == null
        ? NaN
        : Number(ratingValue);
      if (!Number.isFinite(currentRating)) return;

      const existingRatingDiff = game.ratingDiff ?? game.rating_diff;
      const ratingDiff = previousRating === null
        ? existingRatingDiff
        : Math.round(currentRating - previousRating);
      if (ratingDiff !== undefined && ratingDiff !== null && Number.isFinite(Number(ratingDiff))) {
        game.ratingDiff = Number(ratingDiff);
        game.rating_diff = Number(ratingDiff);
      }
      previousRating = currentRating;
    });
  });

  return enrichedGames;
}

// Extracted component for game list items — allows hooks (useState/useEffect) per item
function GameListItem({ g, cachedHashes, onSelect }) {
  const [gameHash, setGameHash] = useState(null);

  useEffect(() => {
    let normalizedPgn = g.pgn;
    if (!normalizedPgn.startsWith('[')) {
      normalizedPgn = `[Event "Review"]\n[Result "*"]\n\n${normalizedPgn}`;
    }
    sha256(normalizedPgn).then(setGameHash);
  }, [g.pgn]);

  const isReviewed = gameHash && cachedHashes.has(gameHash);

  return (
    <div
      onClick={() => onSelect(g)}
      className={`group flex min-w-0 items-center justify-between gap-2 rounded-xl border bg-bg-surface/80 p-2.5 transition-all duration-200 hover:bg-accent-cyan/10 ${isReviewed ? 'border-accent-green/30 bg-accent-green/5' : 'border-border-glass hover:border-accent-cyan/30'}`}
    >
      <div className="flex flex-col gap-1 min-w-0 pr-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-accent-cyan font-heading font-semibold uppercase tracking-wider">
            {g.time_class || 'Match'}
          </span>
          <span className={`text-[11px] font-medium truncate ${g.user_outcome === 'win' ? 'text-emerald-400' : g.user_outcome === 'loss' ? 'text-rose-400' : 'text-text-muted'}`}>
            {g.reason_text}
          </span>
          {isReviewed && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-accent-green/15 text-accent-green font-heading font-bold uppercase tracking-widest border border-accent-green/25 flex items-center gap-1">
              ⚡ Reviewed
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-text-primary sm:gap-3">
          <span className={`flex min-w-0 items-center gap-1.5 truncate ${g.user_is_white ? 'font-bold text-white' : 'text-text-muted'}`}>
            <span className="w-2.5 h-2.5 rounded-sm bg-white border border-white/40 flex-shrink-0" />
            {g.white} <span className="text-[10px] text-text-dim">({g.white_rating})</span>
          </span>
          <span className="text-text-dim">vs</span>
          <span className={`flex min-w-0 items-center gap-1.5 truncate ${!g.user_is_white ? 'font-bold text-white' : 'text-text-muted'}`}>
            <span className="w-2.5 h-2.5 rounded-sm bg-[#3a3a3a] border border-white/20 flex-shrink-0" />
            {g.black} <span className="text-[10px] text-text-dim">({g.black_rating})</span>
          </span>
        </div>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">
        {g.user_outcome === 'win' && (
          <span className="w-6 h-6 rounded-md flex items-center justify-center bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-mono font-bold text-sm shadow-sm" title="Won">+</span>
        )}
        {g.user_outcome === 'loss' && (
          <span className="w-6 h-6 rounded-md flex items-center justify-center bg-rose-500/20 text-rose-400 border border-rose-500/40 font-mono font-bold text-sm shadow-sm" title="Lost">-</span>
        )}
        {g.user_outcome === 'draw' && (
          <span className="w-6 h-6 rounded-md flex items-center justify-center bg-slate-500/20 text-slate-300 border border-slate-500/40 font-mono font-bold text-sm shadow-sm" title="Draw">=</span>
        )}
        <button className={`px-2.5 py-1 rounded-lg border font-heading font-semibold text-xs tracking-wider uppercase transition-all duration-200 ${isReviewed ? 'bg-accent-green/15 border-accent-green/30 text-accent-green group-hover:bg-accent-green group-hover:text-[#161512]' : 'bg-accent-cyan/10 border-accent-cyan/20 text-accent-cyan group-hover:bg-accent-cyan group-hover:text-[#161512]'}`}>
          {isReviewed ? '⚡ View' : 'Review'}
        </button>
      </div>
    </div>
  );
}

export default function ReviewPanel({
  onBack,
  initialPgn,
  initialPgnPlayerColor,
  onInitialPgnConsumed,
  onLoadFen,
  onEvaluationChange,
  onLoadBadge,
  onOrientationChange,
  onPlayersChange,
  onUsernameChange,
  onBoardVisibilityChange,
  onSelectedMoveChange,
  onMobileTimelineChange,
  boardOrientation = 'white',
  addToast,
}) {
  const [savedReview] = useState(loadSavedReview);
  const [pgn, setPgn] = useState(initialPgn || savedReview?.pgn || '');
  const [reviews, setReviews] = useState(savedReview?.reviews || null);
  const [summary, setSummary] = useState(savedReview?.summary || null);
  const [openingName, setOpeningName] = useState(savedReview?.openingName || null);
  const [commentaryProvider, setCommentaryProvider] = useState(savedReview?.provider || null);
  const [gameMetadata, setGameMetadata] = useState(savedReview?.gameMetadata || null);
  const [evaluationGraph, setEvaluationGraph] = useState(savedReview?.evaluationGraph || null);
  const [isLoadingGraph, setIsLoadingGraph] = useState(false);
  const [viewMode, setViewMode] = useState(savedReview?.viewMode === 'moves' ? 'moves' : 'overview');
  const [showMobileOverview, setShowMobileOverview] = useState(false);
  const [selectedMoveIndex, setSelectedMoveIndex] = useState(
    savedReview
      ? Math.max(0, Math.min(savedReview.selectedMoveIndex || 0, savedReview.reviews.length - 1))
      : null
  );
  const [showResultPopup, setShowResultPopup] = useState(Boolean(savedReview?.showResultPopup));
  const resultPopupShownRef = useRef(Boolean(savedReview?.showResultPopup));
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState({ current: 0, total: 0, stage: 'cache' });
  const reviewAbortController = useRef(null);
  const graphAbortController = useRef(null);

  // ── Speech / TTS Audio State ──
  const [isMuted, setIsMuted] = useState(false);

  // ── Chess.com Linking & Pagination State ──
  const [chesscomUser, setChesscomUser] = useState(localStorage.getItem('chesscom_username') || '');
  const [usernameInput, setUsernameInput] = useState(localStorage.getItem('chesscom_username') || '');
  const [recentGames, setRecentGames] = useState([]);
  const [isFetchingGames, setIsFetchingGames] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const GAMES_PER_PAGE = 10;

  // ── Review Cache State ──
  const [cachedHashes, setCachedHashes] = useState(new Set());
  const pgnMoveSquares = useMemo(() => {
    if (!pgn) return [];
    const game = new Chess();
    game.loadPgn(pgn);
    return game.history({ verbose: true }).map((move) => ({
      from_square: move.from,
      to_square: move.to,
      color: move.color,
    }));
  }, [pgn]);

  useEffect(() => () => {
    reviewAbortController.current?.abort();
    reviewAbortController.current = null;
    graphAbortController.current?.abort();
    graphAbortController.current = null;
  }, []);

  useEffect(() => {
    onBoardVisibilityChange?.(Boolean(isLoading || reviews?.length));
  }, [isLoading, reviews, onBoardVisibilityChange]);

  useEffect(() => {
    if (!savedReview) return;
    const savedPlayerColor = getGameMetadata(
      savedReview.pgn,
      savedReview.gameMetadata?.playerColor,
      null,
      savedReview.summary,
      chesscomUser,
    ).playerColor;
    onOrientationChange?.(savedPlayerColor);
    if (
      savedReview.summary
      || savedReview.gameMetadata?.players
      || savedReview.whiteElo != null
      || savedReview.blackElo != null
    ) {
      const savedWhite = savedReview.gameMetadata?.players?.white;
      const savedBlack = savedReview.gameMetadata?.players?.black;
      onPlayersChange?.({
        white: {
          name: savedWhite?.name || savedReview.summary?.white_player || 'White',
          rating: savedWhite?.rating ?? savedReview.whiteElo ?? null,
        },
        black: {
          name: savedBlack?.name || savedReview.summary?.black_player || 'Black',
          rating: savedBlack?.rating ?? savedReview.blackElo ?? null,
        },
      });
    }
    const savedMove = savedReview.reviews[selectedMoveIndex];
    if (savedMove) {
      onLoadFen?.(savedMove.fen);
      onLoadBadge?.({
        square: savedMove.to_square || pgnMoveSquares[selectedMoveIndex]?.to_square,
        from_square: savedMove.from_square || pgnMoveSquares[selectedMoveIndex]?.from_square,
        to_square: savedMove.to_square || pgnMoveSquares[selectedMoveIndex]?.to_square,
        quality: savedMove.quality,
      });
    }
  }, [
    savedReview,
    selectedMoveIndex,
    onLoadFen,
    onEvaluationChange,
    onLoadBadge,
    onOrientationChange,
    onPlayersChange,
    pgnMoveSquares,
    chesscomUser,
  ]);

  useEffect(() => {
    if (!reviews?.length || !pgn) return;
    localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify({
      pgn,
      reviews,
      summary,
      openingName,
      provider: commentaryProvider,
      gameMetadata,
      whiteElo: gameMetadata?.players?.white?.rating ?? null,
      blackElo: gameMetadata?.players?.black?.rating ?? null,
      evaluationGraph,
      selectedMoveIndex,
      viewMode,
      showResultPopup,
    }));
  }, [
    pgn,
    reviews,
    summary,
    openingName,
    commentaryProvider,
    gameMetadata,
    evaluationGraph,
    selectedMoveIndex,
    viewMode,
    showResultPopup,
  ]);

  useEffect(() => {
    const graphHasMoveHints = Array.isArray(evaluationGraph)
      && Boolean(reviews?.length)
      && evaluationGraph.length === reviews.length
      && evaluationGraph.every((point) => (
        Object.prototype.hasOwnProperty.call(point, 'bestMove')
        && Object.prototype.hasOwnProperty.call(point, 'playedMove')
      ));
    if (!reviews?.length || graphHasMoveHints) return undefined;
    const controller = new AbortController();
    graphAbortController.current?.abort();
    graphAbortController.current = controller;
    setIsLoadingGraph(true);

    const loadEvaluations = async () => {
      try {
        const game = new Chess();
        game.loadPgn(pgn);
        const history = game.history({ verbose: true });
        const board = new Chess(history[0]?.before || game.fen());
        const positionEvaluations = [];
        const playedMoves = [];
        const evaluateCurrentPosition = async () => {
          const evaluation = await evaluateFen(board.fen(), 8, controller.signal);
          if (!board.isCheckmate()) {
            return { ...evaluation, normalizedEval: evaluation.evalCp / 100 };
          }

          const result = board.turn() === 'w' ? '0-1' : '1-0';
          return {
            ...evaluation,
            evalCp: result === '1-0' ? 10000 : -10000,
            normalizedEval: result === '1-0' ? 100 : -100,
            mateIn: 0,
            evalLabel: result,
            isCheckmate: true,
          };
        };

        for (const move of history) {
          if (controller.signal.aborted) return;
          positionEvaluations.push(await evaluateCurrentPosition());
          playedMoves.push(`${move.from}${move.to}${move.promotion || ''}`);
          const playedMove = board.move({
            from: move.from,
            to: move.to,
            promotion: move.promotion,
          });
          if (!playedMove) throw new Error(`Could not replay move ${move.san} for the evaluation graph.`);
        }

        positionEvaluations.push(await evaluateCurrentPosition());
        const points = reviews.map((move, moveIndex) => ({
          moveIndex,
          evalCp: positionEvaluations[moveIndex + 1].evalCp,
          normalizedEval: positionEvaluations[moveIndex + 1].normalizedEval,
          mateIn: positionEvaluations[moveIndex + 1].mateIn,
          evalLabel: positionEvaluations[moveIndex + 1].evalLabel,
          isCheckmate: positionEvaluations[moveIndex + 1].isCheckmate,
          san: history[moveIndex].san,
          bestMove: positionEvaluations[moveIndex].bestMove,
          playedMove: playedMoves[moveIndex],
        }));
        if (!controller.signal.aborted) setEvaluationGraph(points);
      } catch (graphError) {
        if (graphError.name !== 'AbortError') {
          console.warn('Evaluation graph could not be prepared:', graphError);
        }
      } finally {
        if (graphAbortController.current === controller) {
          graphAbortController.current = null;
          terminateStockfishWorker();
          setIsLoadingGraph(false);
        }
      }
    };

    const evaluationTimer = window.setTimeout(loadEvaluations, 0);
    return () => {
      window.clearTimeout(evaluationTimer);
      controller.abort();
    };
  }, [reviews, evaluationGraph, pgn]);

  useEffect(() => {
    if (selectedMoveIndex === null || !reviews?.[selectedMoveIndex]) return;
    const move = reviews[selectedMoveIndex];
    const position = evaluationGraph?.[selectedMoveIndex];
    onEvaluationChange?.(
      Number.isFinite(position?.evalCp)
        ? {
          type: 'cp',
          value: position.evalCp,
          normalizedEval: position.normalizedEval,
          mateIn: position.mateIn,
          evalLabel: position.evalLabel,
          isCheckmate: position.isCheckmate,
        }
        : null,
    );
    onLoadBadge?.({
      square: move.to_square,
      from_square: move.from_square || pgnMoveSquares[selectedMoveIndex]?.from_square,
      to_square: move.to_square || pgnMoveSquares[selectedMoveIndex]?.to_square,
      quality: move.quality,
      bestMove: position?.bestMove,
      playedMove: position?.playedMove,
    });
  }, [evaluationGraph, selectedMoveIndex, reviews, onEvaluationChange, onLoadBadge, pgnMoveSquares]);

  // Client-side Text-to-Speech (Web Speech API)
  const speakExplanation = useCallback((text) => {
    if (!isMuted && 'speechSynthesis' in window && text) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        window.speechSynthesis.speak(utterance);
      } catch (err) {
        console.warn('TTS Speech Synthesis error:', err);
      }
    }
  }, [isMuted]);

  useEffect(() => {
    getCachedHashes().then((data) => {
      if (data?.hashes) setCachedHashes(new Set(data.hashes));
    }).catch(() => { });
  }, []);

  const loadUserGames = useCallback(async (user) => {
    if (!user || !user.trim()) return;
    setIsFetchingGames(true);
    try {
      const data = await fetchUserGames(user.trim());
      setRecentGames(attachRatingDifferences(data.games || []));
      setCurrentPage(1);
    } catch (err) {
      addToast?.(`Chess.com games: ${err.message}`, 'error');
    } finally {
      setIsFetchingGames(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (chesscomUser) {
      loadUserGames(chesscomUser);
    }
  }, [chesscomUser, loadUserGames]);

  useEffect(() => {
    if (!pgn || !reviews?.length || !recentGames.length) return;
    const selectedGame = recentGames.find((game) => (
      String(game.pgn || '').trim() === pgn.trim()
    ));
    if (!selectedGame) return;

    const selectedPlayerColor = typeof selectedGame.user_is_white === 'boolean'
      ? selectedGame.user_is_white ? 'white' : 'black'
      : null;
    const fetchedMetadata = getGameMetadata(
      pgn,
      selectedPlayerColor,
      selectedGame,
      summary,
      chesscomUser,
    );
    setGameMetadata((current) => ({
      ...fetchedMetadata,
      ...current,
      rating: fetchedMetadata.rating ?? current?.rating ?? null,
      ratingChange: fetchedMetadata.ratingChange ?? current?.ratingChange ?? null,
      ratingDiff: fetchedMetadata.ratingDiff ?? current?.ratingDiff ?? null,
      rated: fetchedMetadata.rated ?? current?.rated ?? null,
      timeClass: fetchedMetadata.timeClass || current?.timeClass || null,
      timeControl: fetchedMetadata.timeControl || current?.timeControl || null,
    }));
  }, [pgn, reviews, recentGames, summary, chesscomUser]);

  const handleLinkAccount = async (e) => {
    e?.preventDefault();
    const cleanUsername = usernameInput.trim();
    if (!cleanUsername) return;

    localStorage.setItem('chesscom_username', cleanUsername);
    setChesscomUser(cleanUsername);
    onUsernameChange?.(cleanUsername);
    loadUserGames(cleanUsername);
    addToast?.(`Linked Chess.com account: ${cleanUsername}`, 'success');
  };

  const handleUnlinkAccount = () => {
    setChesscomUser('');
    setUsernameInput('');
    setRecentGames([]);
    setCurrentPage(1);
    localStorage.removeItem('chesscom_username');
    onUsernameChange?.('');
    addToast?.('Unlinked Chess.com account', 'info');
  };

  // Execute Full Single-Pass Game Review for Desktop (Full Game at Once)
  const executeReview = useCallback(async (pgnToReview, playerColorPreference = null, gameDetails = null) => {
    reviewAbortController.current?.abort();
    graphAbortController.current?.abort();
    const abortController = new AbortController();
    reviewAbortController.current = abortController;
    localStorage.removeItem(REVIEW_STORAGE_KEY);

    setIsLoading(true);
    setError(null);
    setReviews(null);
    setSummary(null);
    setOpeningName(null);
    setCommentaryProvider(null);
    setGameMetadata(null);
    setEvaluationGraph(null);
    setSelectedMoveIndex(null);
    setShowResultPopup(false);
    resultPopupShownRef.current = false;
    setProgress({ current: 0, total: 0, stage: 'cache' });
    onEvaluationChange?.(null);

    try {
      const requestedMetadata = getGameMetadata(
        pgnToReview.trim(),
        playerColorPreference,
        gameDetails,
        null,
        chesscomUser,
      );
      const userColor = requestedMetadata.playerColor;
      let data = await reviewGame(pgnToReview.trim(), userColor, chesscomUser);
      let locallyDetectedOpening = null;
      if (abortController.signal.aborted) return;

      if (!data.cached) {
        const analysis = await analyzeGamePgn(
          pgnToReview.trim(),
          (current, total) => setProgress({ current, total, stage: 'analysis' }),
          abortController.signal
        );
        if (abortController.signal.aborted) return;
        locallyDetectedOpening = analysis.openingName;
        setOpeningName(analysis.openingName);
        setProgress({ current: analysis.moves.length, total: analysis.moves.length, stage: 'coaching' });
        data = await generateCoaching(pgnToReview.trim(), analysis.moves, userColor);
      }

      if (abortController.signal.aborted) return;
      setReviews(data.reviews || []);
      setSummary(data.summary || null);
      setOpeningName(data.openingName || locallyDetectedOpening || null);
      setCommentaryProvider(data.provider || null);
      const metadata = getGameMetadata(
        pgnToReview.trim(),
        data.player_color || userColor,
        gameDetails,
        data.summary,
        chesscomUser,
      );
      setGameMetadata(metadata);
      setViewMode('overview'); // Open Game Overview

      onOrientationChange?.(userColor);
      onPlayersChange?.(metadata.players);

      if (data.reviews?.length > 0) {
        setSelectedMoveIndex(0);
        if (data.reviews.length === 1) {
          resultPopupShownRef.current = true;
          setShowResultPopup(true);
        }
        onLoadFen?.(data.reviews[0].fen);
        onLoadBadge?.({ square: data.reviews[0].to_square, quality: data.reviews[0].quality });
      }

      // Show cached toast and refresh cached hashes
      if (data.cached) {
        addToast?.('Loaded from cache ⚡ Instant review!', 'success');
      }
      getCachedHashes().then((d) => {
        if (d?.hashes) setCachedHashes(new Set(d.hashes));
      }).catch(() => { });
    } catch (err) {
      if (abortController.signal.aborted) return;
      setError(err.message || 'Game review failed');
      addToast?.('Review failed: ' + (err.message || 'Error'), 'error');
    } finally {
      if (reviewAbortController.current === abortController) {
        reviewAbortController.current = null;
        setIsLoading(false);
      }
    }
  }, [
    chesscomUser,
    onLoadFen,
    onEvaluationChange,
    onLoadBadge,
    onOrientationChange,
    onPlayersChange,
    addToast,
  ]);

  useEffect(() => {
    if (!initialPgn) return;
    setPgn(initialPgn);
    executeReview(initialPgn, initialPgnPlayerColor || null);
    onInitialPgnConsumed?.();
  }, [initialPgn, initialPgnPlayerColor, executeReview, onInitialPgnConsumed]);

  const handleReviewClick = () => {
    if (!pgn.trim()) {
      addToast?.('Please enter PGN data or select a recent match', 'error');
      return;
    }
    executeReview(pgn);
  };

  const handleSelectRecentGame = (g) => {
    setPgn(g.pgn);
    const preferredColor = typeof g.user_is_white === 'boolean'
      ? g.user_is_white ? 'white' : 'black'
      : null;
    executeReview(g.pgn, preferredColor, g);
  };

  const handleMoveSelect = useCallback((index) => {
    setSelectedMoveIndex(index);
    if (index === reviews?.length - 1 && !resultPopupShownRef.current) {
      resultPopupShownRef.current = true;
      setShowResultPopup(true);
    } else if (index !== reviews?.length - 1) {
      setShowResultPopup(false);
    }
    if (reviews?.[index]) {
      onLoadFen?.(reviews[index].fen);
      onLoadBadge?.({
        square: reviews[index].to_square || pgnMoveSquares[index]?.to_square,
        from_square: reviews[index].from_square || pgnMoveSquares[index]?.from_square,
        to_square: reviews[index].to_square || pgnMoveSquares[index]?.to_square,
        quality: reviews[index].quality,
        bestMove: evaluationGraph?.[index]?.bestMove,
        playedMove: evaluationGraph?.[index]?.playedMove,
      });
      speakExplanation(reviews[index].explanation);
    }
  }, [reviews, evaluationGraph, onLoadFen, onLoadBadge, speakExplanation, pgnMoveSquares]);

  useEffect(() => {
    onMobileTimelineChange?.(
      reviews?.length
        ? { reviews, selectedIndex: selectedMoveIndex, onSelectMove: handleMoveSelect }
        : null,
    );
  }, [reviews, selectedMoveIndex, handleMoveSelect, onMobileTimelineChange]);

  // Keyboard navigation for moves (Left Arrow / Right Arrow)
  useEffect(() => {
    if (!reviews || selectedMoveIndex === null || viewMode !== 'moves') return;

    const handleKeyDown = (e) => {
      if (e.key === 'ArrowLeft') {
        handleMoveSelect(Math.max(0, selectedMoveIndex - 1));
      } else if (e.key === 'ArrowRight') {
        handleMoveSelect(Math.min(reviews.length - 1, selectedMoveIndex + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [reviews, selectedMoveIndex, viewMode, handleMoveSelect]);

  const selectedMove = reviews && selectedMoveIndex !== null ? reviews[selectedMoveIndex] : null;
  const resultMoveStats = useMemo(() => {
    if (!reviews?.length) return [];
    const priority = [
      MOVE_QUALITY.BRILLIANT,
      MOVE_QUALITY.BEST,
      MOVE_QUALITY.EXCELLENT,
      MOVE_QUALITY.BLUNDER,
      MOVE_QUALITY.MISTAKE,
      MOVE_QUALITY.MISS,
      MOVE_QUALITY.BOOK,
    ];
    const userColor = gameMetadata?.playerColor === 'black' ? 'b' : 'w';
    const userMoves = reviews.filter((move, index) => {
      const moveColor = pgnMoveSquares[index]?.color
        || move.color
        || (/^\d+\.\.\./.test(move.num || '') ? 'b' : 'w');
      return !gameMetadata?.playerColor || moveColor === userColor;
    });
    const counts = userMoves.reduce((accumulator, move) => {
      const quality = normalizeMoveQuality(move.quality);
      if (quality) accumulator[quality] = (accumulator[quality] || 0) + 1;
      return accumulator;
    }, {});
    return priority
      .filter((quality) => counts[quality] > 0)
      .slice(0, 3)
      .map((label) => ({
        label,
        count: counts[label],
        color: QUALITY_COLORS[label],
      }));
  }, [reviews, gameMetadata?.playerColor, pgnMoveSquares]);
  useEffect(() => {
    const isBlackMove = selectedMove?.num?.match(/^\d+\.\.\./);
    onSelectedMoveChange?.(
      selectedMove ? { ...selectedMove, color: isBlackMove ? 'black' : 'white' } : null,
    );
  }, [selectedMove, onSelectedMoveChange]);

  const commentaryProviderLabel = commentaryProvider === 'ollama'
    ? 'Ollama (Local)'
    : commentaryProvider
      ? `${commentaryProvider.charAt(0).toUpperCase()}${commentaryProvider.slice(1)}`
      : null;

  const handleAnalyzeAnotherGame = useCallback(() => {
    graphAbortController.current?.abort();
    graphAbortController.current = null;
    localStorage.removeItem(REVIEW_STORAGE_KEY);
    setPgn('');
    setReviews(null);
    setSummary(null);
    setOpeningName(null);
    setCommentaryProvider(null);
    setGameMetadata(null);
    setEvaluationGraph(null);
    setSelectedMoveIndex(null);
    setShowResultPopup(false);
    resultPopupShownRef.current = false;
    setError(null);
    setViewMode('overview');
    setShowMobileOverview(false);
    onEvaluationChange?.(null);
    onLoadBadge?.(null);
  }, [onEvaluationChange, onLoadBadge]);

  return (
    <>
      <WindowFrame
        title="AI Game Review Coach"
        icon={<FileText size={16} />}
        variant="review"
        className={reviews?.length
          ? 'mobile-review-results-window flex h-auto min-h-0 flex-col md:h-[calc(100vh-120px)] md:min-h-[560px]'
          : ''}
        contentClassName={reviews?.length ? 'flex min-h-0 flex-1 flex-col' : ''}
        actions={reviews && (
          <button
            type="button"
            onClick={handleAnalyzeAnotherGame}
            className="rounded-md border border-[#2e2e2e] bg-[#262626] px-2 py-1 text-[10px] font-medium text-[#d4d4d8] transition-colors hover:bg-[#303030] hover:text-[#f3f4f6]"
          >
            Analyze Another
          </button>
        )}
      >
        <div className={reviews?.length
          ? 'review-ui flex min-h-0 flex-1 flex-col overflow-hidden p-3'
          : 'review-ui space-y-4 p-4'}
        >
          <AnimatePresence mode="wait">
            {!reviews && !isLoading ? (
              <motion.div
                key="input"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25 }}
                className="space-y-4"
              >
                {/* ── Chess.com Account Linking Header ── */}
                <div className="p-3.5 rounded-xl bg-bg-surface/70 border border-border-glass space-y-3">
                  <div className="flex items-center gap-2">
                    <User size={15} className="text-accent-cyan" />
                    <span className="text-xs font-heading font-semibold text-text-primary tracking-wider uppercase">
                      Chess.com Account Linking
                    </span>
                  </div>

                  {chesscomUser ? (
                    <div className="flex items-center justify-between p-2 rounded-lg bg-accent-cyan/5 border border-accent-cyan/15">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-accent-green animate-pulse" />
                        <span className="text-xs font-mono text-text-primary font-bold">
                          {chesscomUser}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => loadUserGames(chesscomUser)}
                          disabled={isFetchingGames}
                          className="p-1 text-text-muted hover:text-text-primary transition-colors disabled:opacity-40"
                          title="Refresh games"
                        >
                          <RefreshCw size={13} className={isFetchingGames ? 'animate-spin' : ''} />
                        </button>
                        <button
                          onClick={handleUnlinkAccount}
                          className="text-[11px] text-accent-red/80 hover:text-accent-red font-mono transition-colors"
                        >
                          Unlink
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleLinkAccount} className="flex gap-2">
                      <input
                        type="text"
                        value={usernameInput}
                        onChange={(e) => setUsernameInput(e.target.value)}
                        placeholder="Chess.com Username (optional)"
                        className="flex-1 px-3 py-1.5 rounded-lg bg-bg-surface border border-border-glass text-text-primary text-xs font-mono outline-none focus:border-accent-cyan/40 transition-colors"
                      />
                      <button
                        type="submit"
                        disabled={!usernameInput.trim()}
                        className="px-3.5 py-1.5 rounded-lg bg-accent-cyan/10 border border-accent-cyan/20 text-accent-cyan text-xs font-heading font-semibold hover:bg-accent-cyan/20 transition-colors disabled:opacity-40"
                      >
                        Link Account
                      </button>
                    </form>
                  )}

                  {/* Recent Matches List */}
                  {chesscomUser && (
                    <div className="space-y-2 pt-1 border-t border-white/5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-heading text-text-muted tracking-wider uppercase block">
                          Recent Matches ({recentGames.length}) — Click for 1-Click Review:
                        </span>
                        {recentGames.length > 0 && (
                          <span className="text-[11px] font-mono text-accent-cyan">
                            Showing {(currentPage - 1) * GAMES_PER_PAGE + 1}–{Math.min(recentGames.length, currentPage * GAMES_PER_PAGE)} of {recentGames.length}
                          </span>
                        )}
                      </div>

                      {isFetchingGames ? (
                        <div className="flex items-center gap-2 text-xs text-text-muted py-2">
                          <div className="w-3 h-3 border-2 border-accent-cyan border-t-transparent rounded-full animate-spin" />
                          <span>Fetching recent games from Chess.com...</span>
                        </div>
                      ) : recentGames.length === 0 ? (
                        <span className="text-xs text-text-dim block py-1">No recent matches found.</span>
                      ) : (
                        <>
                          <div className="max-h-64 overflow-y-auto space-y-2 pr-1 font-mono text-xs">
                            {recentGames
                              .slice((currentPage - 1) * GAMES_PER_PAGE, currentPage * GAMES_PER_PAGE)
                              .map((g) => (
                                <GameListItem
                                  key={g.id}
                                  g={g}
                                  cachedHashes={cachedHashes}
                                  onSelect={handleSelectRecentGame}
                                />
                              ))}
                          </div>

                          {/* Pagination Controls */}
                          {Math.ceil(recentGames.length / GAMES_PER_PAGE) > 1 && (
                            <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs text-text-muted font-mono">
                              <button
                                type="button"
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-30 transition-all cursor-pointer disabled:cursor-not-allowed"
                              >
                                ← Previous
                              </button>

                              <span className="text-[11px] font-heading text-text-primary">
                                Page {currentPage} of {Math.ceil(recentGames.length / GAMES_PER_PAGE)}
                              </span>

                              <button
                                type="button"
                                onClick={() => setCurrentPage((p) => Math.min(Math.ceil(recentGames.length / GAMES_PER_PAGE), p + 1))}
                                disabled={currentPage >= Math.ceil(recentGames.length / GAMES_PER_PAGE)}
                                className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-30 transition-all cursor-pointer disabled:cursor-not-allowed"
                              >
                                Next →
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Manual PGN Input */}
                <div>
                  <label className="text-xs font-heading text-text-muted tracking-wider uppercase mb-2 block">
                    Paste PGN Data
                  </label>
                  <textarea
                    value={pgn}
                    onChange={(e) => setPgn(e.target.value)}
                    placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 ..."
                    rows={4}
                    className="w-full px-3 py-2.5 rounded-xl bg-bg-surface/60 border border-border-glass text-text-primary text-sm font-mono resize-none outline-none focus:border-accent-green/30 transition-colors placeholder:text-text-dim"
                  />
                </div>

                <button
                  onClick={() => setPgn(SAMPLE_PGN)}
                  className="text-xs text-text-dim hover:text-accent-cyan transition-colors"
                >
                  Load sample PGN (Ruy Lopez)
                </button>

                {error && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    className="flex items-start gap-2 px-3 py-2 rounded-lg bg-accent-red/10 border border-accent-red/20"
                  >
                    <AlertCircle size={14} className="text-accent-red mt-0.5 flex-shrink-0" />
                    <span className="text-xs text-accent-red">{error}</span>
                  </motion.div>
                )}

                <motion.button
                  onClick={handleReviewClick}
                  disabled={!pgn.trim()}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-accent-green text-[#161512] text-sm font-bold font-heading tracking-wider uppercase shadow-lg shadow-accent-green/20 hover:shadow-accent-green/30 transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed"
                  whileHover={{ scale: pgn.trim() ? 1.02 : 1 }}
                  whileTap={{ scale: pgn.trim() ? 0.98 : 1 }}
                >
                  <Rocket size={16} />
                  Run Full Game Review
                </motion.button>
              </motion.div>
            ) : isLoading ? (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="space-y-3"
              >
                <SkeletonLoader lines={2} />
                <div className="flex flex-col items-center justify-center gap-3 py-4">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-accent-green border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm text-text-muted font-heading">
                      {progress.stage === 'cache'
                        ? 'Checking saved review cache...'
                        : progress.stage === 'coaching'
                          ? 'Adding AI coaching...'
                          : `Analyzing move ${Math.max(1, progress.current)}/${progress.total} locally...`}
                    </span>
                  </div>
                  {progress.stage === 'analysis' && progress.total > 0 && (
                    <div className="w-full max-w-sm h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent-green transition-[width] duration-200"
                        style={{ width: `${(progress.current / progress.total) * 100}%` }}
                      />
                    </div>
                  )}
                  <ChessTip />
                </div>
                <SkeletonLoader lines={4} />
              </motion.div>
            ) : (
              <motion.div
                key="results"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="flex min-h-0 flex-1 flex-col gap-3"
              >

                {/* ── Mode Switcher & TTS Voice Button ── */}
                <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-white/10 pb-1.5">
                  <div className="flex gap-1 rounded-lg border border-border-glass bg-bg-surface/80 p-0.5">
                    <button
                      onClick={() => setViewMode('overview')}
                      aria-label="Game Overview"
                      className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-heading font-semibold transition-all ${viewMode === 'overview'
                        ? 'bg-[#2e2e2e] text-[#f3f4f6]'
                        : 'text-text-muted hover:text-text-primary'
                        }`}
                    >
                      <BarChart2 size={13} />
                      Overview
                    </button>
                    <button
                      onClick={() => {
                        setViewMode('moves');
                        const idx = selectedMoveIndex !== null ? selectedMoveIndex : 0;
                        handleMoveSelect(idx);
                      }}
                      aria-label="Move-by-Move Review"
                      className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-heading font-semibold transition-all ${viewMode === 'moves'
                        ? 'bg-[#2e2e2e] text-[#f3f4f6]'
                        : 'text-text-muted hover:text-text-primary'
                        }`}
                    >
                      <Sparkles size={13} />
                      Moves
                    </button>
                  </div>

                  {/* 🔊 Text-To-Speech (TTS) Voice Toggle Button */}
                  <button
                    onClick={() => setIsMuted(!isMuted)}
                    title={isMuted ? 'Unmute Audio Coach Voice' : 'Mute Audio Coach Voice'}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-mono transition-all ${isMuted
                      ? 'bg-white/5 border-white/10 text-text-dim hover:text-text-muted'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 shadow-sm shadow-emerald-500/10'
                      }`}
                  >
                    {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    <span>{isMuted ? 'Muted' : 'Voice ON'}</span>
                  </button>
                </div>

                {openingName && viewMode === 'moves' && (
                  <div className="flex flex-shrink-0 items-center gap-2 rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] px-3 py-1.5 text-xs text-[#d4d4d8]">
                    <span>{openingName}</span>
                  </div>
                )}

                {/* ── VIEW 1: GAME OVERVIEW SUMMARY PANEL ── */}
                {viewMode === 'overview' && summary && (
                  <motion.div
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                      {commentaryProviderLabel && (
                        <div className="flex justify-end">
                          <span className="rounded-full border border-[#2e2e2e] bg-[#1e1e1e] px-2 py-1 text-[10px] text-[#a1a1aa]">
                            Commentary: {commentaryProviderLabel}
                          </span>
                        </div>
                      )}
                      {openingName && (
                        <div className="flex items-center gap-2 rounded-lg border border-[#3a3a3a] bg-[#1e1e1e] px-3 py-1.5 text-xs text-[#d4d4d8]">
                          <span>{openingName}</span>
                        </div>
                      )}
                      <EvaluationGraph
                        evaluations={evaluationGraph}
                        reviews={reviews}
                        selectedIndex={selectedMoveIndex}
                        onSelectMove={(index) => {
                          setViewMode('moves');
                          handleMoveSelect(index);
                        }}
                        isLoading={isLoadingGraph}
                      />

                    {/* Compact Side-by-Side CAPS Accuracy Cards */}
                    <div className="grid grid-cols-2 gap-2.5">
                      {/* White Player Accuracy */}
                      <div className="space-y-1.5 rounded-xl border border-[#2e2e2e] bg-[#1e1e1e] p-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-heading font-semibold text-text-primary flex items-center gap-1.5 truncate">
                            <span className="w-2 h-2 rounded-sm bg-white border border-white/40 flex-shrink-0" />
                            {summary.white_player}
                          </span>
                          <span className="text-[10px] font-mono text-text-dim">White</span>
                        </div>

                        <div className="flex items-baseline gap-1">
                          <span className="text-lg font-mono font-extrabold text-[#e5e7eb]">
                            {summary.white_accuracy}%
                          </span>
                          <span className="text-[10px] text-text-dim font-mono">Accuracy</span>
                        </div>

                        <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full rounded-full bg-[#e5e7eb]" style={{ width: `${summary.white_accuracy}%` }} />
                        </div>
                      </div>

                      {/* Black Player Accuracy */}
                      <div className="space-y-1.5 rounded-xl border border-[#2e2e2e] bg-[#1e1e1e] p-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-heading font-semibold text-text-primary flex items-center gap-1.5 truncate">
                            <span className="w-2 h-2 rounded-sm bg-[#3a3a3a] border border-white/20 flex-shrink-0" />
                            {summary.black_player}
                          </span>
                          <span className="text-[10px] font-mono text-text-dim">Black</span>
                        </div>

                        <div className="flex items-baseline gap-1">
                          <span className="text-lg font-mono font-extrabold text-[#a1a1aa]">
                            {summary.black_accuracy}%
                          </span>
                          <span className="text-[10px] text-text-dim font-mono">Accuracy</span>
                        </div>

                        <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full rounded-full bg-[#71717a]" style={{ width: `${summary.black_accuracy}%` }} />
                        </div>
                      </div>
                    </div>

                    {/* Move Categorization Breakdown Table */}
                    <div className="space-y-2.5 rounded-xl border border-[#2e2e2e] bg-[#1e1e1e] p-3">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#d4d4d8]">
                        Move Quality Breakdown
                      </span>

                      <div>
                        <div className="grid grid-cols-[1fr_2fr_1fr] border-b border-[#2e2e2e] px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#a1a1aa]">
                          <span className="text-left">White</span>
                          <span className="text-center">Category</span>
                          <span className="text-right">Black</span>
                        </div>
                        {QUALITY_CATEGORIES.map((cat) => {
                          const wCount = summary.white_breakdown?.[cat.key] || 0;
                          const bCount = summary.black_breakdown?.[cat.key] || 0;
                          if (wCount === 0 && bCount === 0) return null;

                          return (
                            <div
                              key={cat.key}
                              className="grid grid-cols-[1fr_2fr_1fr] items-center border-b border-[#292929] px-2 py-2 text-xs last:border-b-0"
                            >
                              <span className="font-mono font-semibold text-[#f3f4f6]">{wCount}</span>
                              <span className="flex items-center justify-center gap-2" style={{ color: QUALITY_COLORS[cat.key] }}>
                                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: QUALITY_COLORS[cat.key] }} />
                                <span>{cat.label}</span>
                              </span>
                              <span className="text-right font-mono font-semibold text-[#f3f4f6]">{bCount}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    </div>
                    <div className="flex-shrink-0 space-y-2 border-t border-[#2e2e2e] bg-[#161616] pt-3">
                      <motion.button
                        onClick={() => {
                          setViewMode('moves');
                          const idx = selectedMoveIndex !== null ? selectedMoveIndex : 0;
                          handleMoveSelect(idx);
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#91c75b] bg-[#81b64c] py-2.5 text-xs font-bold uppercase tracking-wider text-[#161616] transition-colors hover:bg-[#91c75b]"
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.99 }}
                      >
                        <Sparkles size={14} />
                        Start Move-by-Move Review
                      </motion.button>
                      <button
                        onClick={handleAnalyzeAnotherGame}
                        className="w-full py-1 text-center text-xs text-[#a1a1aa] transition-colors hover:text-[#f3f4f6]"
                      >
                        Analyze Another Game
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* ── VIEW 2: STEP-BY-STEP MOVE REVIEW ── */}
                {viewMode === 'moves' && (
                  <motion.div
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex min-h-0 flex-1 flex-col gap-2"
                  >
                    <div className="hidden max-h-[140px] flex-shrink-0 overflow-y-auto md:block">
                      {selectedMove && <CoachCommentary move={selectedMove} />}
                    </div>

                    {/* Move Timeline Grid */}
                    <MoveTimeline
                      reviews={reviews}
                      selectedIndex={selectedMoveIndex}
                      onSelectMove={handleMoveSelect}
                      fillAvailableHeight
                    />

                    <div className="flex-shrink-0 space-y-3 border-t border-[#2e2e2e] pt-2">
                      <EvaluationGraph
                        evaluations={evaluationGraph}
                        reviews={reviews}
                        selectedIndex={selectedMoveIndex}
                        onSelectMove={handleMoveSelect}
                        isLoading={isLoadingGraph}
                        compact
                      />
                      <div className="mobile-review-navigation flex items-center justify-between rounded-xl border border-border-glass bg-bg-surface/80 px-2 py-1 md:px-3">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleMoveSelect(0)}
                            disabled={selectedMoveIndex === 0}
                            title="First Move"
                            className="h-10 w-12 pl-3 rounded-lg border border-white/10 bg-white/5 text-white transition-all hover:bg-white/10 hover:text-text-primary disabled:opacity-30"
                          >
                            <SkipBack size={18} strokeWidth={3} fill="white"/>
                          </button>
                          <button
                            onClick={() => handleMoveSelect(Math.max(0, selectedMoveIndex - 1))}
                            disabled={selectedMoveIndex === 0}
                            title="Previous Move (Left Arrow)"
                            className="h-10 w-12 pl-3 rounded-lg border border-white/10 bg-white/5 text-white transition-all hover:bg-white/10 hover:text-text-primary disabled:opacity-30"
                          >
                            <ChevronLeft size={18} strokeWidth={3} fill='white'/>
                          </button>
                        </div>
                        <span className="text-center text-xs font-mono font-semibold text-text-primary">
                          Move {selectedMoveIndex + 1} of {reviews.length}
                          {selectedMove && (
                            <span className="ml-1 font-normal text-text-muted">({selectedMove.num})</span>
                          )}
                        </span>
                        {/* <button
                          type="button"
                          onClick={() => onOrientationChange?.(
                            boardOrientation === 'white' ? 'black' : 'white',
                          )}
                          title="Flip board"
                          aria-label="Flip board"
                          className="h-10 w-10 flex-shrink-0 rounded-lg border border-white/10 bg-white/5 text-white transition-colors hover:bg-white/10"
                        >
                          <RotateCcw size={17} className="mx-auto" />
                        </button> */}
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleMoveSelect(Math.min(reviews.length - 1, selectedMoveIndex + 1))}
                            disabled={selectedMoveIndex === reviews.length - 1}
                            title="Next Move (Right Arrow)"
                            className="h-10 w-12 pl-3 rounded-lg border border-white/10 bg-white/5 text-white transition-all hover:bg-white/10 hover:text-text-primary disabled:opacity-30"
                          >
                            <ChevronRight size={18} strokeWidth={3} fill='white'/>
                          </button>
                          <button
                            onClick={() => handleMoveSelect(reviews.length - 1)}
                            disabled={selectedMoveIndex === reviews.length - 1}
                            title="Last Move"
                            className="h-10 w-12 pl-3 rounded-lg border border-white/10 bg-white/5 text-white transition-all hover:bg-white/10 hover:text-text-primary disabled:opacity-30"
                          >
                            <SkipForward size={18}  strokeWidth={3} fill="white"/>
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </WindowFrame>
      {reviews?.length > 0 && !isLoading && (
        <nav className="mobile-review-action-bar md:hidden" aria-label="Game review controls">
          <button type="button" onClick={onBack} className="mobile-review-action-button">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('overview');
              setShowMobileOverview(true);
            }}
            className="mobile-review-action-button"
          >
            <BarChart2 size={15} aria-hidden="true" />
            <span>Overview</span>
          </button>
          <button
            type="button"
            onClick={handleAnalyzeAnotherGame}
            className="mobile-review-action-button"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>Analyze</span>
          </button>
          <button
            type="button"
            onClick={() => onOrientationChange?.(
              boardOrientation === 'white' ? 'black' : 'white',
            )}
            className="mobile-review-action-button"
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>Flip</span>
          </button>
        </nav>
      )}
      {showMobileOverview && reviews?.length > 0 && (
        <div className="mobile-review-overview-overlay md:hidden">
          <section
            className="mobile-review-overview-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-review-overview-title"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="mobile-review-overview-title" className="text-base font-semibold text-white">
                Game Overview
              </h2>
              <button
                type="button"
                onClick={() => setShowMobileOverview(false)}
                className="rounded-lg border border-white/10 bg-white/5 p-2 text-slate-300"
                aria-label="Close overview"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            {summary ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { name: summary.white_player || 'White', color: 'White', accuracy: summary.white_accuracy },
                    { name: summary.black_player || 'Black', color: 'Black', accuracy: summary.black_accuracy },
                  ].map((player) => (
                    <div key={player.color} className="rounded-xl border border-white/10 bg-white/5 p-3">
                      <div className="truncate text-xs text-slate-300">{player.name}</div>
                      <div className="mt-1 text-lg font-bold tabular-nums text-white">
                        {player.accuracy ?? '—'}
                        {player.accuracy != null && '%'}
                      </div>
                      <div className="text-[10px] text-slate-500">{player.color} accuracy</div>
                    </div>
                  ))}
                </div>
                {(openingName || commentaryProviderLabel) && (
                  <div className="space-y-1 text-xs text-slate-400">
                    {openingName && <div>Opening: {openingName}</div>}
                    {commentaryProviderLabel && <div>Commentary: {commentaryProviderLabel}</div>}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-400">Overview stats are unavailable for this review.</p>
            )}
            <button
              type="button"
              onClick={() => {
                setViewMode('moves');
                setShowMobileOverview(false);
              }}
              className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 text-xs font-semibold text-white"
            >
              Close / Moves
            </button>
          </section>
        </div>
      )}
      {showResultPopup && (
        <GameResultModal
          metadata={gameMetadata}
          pgn={pgn}
          ratingDiff={gameMetadata?.ratingDiff ?? gameMetadata?.ratingChange}
          moveStats={resultMoveStats}
          onClose={() => setShowResultPopup(false)}
          onReplay={() => {
            setViewMode('moves');
            handleMoveSelect(0);
            setShowResultPopup(false);
          }}
          onAnalyzeAnother={handleAnalyzeAnotherGame}
          onViewOverview={() => {
            setShowResultPopup(false);
            setViewMode('overview');
            setShowMobileOverview(true);
          }}
        />
      )}
    </>
  );
}
