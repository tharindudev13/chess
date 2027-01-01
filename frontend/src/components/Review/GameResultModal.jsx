import { X } from 'lucide-react';

export default function GameResultModal({ metadata, onClose, onReviewAgain, onBackToOverview }) {
  if (!metadata) return null;

  const outcomeColor = metadata.userOutcome === 'win'
    ? '#81b64c'
    : metadata.userOutcome === 'loss'
      ? '#e68a2e'
      : '#d4d4d8';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-result-title"
        className="w-full max-w-sm rounded-xl border border-[#3a3a3a] bg-[#1e1e1e] p-4 text-[#f3f4f6] sm:p-5"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#a1a1aa]">Game complete</p>
            <h2 id="game-result-title" className="mt-1 text-xl font-semibold" style={{ color: outcomeColor }}>
              {metadata.resultLabel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close game result"
            className="rounded-md border border-[#3a3a3a] p-1.5 text-[#d4d4d8] hover:bg-[#2a2a2a]"
          >
            <X size={16} />
          </button>
        </div>
        {metadata.reason && (
          <p className="mt-3 text-sm text-[#d4d4d8]">{metadata.reason}</p>
        )}
        {metadata.rating && (
          <p className="mt-2 text-sm text-[#d4d4d8]">
            Your rating: <strong style={{ color: metadata.ratingChange > 0 ? '#81b64c' : metadata.ratingChange < 0 ? '#e68a2e' : '#f3f4f6' }}>
              {metadata.rating}
              {Number.isFinite(metadata.ratingChange) && (
                <> ({metadata.ratingChange > 0 ? '+' : ''}{metadata.ratingChange})</>
              )}
            </strong>
          </p>
        )}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={onReviewAgain}
            className="rounded-lg bg-[#81b64c] px-3 py-2 text-sm font-semibold text-[#161616] hover:bg-[#91c75b]"
          >
            Review Again
          </button>
          <button
            type="button"
            onClick={onBackToOverview}
            className="rounded-lg border border-[#3a3a3a] bg-[#262626] px-3 py-2 text-sm font-medium text-[#f3f4f6] hover:bg-[#303030]"
          >
            Back to Overview
          </button>
        </div>
      </section>
    </div>
  );
}
