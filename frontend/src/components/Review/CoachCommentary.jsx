import { motion, AnimatePresence } from 'framer-motion';
import { TrendingDown } from 'lucide-react';
import {
  MOVE_QUALITY,
  QUALITY_COLORS,
  normalizeMoveQuality,
} from '../../utils/constants';
import MoveLabel from './MoveLabel';

export default function CoachCommentary({ move }) {
  if (!move) return null;

  const normalizedQuality = normalizeMoveQuality(move.quality);
  const quality = normalizedQuality || move.quality || MOVE_QUALITY.BOOK;
  const color = normalizedQuality
    ? QUALITY_COLORS[normalizedQuality]
    : quality === MOVE_QUALITY.BOOK ? QUALITY_COLORS[MOVE_QUALITY.BOOK] : '#9e9b97';
  const rawCplLoss = Number(move.cpl_loss);
  const cplLoss = Number.isFinite(rawCplLoss) ? Math.max(0, rawCplLoss) : 0;

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={`${move.num}-${move.quality}-${move.explanation}`}
        initial={{ opacity: 0, scale: 0.95, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -6 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="rounded-xl border bg-[#1e1e1e] p-3"
        style={{ borderColor: `${color}80`, borderLeftWidth: '4px' }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="rounded-md border px-2 py-1 text-[11px] font-bold uppercase tracking-wide"
              style={{ borderColor: `${color}70`, color }}
            >
              {quality}
            </span>
            <span className="min-w-0 truncate text-base font-semibold text-[#f3f4f6]">
              <MoveLabel san={move.num} />
            </span>
          </div>

          {move.cpl_loss !== undefined && move.cpl_loss !== null && (
            <div className="flex flex-shrink-0 items-center gap-1.5 text-sm text-[#d4d4d8]">
              <TrendingDown size={14} />
              <span className="font-mono font-medium">
                CPL: {cplLoss}
              </span>
            </div>
          )}
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="mt-2"
        >
          <p className="text-[15px] leading-[1.5] text-[#f3f4f6]">
            {move.explanation}
          </p>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
