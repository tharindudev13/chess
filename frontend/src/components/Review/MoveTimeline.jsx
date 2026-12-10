import { useEffect, useRef } from 'react';
import { MOVE_QUALITY, QUALITY_COLORS, normalizeMoveQuality } from '../../utils/constants';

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
        <span>{entry.move.num.replace(/^\d+\.(\.\.)?\s*/, '')}</span>
        <span className="sr-only">{side} move</span>
      </button>
    </td>
  );
}

export default function MoveTimeline({ reviews, selectedIndex, onSelectMove, fillAvailableHeight = false }) {
  const scrollContainerRef = useRef(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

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

  if (!reviews || reviews.length === 0) return null;
  const rows = buildMoveRows(reviews);

  return (
    <section className={fillAvailableHeight ? 'flex min-h-0 flex-1 flex-col' : ''}>
      <h3 className="mb-2 flex-shrink-0 text-xs font-semibold uppercase tracking-wider text-[#d4d4d8]">
        Move Timeline
      </h3>
      <div
        ref={scrollContainerRef}
        className={`overflow-y-auto rounded-lg border border-[#2e2e2e] bg-[#1b1b1b] ${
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
    </section>
  );
}
