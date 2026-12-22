'use client';

import { useEffect, useState } from 'react';
import { THEME_KEY as KEY } from '@/lib/theme';
import { Icon } from './ui/icon';

/** Night is the default; Day is opt-in and remembered on this device. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<'night' | 'day' | null>(null);
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'day' ? 'day' : 'night');
  }, []);
  if (!theme) return <span className="h-9 w-24" aria-hidden />;
  const next = theme === 'day' ? 'night' : 'day';
  return (
    <button
      type="button"
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem(KEY, next);
        } catch {
          // Private mode: the switch still applies for this visit.
        }
        setTheme(next);
      }}
      className="inline-flex h-9 items-center gap-2 rounded-lg px-2 text-ink-muted hover:bg-surface-raised hover:text-ink"
    >
      <Icon name={next === 'day' ? 'sun' : 'moon'} size={16} />
      {next === 'day' ? 'Light mode' : 'Dark mode'}
    </button>
  );
}
