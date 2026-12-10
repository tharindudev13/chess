import { useState, useMemo, useCallback } from 'react';
import { Chessboard } from 'react-chessboard';
import { MOVE_QUALITY, normalizeMoveQuality } from '../../utils/constants';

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

    return {
      from,
      to,
    };
  }, [moveBadge, boardOrientation]);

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

    const moves = getLegalMoves(square);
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

    if (selectedSquare) {
      styles[selectedSquare] = {
        background: 'rgba(186, 202, 68, 0.55)',
      };
    }

    legalTargets.forEach((move) => {
      const isCapture = move.captured;
      styles[move.to] = {
        background: isCapture
          ? 'rgba(0, 0, 0, 0.28)'
          : 'rgba(0, 0, 0, 0.14)',
      };
    });

    if (lastMove) {
      styles[lastMove.from] = {
        ...styles[lastMove.from],
        background: 'rgba(247, 247, 105, 0.4)',
      };
      styles[lastMove.to] = {
        ...styles[lastMove.to],
        background: 'rgba(247, 247, 105, 0.4)',
      };
    }

    if (hintSquares) {
      if (hintSquares.from) {
        styles[hintSquares.from] = {
          ...styles[hintSquares.from],
          background: 'rgba(0, 188, 212, 0.35)',
          boxShadow: 'inset 0 0 14px rgba(0, 188, 212, 0.5)',
        };
      }
      if (hintSquares.to) {
        styles[hintSquares.to] = {
          ...styles[hintSquares.to],
          background: 'rgba(0, 188, 212, 0.35)',
          boxShadow: 'inset 0 0 14px rgba(0, 188, 212, 0.5)',
        };
      }
    }

    return styles;
  }, [selectedSquare, legalTargets, lastMove, hintSquares]);

  const canDragPiece = useCallback(({ piece }) => {
    if (!allowMoves) return false;
    const pieceColor = piece.pieceType[0];
    return pieceColor === turn;
  }, [allowMoves, turn]);

  return (
    <div className="relative w-full aspect-square">
      <Chessboard
        options={{
          id: 'main-board',
          position: fen,
          boardOrientation: boardOrientation,
          squareStyles: squareStyles,
          boardStyle: {
            borderRadius: '8px',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          },
          darkSquareStyle: { backgroundColor: '#779952' },
          lightSquareStyle: { backgroundColor: '#edeed1' },
          allowDragging: allowMoves,
          showAnimations,
          animationDurationInMs: 200,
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
            <marker
              id="best-move-arrow-head"
              markerWidth="24"
              markerHeight="24"
              refX="21"
              refY="12"
              orient="auto"
              markerUnits="userSpaceOnUse"
              viewBox="0 0 24 24"
            >
              <path d="M 0 0 L 24 12 L 0 24 z" fill="rgba(245, 158, 11, 0.9)" />
            </marker>
          </defs>
          <path
            d={`M ${bestMoveArrow.from.x} ${bestMoveArrow.from.y} L ${bestMoveArrow.to.x} ${bestMoveArrow.to.y}`}
            fill="none"
            stroke="rgba(245, 158, 11, 0.9)"
            strokeWidth="12"
            strokeLinecap="round"
            markerEnd="url(#best-move-arrow-head)"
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
