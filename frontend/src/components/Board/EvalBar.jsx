import { motion } from 'framer-motion';
import {
  formatEvaluationLabel,
  getEvaluationSign,
  isMateEvaluation,
} from '../../utils/formatEvaluation';

export default function EvalBar({ evaluation, boardOrientation = 'white' }) {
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

  const topLabel = isFlipped ? 'W' : 'B';
  const bottomLabel = isFlipped ? 'B' : 'W';

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <span className="text-[10px] font-mono text-text-dim font-bold">{topLabel}</span>
      <div className="relative w-7 h-full min-h-[320px] rounded-md bg-white overflow-hidden border border-border-glass shadow-inner">
        {/* Black fill */}
        <motion.div
          className={`absolute left-0 right-0 bg-[#1e1e1e] ${isFlipped ? 'bottom-0' : 'top-0'}`}
          animate={{ height: `${100 - whitePercent}%` }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        />

        {/* Eval text indicator */}
        <div className={`relative z-10 w-full h-full flex flex-col justify-between p-1.5 pointer-events-none ${isFlipped ? 'flex-col-reverse' : ''}`}>
          {/* Black score (if Black is leading) */}
          <div className="flex justify-center">
            {!isWhiteAhead && (
              <span className="text-[10px] font-mono font-bold text-white drop-shadow-sm">
                {displayText}
              </span>
            )}
          </div>

          {/* White score (if White is leading or equal) */}
          <div className="flex justify-center">
            {isWhiteAhead && (
              <span className="text-[10px] font-mono font-bold text-[#161512] drop-shadow-sm">
                {displayText}
              </span>
            )}
          </div>
        </div>
      </div>
      <span className="text-[10px] font-mono text-text-dim font-bold">{bottomLabel}</span>
    </div>
  );
}
