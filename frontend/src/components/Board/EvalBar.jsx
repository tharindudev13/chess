import { motion } from 'framer-motion';
import {
  formatEvaluationLabel,
  getEvaluationSign,
  isMateEvaluation,
} from '../../utils/formatEvaluation';

export default function EvalBar({ evaluation, boardOrientation = 'white', layout = 'vertical' }) {
  // evaluation: { type: 'cp' | 'mate', value: number }
  // Convert to percentage: 50% = even, 100% = white winning, 0% = black winning

  let whitePercent = 50;
  let displayText = '0.0';

  if (evaluation) {
    const value = Number(evaluation.value);
    const normalizedEval = Number.isFinite(evaluation.normalizedEval)
      ? evaluation.normalizedEval
      : evaluation.type === 'mate'
        ? value
        : value / 100;
    const isMateSentinel = Number.isFinite(normalizedEval) && Math.abs(normalizedEval) >= 99;

    if (isMateEvaluation(evaluation) || isMateSentinel) {
      const sign = getEvaluationSign(evaluation);
      whitePercent = sign > 0 ? 100 : sign < 0 ? 0 : 50;
    } else {
      // Clamp centipawns to ±500 for display
      const cp = Math.max(-500, Math.min(500, Number.isFinite(value) ? value : 0));
      whitePercent = 50 + (cp / 500) * 45; // Maps -500..500 to 5..95
    }
    displayText = formatEvaluationLabel(evaluation);
  }

  const isWhiteAhead = whitePercent >= 50;
  const isFlipped = boardOrientation === 'black';
  const isHorizontal = layout === 'horizontal';
  const labelAtBottom = isWhiteAhead !== isFlipped;

  const topLabel = isFlipped ? 'W' : 'B';
  const bottomLabel = isFlipped ? 'B' : 'W';

  return (
    <div className={`eval-bar ${isHorizontal ? 'eval-bar-horizontal' : 'eval-bar-vertical'} flex select-none ${isHorizontal
      ? 'w-full flex-row items-center'
      : 'h-full flex-col items-center gap-1.5'
    }`}>
      {!isHorizontal && (
        <span className="text-[10px] font-mono font-bold text-text-dim">{topLabel}</span>
      )}
      <div
        className={`eval-bar-track relative ${
        isHorizontal
          ? 'h-5 w-full bg-[#272A30]'
          : 'h-full min-h-[280px] w-7 bg-[#EAECEF]'
        }`}
        style={{
          backgroundColor: isHorizontal ? '#272A30' : '#EAECEF',
          overflow: isHorizontal ? 'hidden' : 'visible',
        }}
      >
        {isHorizontal ? (
          <div
            className="absolute left-0 top-0 h-full rounded-[inherit] bg-[#EAECEF]"
            style={{
              width: `${whitePercent}%`,
              transition: 'width 320ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        ) : (
          <motion.div
            className={`absolute left-0 right-0 rounded-[inherit] bg-[#272A30] ${
              isFlipped ? 'bottom-0' : 'top-0'
            }`}
            animate={{ height: `${100 - whitePercent}%` }}
            transition={{ height: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
          />
        )}
        <div className={`pointer-events-none absolute ${
          isHorizontal ? 'left-1/2 top-0 h-full w-px' : 'left-0 right-0 top-1/2 h-px'
        } bg-black/20`} />
        <span
          className={`pointer-events-none absolute z-10 font-mono font-bold tabular-nums ${
            isHorizontal
              ? 'inset-0 flex items-center justify-center text-[10px]'
              : `left-1/2 flex -translate-x-1/2 justify-center text-[10px] ${
                labelAtBottom ? 'bottom-1.5' : 'top-1.5'
              }`
          }`}
        >
          <span className={`rounded-[3px] px-1 ${
            isWhiteAhead ? 'bg-[#EAECEF] text-[#161512]' : 'bg-[#272A30] text-[#F8FAFC]'
          }`}>
            {displayText}
          </span>
        </span>
      </div>
      {!isHorizontal && (
        <span className="text-[10px] font-mono font-bold text-text-dim">{bottomLabel}</span>
      )}
    </div>
  );
}
