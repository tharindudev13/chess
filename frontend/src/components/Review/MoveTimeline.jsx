import { useEffect, useRef } from 'react';
import { MOVE_QUALITY, QUALITY_COLORS, normalizeMoveQuality } from '../../utils/constants';
import MoveLabel from './MoveLabel';

const EMPHASIZED_QUALITIES = new Set([
  MOVE_QUALITY.BRILLIANT,
  MOVE_QUALITY.GREAT,
  MOVE_QUALITY.INACCURACY,
  MOVE_QUALITY.MISS,
  MOVE_QUALITY.MISTAKE,
  MOVE_QUALITY.BLUNDER,
]);

function buildMoveRows(reviews) {
  const rows = new Map();
  reviews.forEach((move, index) => {
    const match = move.num.match(/^(\d+)\.(\.\.)?\s*(.+)$/);
    if (!match) return;

    const number = Number(match[1]);
    const side = match[2] ? 'black' : 'white';
    const row = rows.get(number) || { number, white: null, black: null };
    row[side] = { move, index };
    rows.set(number, row);
  });
  return [...rows.values()].sort((first, second) => first.number - second.number);
}

function MoveCell({ entry, side, isSelected, onSelect }) {
  if (!entry) return <td className="px-2 py-0.5" />;
  const quality = normalizeMoveQuality(entry.move.quality);
  const isEmphasized = EMPHASIZED_QUALITIES.has(quality);
  const textColor = isEmphasized ? QUALITY_COLORS[quality] : '#e5e7eb';

  return (
    <td className="px-1 py-0.5">
      <button
        type="button"
        data-move-index={entry.index}
        aria-label={`${entry.move.num}, ${entry.move.quality}`}
        aria-pressed={isSelected}
        onClick={() => onSelect(entry.index)}
        className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] transition-colors ${
          isSelected ? 'bg-[#383838]' : 'hover:bg-white/[0.06]'
        }`}
        style={{ color: textColor }}
      >
        {isEmphasized && (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 flex-shrink-0 rounded-full"
            style={{ backgroundColor: textColor }}
          />
        )}
        <MoveLabel
          san={entry.move.num.replace(/^\d+\.(\.\.)?\s*/, '')}
        />
        <span className="sr-only">{side} move</span>
      </button>
    </td>
  );
}

export default function MoveTimeline({ reviews, selectedIndex, onSelectMove, fillAvailableHeight = false }) {
  const scrollContainerRef = useRef(null);
  const mobileScrollContainerRef = useRef(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !container.clientWidth) return;

    if (selectedIndex === 0) {
      container.scrollTop = 0;
      return;
    }

    const selectedCell = container.querySelector(`[data-move-index="${selectedIndex}"]`);
    const selectedRow = selectedCell?.closest('tr');
    if (!selectedRow) return;

    const containerBounds = container.getBoundingClientRect();
    const rowBounds = selectedRow.getBoundingClientRect();
    const rowTop = container.scrollTop + rowBounds.top - containerBounds.top - container.clientTop;
    const rowBottom = rowTop + rowBounds.height;
    const stickyHeaderHeight = container.querySelector('thead')?.getBoundingClientRect().height || 0;
    const visibleTop = container.scrollTop + stickyHeaderHeight;
    const visibleBottom = container.scrollTop + container.clientHeight;

    if (rowTop < visibleTop) {
      container.scrollTo({ top: Math.max(0, rowTop - stickyHeaderHeight), behavior: 'smooth' });
    } else if (rowBottom > visibleBottom) {
      container.scrollTo({ top: rowBottom - container.clientHeight, behavior: 'smooth' });
    }
  }, [selectedIndex, reviews]);

  useEffect(() => {
    const container = mobileScrollContainerRef.current;
    if (!container || !container.clientWidth) return;

    if (selectedIndex === 0) {
      container.scrollTo({ left: 0, behavior: 'smooth' });
      return;
    }

    const selectedMove = container.querySelector(`[data-move-index="${selectedIndex}"]`);
    const selectedCard = selectedMove?.closest('[data-timeline-card]');
    if (!selectedCard) return;

    const containerBounds = container.getBoundingClientRect();
    const cardBounds = selectedCard.getBoundingClientRect();
    const targetLeft = container.scrollLeft
      + cardBounds.left
      - containerBounds.left
      - ((container.clientWidth - cardBounds.width) / 2);
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [selectedIndex, reviews]);

  if (!reviews || reviews.length === 0) return null;
  const rows = buildMoveRows(reviews);

  return (
    <section className={fillAvailableHeight ? 'flex min-h-0 flex-1 flex-col' : ''}>
      <h3 className="mb-2 flex-shrink-0 text-xs font-semibold uppercase tracking-wider text-[#d4d4d8]">
        Move Timeline
      </h3>
      <div
        ref={scrollContainerRef}
        className={`hidden overflow-y-auto rounded-lg border border-[#2e2e2e] bg-[#1b1b1b] md:block ${
        fillAvailableHeight ? 'min-h-0 flex-1' : 'max-h-[280px]'
        }`}
      >
        <table className="w-full table-fixed border-collapse text-[#e5e7eb]">
          <thead className="sticky top-0 z-10 bg-[#262626] text-[10px] uppercase tracking-wide text-[#a1a1aa]">
            <tr>
              <th scope="col" className="w-12 px-2 py-1.5 text-left font-semibold">#</th>
              <th scope="col" className="px-2 py-1.5 text-left font-semibold">White</th>
              <th scope="col" className="px-2 py-1.5 text-left font-semibold">Black</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr
                key={row.number}
                className={rowIndex % 2 === 0 ? 'bg-[#1b1b1b]' : 'bg-[#222222]'}
              >
                <th scope="row" className="px-2 py-1 text-left font-mono text-xs font-medium text-[#a1a1aa]">
                  {row.number}.
                </th>
                <MoveCell
                  entry={row.white}
                  side="White"
                  isSelected={row.white?.index === selectedIndex}
                  onSelect={onSelectMove}
                />
                <MoveCell
                  entry={row.black}
                  side="Black"
                  isSelected={row.black?.index === selectedIndex}
                  onSelect={onSelectMove}
                />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div
        ref={mobileScrollContainerRef}
        className="mobile-move-strip flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-lg border border-[#2e2e2e] bg-[#1b1b1b] p-2 md:hidden"
        aria-label="Move timeline"
      >
        {rows.map((row) => (
          <div
            key={row.number}
            data-timeline-card
            className="w-[31vw] min-w-[105px] max-w-[140px] flex-shrink-0 snap-center rounded-md border border-white/[0.06] bg-[#222222] p-2"
          >
            <div className="mb-1 border-b border-white/[0.06] pb-1 text-[10px] font-mono text-text-muted">
              {row.number}.
            </div>
            {[
              ['White', row.white],
              ['Black', row.black],
            ].map(([side, entry]) => {
              if (!entry) {
                return (
                  <div key={side} className="h-8 px-1 text-xs text-text-dim">
                    —
                  </div>
                );
              }

              const quality = normalizeMoveQuality(entry.move.quality);
              const isEmphasized = EMPHASIZED_QUALITIES.has(quality);
              return (
                <button
                  key={side}
                  type="button"
                  data-move-index={entry.index}
                  aria-label={`${entry.move.num}, ${entry.move.quality}`}
                  aria-pressed={entry.index === selectedIndex}
                  onClick={() => onSelectMove(entry.index)}
                  className={`flex h-8 w-full items-center gap-1.5 rounded px-1 text-left text-xs ${
                    entry.index === selectedIndex ? 'bg-white/10' : 'hover:bg-white/[0.05]'
                  }`}
                  style={{ color: isEmphasized ? QUALITY_COLORS[quality] : '#e5e7eb' }}
                >
                  <span className="w-3 flex-shrink-0 text-[9px] text-text-dim">
                    {side === 'White' ? 'W' : 'B'}
                  </span>
                  {isEmphasized && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 flex-shrink-0 rounded-full"
                      style={{ backgroundColor: QUALITY_COLORS[quality] }}
                    />
                  )}
                  <MoveLabel
                    san={entry.move.num.replace(/^\d+\.(\.\.)?\s*/, '')}
                    className="min-w-0"
                  />
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
