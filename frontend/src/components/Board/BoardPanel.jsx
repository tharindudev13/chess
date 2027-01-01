import ChessBoardView from './ChessBoardView';
import EvalBar from './EvalBar';
import MobileMoveTimeline from '../Review/MobileMoveTimeline';
import PlayerBadge from './PlayerBadge';

export default function BoardPanel({
  fen,
  evaluation,
  onPieceDrop,
  boardOrientation,
  getLegalMoves,
  hintSquares,
  lastMove,
  moveBadge,
  allowMoves,
  showAnimations,
  turn,
  topPlayer,
  topPlayerColor,
  bottomPlayer,
  bottomPlayerColor,
  isReview,
  isOver,
  mobileCoach,
  mobileTimeline,
}) {
  return (
    <div className={`board-panel ${isReview ? 'review-board-panel' : ''} flex flex-col ${
      isReview ? 'gap-3 p-2 md:gap-1.5 md:p-0' : 'gap-1.5'
    }`}>
      {isReview && mobileCoach && (
        <div className="mobile-review-coach md:hidden">{mobileCoach}</div>
      )}
      <div className={isReview ? 'px-1 md:px-0' : ''}>
        <PlayerBadge
          color={topPlayerColor}
          name={topPlayer.name}
          rating={topPlayer.rating}
          isActive={!isReview && turn === topPlayerColor && !isOver}
          isReview={isReview}
        />
      </div>
      <div className={`flex min-w-0 flex-col items-stretch ${
        isReview ? 'review-board-surface' : ''
      } ${
        isReview ? 'gap-3 md:flex-row md:gap-3' : 'gap-2 md:flex-row md:gap-3'
      }`}>
        <div className="hidden h-full md:flex">
          <EvalBar evaluation={evaluation} boardOrientation={boardOrientation} />
        </div>
        <div className={`min-w-0 flex-1 ${isReview ? 'review-board-canvas' : ''}`}>
          <ChessBoardView
            fen={fen}
            onPieceDrop={onPieceDrop}
            boardOrientation={boardOrientation}
            getLegalMoves={getLegalMoves}
            hintSquares={hintSquares}
            lastMove={lastMove}
            moveBadge={isReview ? moveBadge : null}
            allowMoves={allowMoves}
            showAnimations={showAnimations}
            turn={turn}
          />
        </div>
        <div className="md:hidden">
          <EvalBar evaluation={evaluation} boardOrientation={boardOrientation} layout="horizontal" />
        </div>
      </div>
      <div className={isReview ? 'px-1 md:px-0' : ''}>
        <PlayerBadge
          color={bottomPlayerColor}
          name={bottomPlayer.name}
          rating={bottomPlayer.rating}
          isActive={!isReview && turn === bottomPlayerColor && !isOver}
          isReview={isReview}
        />
      </div>
      {isReview && mobileTimeline && (
        <div className="mobile-review-timeline-wrap md:hidden">
          <MobileMoveTimeline
            reviews={mobileTimeline.reviews}
            selectedIndex={mobileTimeline.selectedIndex}
            onSelectMove={mobileTimeline.onSelectMove}
          />
        </div>
      )}
    </div>
  );
}
