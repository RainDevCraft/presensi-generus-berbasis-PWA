import React from 'react';
import {Moon, Sun} from 'lucide-react';
import {useTheme} from '../context/ThemeContext';

export const ThemeToggleButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isDark, toggleTheme} = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
      title={isDark ? 'Mode Terang' : 'Mode Gelap'}
      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
      )}
      {!compact ? (
        <span>{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
      ) : (
        <span className="hidden sm:inline">{isDark ? 'Terang' : 'Gelap'}</span>
      )}
    </button>
  );
};
