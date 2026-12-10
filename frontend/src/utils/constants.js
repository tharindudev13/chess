// ── API ──
export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'https://chess-44np.onrender.com';

export const MOVE_QUALITY = Object.freeze({
  BOOK: 'Book',
  BRILLIANT: 'Brilliant',
  GREAT: 'Great',
  BEST: 'Best',
  EXCELLENT: 'Excellent',
  GOOD: 'Good',
  INACCURACY: 'Inaccuracy',
  MISS: 'Miss',
  MISTAKE: 'Mistake',
  BLUNDER: 'Blunder',
});

export const MOVE_QUALITIES = Object.freeze(Object.values(MOVE_QUALITY));

const MOVE_QUALITY_BY_NORMALIZED_LABEL = Object.freeze(
  Object.fromEntries(MOVE_QUALITIES.map((quality) => [quality.toLowerCase(), quality]))
);
const MOVE_QUALITY_ALIASES = Object.freeze({
  best_move: MOVE_QUALITY.BEST,
  great_move: MOVE_QUALITY.GREAT,
  good_move: MOVE_QUALITY.GOOD,
  book_standard: MOVE_QUALITY.BOOK,
});

export function normalizeMoveQuality(quality) {
  if (typeof quality !== 'string') return null;
  const key = quality.trim().toLowerCase().replace(/\s+/g, '_');
  return MOVE_QUALITY_BY_NORMALIZED_LABEL[key] || MOVE_QUALITY_ALIASES[key] || null;
}

// ── Move Quality → Color Map ──
// Maps every quality label the backend can return to a specific hex color
export const QUALITY_COLORS = {
  [MOVE_QUALITY.BOOK]: '#a88865',       // Warm tan / book brown
  [MOVE_QUALITY.BRILLIANT]: '#1baca6',  // Bright teal / cyan
  [MOVE_QUALITY.GREAT]: '#5c8bb0',      // Steel blue
  [MOVE_QUALITY.BEST]: '#4ade80',       // Vibrant bright green
  [MOVE_QUALITY.EXCELLENT]: '#86efac',  // Light mint green
  [MOVE_QUALITY.GOOD]: '#65a30d',       // Olive / leaf green
  [MOVE_QUALITY.INACCURACY]: '#f7c631', // Golden yellow
  [MOVE_QUALITY.MISTAKE]: '#e68a2e',    // Warm orange
  [MOVE_QUALITY.MISS]: '#ff7769',       // Coral red
  [MOVE_QUALITY.BLUNDER]: '#ca3431',    // Vivid red
};

// ── Quality → CSS class suffix ──
export const QUALITY_CLASS = {
  [MOVE_QUALITY.BOOK]: 'book',
  [MOVE_QUALITY.BRILLIANT]: 'brilliant',
  [MOVE_QUALITY.GREAT]: 'great',
  [MOVE_QUALITY.BEST]: 'best',
  [MOVE_QUALITY.EXCELLENT]: 'excellent',
  [MOVE_QUALITY.GOOD]: 'good',
  [MOVE_QUALITY.INACCURACY]: 'inaccuracy',
  [MOVE_QUALITY.MISS]: 'miss',
  [MOVE_QUALITY.MISTAKE]: 'mistake',
  [MOVE_QUALITY.BLUNDER]: 'blunder',
};

// ── Time Control Presets ──
export const TIME_CONTROLS = [
  { label: '1 min', value: 60, tag: 'Bullet' },
  { label: '3 min', value: 180, tag: 'Blitz' },
  { label: '5 min', value: 300, tag: 'Blitz' },
  { label: '10 min', value: 600, tag: 'Rapid' },
  { label: '15 min', value: 900, tag: 'Rapid' },
  { label: '∞', value: null, tag: 'Unlimited' },
];

// ── Board Colors ──
export const BOARD_COLORS = {
  lightSquare: '#b8b579',
  darkSquare: '#6b8a3e',
};

// ── Starting FEN ──
export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
