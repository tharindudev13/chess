import { MOVE_QUALITY, QUALITY_COLORS, normalizeMoveQuality } from '../../utils/constants';
import { formatEvaluationLabel } from '../../utils/formatEvaluation';

const WIDTH = 640;
const HEIGHT = 100;
const MIDLINE = HEIGHT / 2;
const MAX_CP = 800;
const KEY_MOVE_QUALITIES = new Set([
  MOVE_QUALITY.BRILLIANT,
  MOVE_QUALITY.GREAT,
  MOVE_QUALITY.MISS,
  MOVE_QUALITY.MISTAKE,
  MOVE_QUALITY.BLUNDER,
]);

function getPoint(index, total, evalCp) {
  const x = total === 1 ? WIDTH / 2 : (index / (total - 1)) * WIDTH;
  const boundedCp = Math.max(-MAX_CP, Math.min(MAX_CP, evalCp));
  const y = MIDLINE - (boundedCp / MAX_CP) * MIDLINE;
  return { x, y };
}

export default function EvaluationGraph({
  evaluations,
  reviews,
  selectedIndex,
  onSelectMove,
  isLoading,
  compact = false,
}) {
  const graphHeightClass = compact ? 'h-[70px]' : 'h-[86px]';
  const sectionPaddingClass = compact ? 'p-0' : 'p-2.5';

  if (!evaluations?.length) {
    return (
      <section className={`rounded-lg border border-[#2e2e2e] bg-[#1e1e1e] ${sectionPaddingClass}`}>
        <div className="mb-1.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[#d4d4d8]">
            Advantage Graph
          </h3>
          {isLoading && <span className="text-[11px] text-[#a1a1aa]">Preparing…</span>}
        </div>
        <div className={`flex ${graphHeightClass} items-center justify-center rounded bg-[#262421] text-xs text-[#a1a1aa]`}>
          {isLoading ? 'Evaluating positions locally' : 'Evaluation graph unavailable'}
        </div>
      </section>
    );
  }

  const points = evaluations.map((item, index) => ({
    ...getPoint(index, evaluations.length, item.evalCp),
    evalCp: item.evalCp,
    normalizedEval: item.normalizedEval,
    mateIn: item.mateIn,
    evalLabel: item.evalLabel,
    isCheckmate: item.isCheckmate,
    san: item.san,
    moveIndex: item.moveIndex,
    quality: normalizeMoveQuality(item.quality ?? reviews?.[item.moveIndex]?.quality),
  }));
  const linePath = points
    .map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`)
    .join(' ');
  const areaPath = `${linePath} L ${WIDTH} ${HEIGHT} L 0 ${HEIGHT} Z`;
  const selectedPoint = points.find((point) => point.moveIndex === selectedIndex);

  const selectAtPointer = (event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const index = Math.round(ratio * (evaluations.length - 1));
    onSelectMove(evaluations[index].moveIndex);
  };

  return (
    <section className={`rounded-lg border border-[#2e2e2e] bg-[#1e1e1e] ${sectionPaddingClass}`}>
      {!compact && (
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[#d4d4d8]">
            Advantage Graph
          </h3>
          {selectedPoint && (
            <span className="font-mono text-xs text-[#d4d4d8]">
              {formatEvaluationLabel(selectedPoint)}
            </span>
          )}
        </div>
      )}
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Evaluation graph. Click to review a move."
        className={`block ${graphHeightClass} w-full cursor-crosshair rounded bg-[#262421]`}
        preserveAspectRatio="none"
        onClick={selectAtPointer}
      >
        <path d={areaPath} fill="#f0f0f0" />
        <line
          x1="0"
          x2={WIDTH}
          y1={MIDLINE}
          y2={MIDLINE}
          stroke="#77746f"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={linePath}
          fill="none"
          stroke="#d4d4d8"
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
        />
        {selectedPoint && (
          <line
            x1={selectedPoint.x}
            x2={selectedPoint.x}
            y1="0"
            y2={HEIGHT}
            stroke="#f59e0b"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}
        {points.map((point) => (
          KEY_MOVE_QUALITIES.has(point.quality) && (
            <circle
              key={point.moveIndex}
              cx={point.x}
              cy={point.y}
              r="5"
              fill={QUALITY_COLORS[point.quality]}
              // stroke="#262421"
              strokeWidth="1.25"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )
        ))}
      </svg>
      {!compact && (
        <div className="mt-1 flex justify-between text-[10px] font-mono text-[#a1a1aa]">
          <span>Black</span>
          <span>0.0</span>
          <span>White</span>
        </div>
      )}
    </section>
  );
}
