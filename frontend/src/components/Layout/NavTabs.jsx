import { motion } from 'framer-motion';
import { Swords, Terminal, BookOpen } from 'lucide-react';

const TABS = [
  { id: 'arena', label: 'Match Arena', icon: Swords },
  { id: 'terminal', label: 'Next Move', icon: Terminal },
  { id: 'review', label: 'Game Review', icon: BookOpen },
];

export default function NavTabs({ activeTab, onTabChange, showNextMove = true }) {
  const visibleTabs = TABS.filter((tab) => tab.id !== 'terminal' || showNextMove);

  return (
    <div className="flex w-full min-w-0 items-center gap-1 rounded-xl border border-border-glass bg-bg-elevated/80 p-1">
      {visibleTabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <button
            key={tab.id}
            aria-label={tab.label}
            title={tab.label}
            onClick={() => onTabChange(tab.id)}
            className={`relative flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-sm font-medium transition-colors duration-200 sm:px-4 ${
              isActive
                ? 'text-text-primary'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            {isActive && (
              <motion.div
                className="absolute inset-0 rounded-lg bg-bg-surface border border-border-glass"
                layoutId="activeTab"
                transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              />
            )}
            <span className="relative z-10 flex items-center gap-2">
              <Icon size={16} />
              <span className="hidden sm:inline">{tab.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
