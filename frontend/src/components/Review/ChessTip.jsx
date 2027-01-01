import { useEffect, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

const CHESS_TIPS = [
  'Develop your knights and bishops before bringing your queen out.',
  'Fight for the center with pawns and active pieces.',
  'Castle early when the center is about to open.',
  'Before moving, check for checks, captures, and threats.',
  'A pinned piece cannot always defend what it appears to protect.',
  'Improve your least active piece before launching an attack.',
  'In rook endgames, active rooks are often more valuable than pawns.',
  'Place your king in front of your passed pawn in many endgames.',
  'Passed pawns become stronger when supported by your king.',
  'Trade pieces when ahead in material, not automatically when ahead.',
  'Look for zwischenzug moves before making an obvious recapture.',
  'A knight on an outpost is difficult for pawns to chase away.',
  'Avoid moving the same opening piece repeatedly without a reason.',
  'When ahead, reduce counterplay and keep your pieces protected.',
  'Use your opponent’s clock time to plan your candidate moves.',
  'In time trouble, choose sound moves you can verify quickly.',
  'Open files are valuable routes for rooks and queens.',
  'A defended attacker can be stronger than an undefended extra pawn.',
];

export default function ChessTip() {
  const [tipIndex, setTipIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTipIndex((current) => (current + 1) % CHESS_TIPS.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="mx-auto flex min-h-14 w-full max-w-lg items-start gap-2 rounded-lg border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
      <Lightbulb size={15} className="mt-0.5 flex-shrink-0 text-accent-yellow" />
      <div className="min-w-0">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
          Chess tip
        </div>
        <AnimatePresence mode="wait">
          <motion.p
            key={tipIndex}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.25 }}
            className="mt-0.5 text-xs leading-relaxed text-text-primary"
          >
            {CHESS_TIPS[tipIndex]}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}
