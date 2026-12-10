import { motion } from 'framer-motion';
import {
  MOVE_QUALITY,
  QUALITY_COLORS,
  QUALITY_CLASS,
  normalizeMoveQuality,
} from '../../utils/constants';

export default function MoveBadge({ move, isSelected, onClick }) {
  const normalizedQuality = normalizeMoveQuality(move.quality);
  const quality = normalizedQuality || move.quality || MOVE_QUALITY.BOOK;
  const color = normalizedQuality
    ? QUALITY_COLORS[normalizedQuality]
    : quality === MOVE_QUALITY.BOOK ? QUALITY_COLORS[MOVE_QUALITY.BOOK] : '#9e9b97';
  const cls = normalizedQuality
    ? QUALITY_CLASS[normalizedQuality]
    : 'book';

  return (
    <motion.button
      onClick={onClick}
      className={`relative px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium border transition-all duration-200 quality-bg-${cls} ${
        isSelected
          ? 'ring-2 ring-white/40 ring-offset-1 ring-offset-bg-deep'
          : ''
      }`}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
    >
      <span style={{ color }}>{move.num}</span>
      {/* Quality dot */}
      <span
        className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full"
        style={{ backgroundColor: color }}
      />
    </motion.button>
  );
}
