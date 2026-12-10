import { Chess } from 'chess.js';
import { MOVE_QUALITY } from './constants';

let worker = null;
let readyPromise = null;
let resolveReady = null;
let rejectReady = null;
let activeEvaluation = null;
let evaluationInProgress = false;
let isreadySent = false;
let analysisActive = false;

function abortError() {
  return new DOMException('Game analysis was aborted.', 'AbortError');
}

function terminateWorker(error = abortError()) {
  const currentWorker = worker;
  worker = null;
  readyPromise = null;
  isreadySent = false;

  if (rejectReady) {
    rejectReady(error);
    resolveReady = null;
    rejectReady = null;
  }

  if (activeEvaluation) {
    activeEvaluation.reject(error);
    activeEvaluation = null;
  }

  currentWorker?.terminate();
}

function handleWorkerMessage({ data }) {
  const line = String(data).trim();

  if (line === 'uciok' && !isreadySent) {
    isreadySent = true;
    worker?.postMessage('isready');
    return;
  }

  if (line === 'readyok') {
    resolveReady?.();
    resolveReady = null;
    rejectReady = null;
    return;
  }

  if (!activeEvaluation) return;

  if (line.startsWith('info ')) {
    const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
    const multiPvMatch = line.match(/\bmultipv\s+(\d+)/);
    if (!scoreMatch || (multiPvMatch && Number(multiPvMatch[1]) !== 1)) return;

    const rawScore = Number(scoreMatch[2]);
    if (scoreMatch[1] === 'mate') {
      const scoreSign = rawScore === 0
        ? (activeEvaluation.isWhiteToMove ? -1 : 1)
        : Math.sign(rawScore) * (activeEvaluation.isWhiteToMove ? 1 : -1);
      activeEvaluation.latestWhiteCp = scoreSign * 10000;
      activeEvaluation.latestMate = rawScore * (activeEvaluation.isWhiteToMove ? 1 : -1);
    } else {
      activeEvaluation.latestWhiteCp = activeEvaluation.isWhiteToMove ? rawScore : -rawScore;
      activeEvaluation.latestMate = null;
    }
    return;
  }

  if (line.startsWith('bestmove ')) {
    const evaluation = activeEvaluation;
    activeEvaluation = null;
    const parsedBestMove = line.split(/\s+/)[1];
    evaluation.bestMove = parsedBestMove === '(none)' ? null : parsedBestMove;
    evaluation.resolve({
      bestMove: evaluation.bestMove,
      evalCp: evaluation.latestWhiteCp,
      mateIn: evaluation.latestMate,
    });
  }
}

function ensureWorker() {
  if (worker) return readyPromise;

  worker = new Worker('/stockfish-19-lite-single.js');
  worker.addEventListener('message', handleWorkerMessage);
  worker.addEventListener('error', (event) => {
    const error = new Error(event.message || 'Stockfish worker failed.');
    terminateWorker(error);
  });

  readyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
    worker.postMessage('uci');
  });

  return readyPromise;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

export async function evaluateFen(fen, depth = 12, signal) {
  throwIfAborted(signal);
  if (evaluationInProgress) {
    throw new Error('Stockfish is already evaluating another position.');
  }
  evaluationInProgress = true;

  const onAbort = () => terminateWorker(abortError());
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await ensureWorker();
    throwIfAborted(signal);

    return await new Promise((resolve, reject) => {
      const isWhiteToMove = fen.split(' ')[1] === 'w';
      activeEvaluation = {
        isWhiteToMove,
        latestWhiteCp: 0,
        latestMate: null,
        bestMove: null,
        resolve,
        reject,
      };
      worker.postMessage(`position fen ${fen}`);
      worker.postMessage(`go depth ${depth}`);
    });
  } finally {
    signal?.removeEventListener('abort', onAbort);
    evaluationInProgress = false;
  }
}

function winProbability(cp) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function isSoundMaterialSacrifice(boardAfter, move) {
  const pieceValues = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
  const sacrificePieceTypes = ['n', 'b', 'r', 'q'];
  if (!sacrificePieceTypes.includes(move.piece)) return false;

  const movedPiece = boardAfter.get(move.to);
  if (!movedPiece) return false;

  const opponentColor = movedPiece.color === 'w' ? 'b' : 'w';
  const attackers = boardAfter.attackers(move.to, opponentColor);
  const friendlyAttackers = boardAfter.attackers(move.to, movedPiece.color);
  const isAttackedByLowerValue = attackers.some((square) => (
    pieceValues[boardAfter.get(square)?.type] < pieceValues[move.piece]
  ));
  const movedPieceIsUndefended = attackers.length > 0 && friendlyAttackers.length === 0;
  const capturedPieceValue = pieceValues[move.captured] || 0;
  const netSacrifice = pieceValues[move.piece] - capturedPieceValue >= 2;
  return netSacrifice && (isAttackedByLowerValue || movedPieceIsUndefended);
}

function classifyMove({ winDrop, cpl, isBestMove, isBrilliant, isGreat, isMiss }) {
  if (isBrilliant) return MOVE_QUALITY.BRILLIANT;
  if (isGreat) return MOVE_QUALITY.GREAT;
  if (isMiss) return MOVE_QUALITY.MISS;
  if (isBestMove || winDrop <= 2 || cpl <= 10) return MOVE_QUALITY.BEST;
  if (winDrop <= 5 || cpl <= 30) return MOVE_QUALITY.EXCELLENT;
  if (winDrop <= 10 || cpl <= 60) return MOVE_QUALITY.GOOD;
  if (winDrop <= 15) return MOVE_QUALITY.INACCURACY;
  if (winDrop <= 25) return MOVE_QUALITY.MISTAKE;
  return MOVE_QUALITY.BLUNDER;
}

function getTacticalNote(board, move) {
  const notes = [];
  if (board.isCheckmate()) notes.push('Checkmate');
  else if (board.isCheck()) notes.push('Check');

  if (move.captured) {
    const capturedPiece = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' }[move.captured];
    notes.push(`Captured ${capturedPiece || 'a piece'}`);
  }
  if (move.promotion) notes.push(`Promotes to ${move.promotion.toUpperCase()}`);

  const replies = board.moves({ verbose: true });
  const canBeCaptured = replies.some((reply) => reply.to === move.to && reply.captured);
  if (canBeCaptured && move.captured) notes.push('The capturing piece can be recaptured');
  else if (canBeCaptured) notes.push('The moved piece may be hanging');

  return notes.join('; ') || 'No immediate tactical event';
}

export async function analyzeGamePgn(pgnString, onProgress = () => {}, signal) {
  if (analysisActive) throw new Error('A game analysis is already in progress.');
  analysisActive = true;

  try {
    throwIfAborted(signal);
    const { lookupOpening } = await import('./openingBook');
    const chess = new Chess();
    chess.loadPgn(pgnString);
    const history = chess.history({ verbose: true });
    const board = new Chess(history[0]?.before || chess.fen());
    const totalMoves = history.length;
    const moves = [];
    const debugRows = [];
    const playedSansUpToCurrentMove = [];
    const standardStartFen = new Chess().fen();

    let evalBefore = await evaluateFen(board.fen(), 12, signal);
    let whiteCpBefore = evalBefore.evalCp;
    onProgress(0, totalMoves);
    let prevOpponentWinDrop = null;
    let inBook = true;
    let detectedOpening = null;
    if (board.fen() !== standardStartFen) inBook = false;

    for (let index = 0; index < history.length; index += 1) {
      throwIfAborted(signal);
      const move = history[index];
      const playedMove = board.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion,
      });
      if (!playedMove) throw new Error(`Could not replay move ${move.san} from the PGN.`);

      const fen = board.fen();
      playedSansUpToCurrentMove.push(move.san);
      let isBook = false;
      let moveOpeningName = null;
      if (inBook) {
        const opening = lookupOpening(playedSansUpToCurrentMove);
        isBook = opening.isBook;
        if (isBook) moveOpeningName = opening.openingName;
        if (isBook && opening.openingName) detectedOpening = opening.openingName;
        if (!isBook) inBook = false;
      } else {
        inBook = false;
      }

      const tacticalNote = isBook ? 'Standard opening theory' : getTacticalNote(board, playedMove);
      const evalAfter = await evaluateFen(fen, 12, signal);
      const isCheckmate = board.isCheckmate();
      const whiteCpAfter = isCheckmate
        ? (move.color === 'w' ? 10000 : -10000)
        : evalAfter.evalCp;
      const moverIsWhite = move.color === 'w';
      const moverEvalBefore = moverIsWhite ? whiteCpBefore : -whiteCpBefore;
      const moverEvalAfter = moverIsWhite ? whiteCpAfter : -whiteCpAfter;
      const cpl = isBook
        ? 0
        : Math.max(0, Math.round(moverEvalBefore - moverEvalAfter));
      const winDrop = isBook
        ? 0
        : Math.max(
          0,
          winProbability(moverEvalBefore) - winProbability(moverEvalAfter),
        );
      const isBestMove = move.lan === evalBefore.bestMove;
      const isBrilliant = !isBook && !board.isCheckmate()
        && winDrop <= 2
        && isSoundMaterialSacrifice(board, playedMove)
        && moverEvalBefore < 450
        && moverEvalAfter >= -100;
      const isCriticalMove = (
        (moverEvalBefore <= -150 && moverEvalAfter >= -50)
        || (moverEvalBefore < 150 && moverEvalAfter >= 250)
      );
      const isGreat = !isBook && winDrop <= 2 && isCriticalMove;
      const isMiss = !isBook && index > 0
        && moverEvalBefore >= 200
        && prevOpponentWinDrop >= 15
        && winDrop >= 15;

      const quality = isBook
        ? MOVE_QUALITY.BOOK
        : classifyMove({ winDrop, cpl, isBestMove, isBrilliant, isGreat, isMiss });
      moves.push({
        moveNum: Math.floor(index / 2) + 1,
        san: move.san,
        fen,
        quality,
        cpl,
        winDrop,
        evalCp: whiteCpAfter,
        normalizedEval: whiteCpAfter / 100,
        mateIn: isCheckmate ? 0 : evalAfter.mateIn,
        evalLabel: isCheckmate ? (move.color === 'w' ? '1-0' : '0-1') : undefined,
        bestMove: evalBefore.bestMove,
        openingName: moveOpeningName,
        tacticalNote,
      });
      debugRows.push({
        ply: index,
        san: move.san,
        mover: moverIsWhite ? 'White' : 'Black',
        whiteCpBefore,
        whiteCpAfter,
        moverEvalBefore,
        moverEvalAfter,
        cpl,
        winDrop,
        bestMove: evalBefore.bestMove,
        quality,
      });
      prevOpponentWinDrop = winDrop;
      evalBefore = evalAfter;
      whiteCpBefore = whiteCpAfter;
      onProgress(index + 1, totalMoves);
    }

    if (import.meta.env.DEV && debugRows.length > 0) {
      const debugRowsToLog = debugRows.filter(({ ply }) => (
        ply < 10 || (ply >= 26 && ply < 36)
      ));
      console.table(debugRowsToLog);
    }

    return { moves, openingName: detectedOpening };
  } finally {
    terminateWorker();
    analysisActive = false;
  }
}

export function terminateStockfishWorker() {
  terminateWorker();
}
