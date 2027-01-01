import { motion } from 'framer-motion';

export default function Workspace({
  leftColumn,
  rightColumn,
  headerAction,
  boardVisible = true,
  isReview = false,
}) {
  return (
    <div className="min-h-screen bg-bg-deep">
      {/* Header */}
      <header className={`border-b border-border-glass px-4 py-3 sm:px-6 sm:py-4 ${
        isReview && boardVisible ? 'mobile-review-header' : ''
      }`}>
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/gemini-svg.svg" alt="CheckMate.ai Logo" className="w-8 h-8 rounded-lg object-contain shadow-md" />
            <h1 className="font-heading text-xl font-bold text-text-primary tracking-wide">
              CheckMate.ai
            </h1>
            <span className="text-xs text-text-dim font-mono ml-2 hidden sm:inline">AI COACH v1.1.0</span>
          </div>
          {headerAction}
        </div>
      </header>

      {/* Main 2-Column Grid */}
      <main className={`mx-auto w-full max-w-[1600px] ${
        isReview && boardVisible ? 'p-0 md:p-4 lg:p-6' : 'p-3 sm:p-4 lg:p-6'
      } ${isReview && boardVisible ? 'mobile-review-workspace' : ''}`}>
        <motion.div
          className={`grid grid-cols-1 items-start ${
            isReview && boardVisible ? 'gap-0 md:gap-5' : 'gap-4 md:gap-5'
          } ${
            boardVisible
              ? isReview
                ? 'lg:grid-cols-[minmax(0,3fr)_minmax(320px,1fr)] lg:gap-6'
                : 'lg:grid-cols-[minmax(360px,520px)_minmax(0,1fr)] lg:gap-6'
              : 'lg:grid-cols-1'
          }`}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        >
          {/* Left Column — Board */}
          {boardVisible && (
            <div className={`min-w-0 ${isReview ? 'review-board-column' : ''}`}>
              {leftColumn}
            </div>
          )}

          {/* Right Column — Feature Windows */}
          <div className={`flex min-w-0 flex-col gap-4 ${
            boardVisible ? '' : 'w-full'
          } ${isReview && boardVisible ? 'review-workspace-panel' : ''}`}>
            {rightColumn}
          </div>
        </motion.div>
      </main>
    </div>
  );
}
