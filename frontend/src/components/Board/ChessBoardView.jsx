import { useState, useMemo, useCallback, useEffect } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess } from 'chess.js';
import { MOVE_QUALITY, normalizeMoveQuality } from '../../utils/constants';

const PIECE_TYPES = ['P', 'N', 'B', 'R', 'Q', 'K'];
const CBURNETT_PIECES = Object.fromEntries(
  ['w', 'b'].flatMap((color) => PIECE_TYPES.map((piece) => [
    `${color}${piece}`,
    () => (
      <img
        src={`/pieces/cburnett/${color}${piece}.svg`}
        alt=""
        draggable="false"
        style={{
          width: '92%',
          height: '92%',
          filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.32))',
          userSelect: 'none',
          pointerEvents: 'none',
          objectFit: 'contain',
        }}
      />
    ),
  ])),
);

function MoveBadgeIcon({ quality }) {
  switch (normalizeMoveQuality(quality)) {
    case MOVE_QUALITY.BRILLIANT:
      return (
        <span className="w-5 h-5 rounded-full bg-[#1baca6] text-white font-black text-[10px] flex items-center justify-center shadow-lg border border-white/40 animate-bounce">
          !!
        </span>
      );
    case MOVE_QUALITY.GREAT:
      return (
        <span className="w-5 h-5 rounded-full bg-[#5c8bb0] text-white font-black text-[11px] flex items-center justify-center shadow-lg border border-white/40">
          !
        </span>
      );
    case MOVE_QUALITY.BEST:
      return (
        <span className="w-5 h-5 rounded-full bg-[#4ade80] text-white font-bold text-[10px] flex items-center justify-center shadow-lg border border-white/40">
          ★
        </span>
      );
    case MOVE_QUALITY.EXCELLENT:
      return (
        <span className="w-5 h-5 rounded-full bg-[#86efac] text-white font-bold text-[11px] flex items-center justify-center shadow-lg border border-white/40">
          ✓
        </span>
      );
    case MOVE_QUALITY.GOOD:
      return (
        <span className="w-5 h-5 rounded-full bg-[#65a30d] text-slate-950 font-bold text-[11px] flex items-center justify-center shadow-lg border border-black/30">
          ✓
        </span>
      );
    case MOVE_QUALITY.BOOK:
      return (
        <span className="w-5 h-5 rounded-full bg-[#a88865] text-white text-[10px] flex items-center justify-center shadow-lg border border-white/40">
          ·
        </span>
      );
    case MOVE_QUALITY.INACCURACY:
      return (
        <span className="w-5 h-5 rounded-full bg-[#f7c631] text-slate-950 font-black text-[10px] flex items-center justify-center shadow-lg border border-black/30">
          ?!
        </span>
      );
    case MOVE_QUALITY.MISTAKE:
      return (
        <span className="w-5 h-5 rounded-full bg-[#e68a2e] text-white font-black text-[11px] flex items-center justify-center shadow-lg border border-white/40">
          ?
        </span>
      );
    case MOVE_QUALITY.MISS:
      return (
        <span className="w-5 h-5 rounded-full bg-[#ff7769] text-white font-bold text-[10px] flex items-center justify-center shadow-lg border border-white/40">
          ✖
        </span>
      );
    case MOVE_QUALITY.BLUNDER:
      return (
        <span className="w-5 h-5 rounded-full bg-[#ca3431] text-white font-black text-[10px] flex items-center justify-center shadow-lg border border-white/40">
          ??
        </span>
      );
    default:
      return null;
  }
}

function getSquareCoordinates(square, boardOrientation) {
  if (!square || square.length < 2) return null;

  const fileIdx = square[0].toLowerCase().charCodeAt(0) - 97;
  const rankIdx = parseInt(square[1], 10) - 1;
  if (
    fileIdx < 0 || fileIdx > 7
    || !Number.isInteger(rankIdx) || rankIdx < 0 || rankIdx > 7
  ) return null;

  return boardOrientation === 'black'
    ? { col: 7 - fileIdx, row: rankIdx }
    : { col: fileIdx, row: 7 - rankIdx };
}

export default function ChessBoardView({
  fen,
  onPieceDrop,
  boardOrientation = 'white',
  getLegalMoves,
  hintSquares,
  lastMove,
  moveBadge,
  allowMoves = true,
  showAnimations = true,
  turn,
}) {
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [legalTargets, setLegalTargets] = useState([]);

  useEffect(() => {
    setSelectedSquare(null);
    setLegalTargets([]);
  }, [fen, allowMoves]);

  // Calculate badge coordinates on top-right of target square
  const badgeCoords = useMemo(() => {
    if (!moveBadge) return null;
    const coordinates = getSquareCoordinates(moveBadge.square, boardOrientation);
    if (!coordinates) return null;
    return {
      left: (coordinates.col + 1) * 12.5,
      top: coordinates.row * 12.5,
    };
  }, [moveBadge, boardOrientation]);

  const bestMoveArrow = useMemo(() => {
    if (!moveBadge || normalizeMoveQuality(moveBadge.quality) === MOVE_QUALITY.BOOK) return null;
    const bestMove = moveBadge.bestMove?.toLowerCase();
    const playedMove = moveBadge.playedMove?.toLowerCase();
    if (!bestMove || bestMove === playedMove) return null;
    const match = bestMove.match(/^([a-h][1-8])([a-h][1-8])(?:[qrbn])?$/);
    if (!match) return null;

    const getCenter = (square) => {
      const coordinates = getSquareCoordinates(square, boardOrientation);
      if (!coordinates) return null;
      return {
        x: coordinates.col * 100 + 50,
        y: coordinates.row * 100 + 50,
      };
    };
    const from = getCenter(match[1]);
    const to = getCenter(match[2]);
    if (!from || !to) return null;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return null;
    const ux = dx / length;
    const uy = dy / length;
    const px = -uy;
    const py = ux;
    const tailOffset = 17;
    const tipOffset = 16;
    const headLength = 30;
    const headHalfWidth = 19;
    const shaftHalfWidth = 7;
    const start = { x: from.x + ux * tailOffset, y: from.y + uy * tailOffset };
    const tip = { x: to.x - ux * tipOffset, y: to.y - uy * tipOffset };
    const headBase = { x: tip.x - ux * headLength, y: tip.y - uy * headLength };
    const arrowPoints = [
      `${start.x + px * shaftHalfWidth},${start.y + py * shaftHalfWidth}`,
      `${headBase.x + px * shaftHalfWidth},${headBase.y + py * shaftHalfWidth}`,
      `${headBase.x + px * headHalfWidth},${headBase.y + py * headHalfWidth}`,
      `${tip.x},${tip.y}`,
      `${headBase.x - px * headHalfWidth},${headBase.y - py * headHalfWidth}`,
      `${headBase.x - px * shaftHalfWidth},${headBase.y - py * shaftHalfWidth}`,
      `${start.x - px * shaftHalfWidth},${start.y - py * shaftHalfWidth}`,
    ].join(' ');

    return {
      points: arrowPoints,
      color: moveBadge.arrowType === 'alternative'
        ? '#38BDF8'
        : [MOVE_QUALITY.MISTAKE, MOVE_QUALITY.BLUNDER, MOVE_QUALITY.MISS]
          .includes(normalizeMoveQuality(moveBadge.quality))
          ? '#EF4444'
          : normalizeMoveQuality(moveBadge.quality) === MOVE_QUALITY.INACCURACY
            ? '#F59E0B'
            : '#22C55E',
    };
  }, [moveBadge, boardOrientation]);

  const checkedKingSquare = useMemo(() => {
    const game = new Chess(fen);
    if (!game.isCheck()) return null;
    const rows = game.board();
    const rowIndex = rows.findIndex((row) => row.some(
      (piece) => piece?.type === 'k' && piece.color === game.turn(),
    ));
    if (rowIndex < 0) return null;
    const colIndex = rows[rowIndex].findIndex(
      (piece) => piece?.type === 'k' && piece.color === game.turn(),
    );
    return `${'abcdefgh'[colIndex]}${8 - rowIndex}`;
  }, [fen]);

  // Handle square click (for click-to-move)
  const onSquareClick = useCallback(({ square }) => {
    if (!allowMoves) return;

    if (selectedSquare) {
      if (legalTargets.some((m) => m.to === square)) {
        const success = onPieceDrop(selectedSquare, square);
        if (success) {
          setSelectedSquare(null);
          setLegalTargets([]);
          return;
        }
      }
    }

    const moves = getLegalMoves(square) || [];
    if (moves.length > 0) {
      setSelectedSquare(square);
      setLegalTargets(moves);
    } else {
      setSelectedSquare(null);
      setLegalTargets([]);
    }
  }, [selectedSquare, legalTargets, getLegalMoves, onPieceDrop, allowMoves]);

  // Handle drag-and-drop
  const handlePieceDrop = useCallback(({ sourceSquare, targetSquare }) => {
    if (!allowMoves) return false;
    if (!targetSquare) return false;

    const result = onPieceDrop(sourceSquare, targetSquare);
    setSelectedSquare(null);
    setLegalTargets([]);
    return !!result;
  }, [onPieceDrop, allowMoves]);

  // Build custom square styles
  const squareStyles = useMemo(() => {
    const styles = {};
    const legalMovesByTarget = new Map(legalTargets.map((move) => [move.to, move]));
    const squares = new Set([
      selectedSquare,
      ...legalMovesByTarget.keys(),
      lastMove?.from,
      lastMove?.to,
      hintSquares?.from,
      hintSquares?.to,
      checkedKingSquare,
    ].filter(Boolean));

    squares.forEach((square) => {
      const legalMove = legalMovesByTarget.get(square);
      const isSelected = square === selectedSquare;
      const isHint = square === hintSquares?.from || square === hintSquares?.to;
      const isLastMove = square === lastMove?.from || square === lastMove?.to;
      const backgroundLayers = [];

      if (legalMove) {
        backgroundLayers.push(legalMove.captured
          ? 'radial-gradient(circle, transparent 62%, rgba(0, 0, 0, 0.28) 64%, rgba(0, 0, 0, 0.28) 76%, transparent 78%)'
          : 'radial-gradient(circle, rgba(0, 0, 0, 0.28) 22%, transparent 24%)');
      }

      if (square === checkedKingSquare) {
        backgroundLayers.push('radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(239,68,68,0.35) 55%, transparent 80%)');
      }

      const squareStyle = {};
      if (isSelected) {
        squareStyle.backgroundColor = 'rgba(250, 204, 21, 0.45)';
      } else if (isHint) {
        squareStyle.backgroundColor = 'rgba(0, 188, 212, 0.35)';
        squareStyle.boxShadow = 'inset 0 0 14px rgba(0, 188, 212, 0.5)';
      } else if (isLastMove) {
        squareStyle.backgroundColor = 'rgba(250, 204, 21, 0.34)';
      }

      if (backgroundLayers.length) {
        squareStyle.backgroundImage = backgroundLayers.join(', ');
      }

      styles[square] = squareStyle;
    });

    return styles;
  }, [selectedSquare, legalTargets, lastMove, hintSquares, checkedKingSquare]);

  const canDragPiece = useCallback(({ piece }) => {
    if (!allowMoves) return false;
    const pieceColor = piece.pieceType[0];
    return pieceColor === turn;
  }, [allowMoves, turn]);

  return (
    <div className="chessboard-frame relative w-full aspect-square">
      <Chessboard
        options={{
          id: 'main-board',
          position: fen,
          boardOrientation,
          squareStyles,
          pieces: CBURNETT_PIECES,
          boardStyle: {
            borderRadius: '10px',
            overflow: 'hidden',
          },
          darkSquareStyle: { backgroundColor: '#8CA2AD' },
          lightSquareStyle: { backgroundColor: '#DEE3E6' },
          darkSquareNotationStyle: { color: '#f0f4f5', opacity: 0.68 },
          lightSquareNotationStyle: { color: '#475569', opacity: 0.65 },
          alphaNotationStyle: { fontSize: '11px', fontWeight: 600, opacity: 0.72 },
          numericNotationStyle: { fontSize: '11px', fontWeight: 600, opacity: 0.72 },
          allowDragging: allowMoves,
          showAnimations,
          animationDurationInMs: 280,
          arrows: [],
          allowDrawingArrows: false,
          onPieceDrop: ({ sourceSquare, targetSquare }) =>
            handlePieceDrop({ sourceSquare, targetSquare }),
          onSquareClick: ({ square }) => onSquareClick({ square }),
          canDragPiece: canDragPiece,
        }}
      />

      {bestMoveArrow && (
        <svg
          aria-hidden="true"
          data-testid="best-move-arrow"
          className="pointer-events-none absolute inset-0 z-20 h-full w-full"
          viewBox="0 0 800 800"
          preserveAspectRatio="none"
        >
          <defs>
            <filter id="best-move-arrow-shadow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#0f172a" floodOpacity="0.5" />
            </filter>
          </defs>
          <polygon
            points={bestMoveArrow.points}
            fill={bestMoveArrow.color}
            opacity="0.82"
            filter="url(#best-move-arrow-shadow)"
          />
        </svg>
      )}

      {/* On-Board Move Quality Badge Overlay (Top-Right of target square) */}
      {moveBadge && badgeCoords && (
        <div
          style={{
            position: 'absolute',
            left: `${badgeCoords.left}%`,
            top: `${badgeCoords.top}%`,
            transform: 'translateX(-100%)',
            width: '12.5%',
            height: '12.5%',
            pointerEvents: 'none',
            zIndex: 1000,
          }}
          className="flex items-start justify-end p-0.5"
        >
          <MoveBadgeIcon quality={moveBadge.quality} />
        </div>
      )}
    </div>
  );
}
