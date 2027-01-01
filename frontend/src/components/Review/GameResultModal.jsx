import { Bot, Flame, Timer, X, Zap } from 'lucide-react';
import { createPortal } from 'react-dom';
import MoveQualityBadge from '../Board/MoveQualityBadge';

function getTimeClassFromPgn(pgn) {
  const timeControl = pgn.match(/^\s*\[TimeControl\s+"([^"]+)"\]/im)?.[1];
  if (!timeControl) return '';
  if (timeControl.includes('/')) return 'daily';

  const match = timeControl.match(/^(\d+)(?:\+(\d+))?$/);
  if (!match) return '';
  const totalSeconds = Number(match[1]) + 40 * Number(match[2] || 0);
  if (totalSeconds < 180) return 'bullet';
  if (totalSeconds < 600) return 'blitz';
  return 'rapid';
}

export default function GameResultModal({
  metadata,
  pgn = '',
  ratingDiff,
  moveStats = [],
  onClose,
  onReplay,
  onAnalyzeAnother,
  onViewOverview,
}) {
  if (!metadata) return null;

  const outcomeColor = metadata.userOutcome === 'win'
    ? '#22C55E'
    : metadata.userOutcome === 'loss'
      ? '#F59E0B'
      : '#CBD5E1';
  const resultTitle = metadata.userOutcome === 'win'
    ? '🏆 You Won!'
    : metadata.userOutcome === 'loss'
      ? '⚔️ You Lost'
      : metadata.userOutcome === 'draw'
        ? '🤝 Draw'
        : metadata.resultLabel || 'Game Complete';
  const coachLine = metadata.userOutcome === 'win'
    ? 'Nice! Let us review how you secured that win.'
    : metadata.userOutcome === 'loss'
      ? 'Tough match! Let us review the key turning points together.'
      : 'Well fought! Let us check where either side could have pushed for a win.';
  const hasRating = metadata.rating !== null
    && metadata.rating !== undefined
    && Number.isFinite(Number(metadata.rating));
  const availableRatingDiff = ratingDiff ?? metadata.ratingDiff ?? metadata.ratingChange;
  const hasRatingChange = metadata.rated
    && availableRatingDiff !== null
    && availableRatingDiff !== undefined
    && Number.isFinite(Number(availableRatingDiff));
  const timeClass = String(
    metadata.time_class
    || metadata.timeClass
    || getTimeClassFromPgn(pgn)
    || '',
  ).toLowerCase();
  const RatingTimeIcon = timeClass === 'bullet'
    ? Flame
    : timeClass === 'blitz'
      ? Zap
      : Timer;
  const ratingChange = hasRatingChange ? Number(availableRatingDiff) : null;
  const ratingChangeColor = ratingChange === null || ratingChange === 0
    ? '#94A3B8'
    : ratingChange > 0
      ? '#22C55E'
      : '#EF4444';
  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/70 p-4"
      style={{ zIndex: 1000 }}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-result-title"
        className="relative my-auto w-[90%] max-w-[360px] space-y-4 rounded-[14px] border p-5 text-[#F3F4F6]"
        style={{
          background: '#24262B',
          borderColor: 'rgba(255,255,255,0.08)',
          boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close game result"
          className="absolute right-3 top-3 rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={18} />
        </button>

        <header className="space-y-1 pr-5 text-center">
          <h2 id="game-result-title" className="text-xl font-bold tracking-tight" style={{ color: outcomeColor }}>
            {resultTitle}
          </h2>
          <p className="text-xs font-medium capitalize text-slate-400">
            {metadata.reason || 'Game Complete'}
          </p>
        </header>

        {(hasRating || hasRatingChange) && (
          <div className="text-center">
            <div className="flex items-center justify-center gap-2 text-lg font-bold tabular-nums text-white">
              <RatingTimeIcon
                size={16}
                aria-hidden="true"
                className={timeClass === 'bullet' ? 'text-orange-400' : timeClass === 'blitz' ? 'text-amber-300' : 'text-slate-400'}
              />
              {hasRating && <span>{Number(metadata.rating)}</span>}
              {hasRatingChange && (
                <span style={{ color: ratingChangeColor }}>
                  {ratingChange >= 0 ? '+' : ''}{ratingChange}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[10px] font-medium text-slate-500">Rating</div>
          </div>
        )}

        <div className="flex items-start gap-2.5">
          <div className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
            <Bot size={17} />
          </div>
          <div className="relative rounded-xl bg-white px-3 py-2.5 text-xs leading-relaxed text-gray-800 shadow-sm">
            <span aria-hidden="true" className="absolute -left-1 top-3 h-2 w-2 rotate-45 bg-white" />
            <span className="relative">{coachLine}</span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {moveStats.map((stat) => {
            return (
              <div
                key={stat.label}
                className="min-w-0 rounded-lg border border-white/[0.06] bg-[#1D1F23] px-2 py-2 text-center"
              >
                <div className="mb-1 flex justify-center gap-2">
                  <MoveQualityBadge quality={stat.label} size="" />
                  <div className="truncate text-sm font-bold text-slate-100">{stat.count}</div>
                </div>
                <div className="mt-0.5 truncate text-[10px] text-slate-400">{stat.label}</div>
              </div>
            );
          })}
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onViewOverview}
            className="flex w-full items-center justify-center gap-2 rounded-lg border-b-4 border-emerald-800 bg-[#22C55E] px-4 py-3 text-sm font-bold text-[#102014] transition-colors hover:bg-[#34D66D] active:translate-y-0.5 active:border-b-2"
          >
            View Overview
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onReplay}
              className="rounded-lg border border-white/[0.06] bg-[#32353C] px-3 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-[#3E424B]"
            >
              Replay
            </button>
            <button
              type="button"
              onClick={onAnalyzeAnother}
              className="rounded-lg border border-white/[0.06] bg-[#32353C] px-3 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-[#3E424B]"
            >
              Analyze Another
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
