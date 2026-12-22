'use client';

import { useEffect, useState } from 'react';
import { Icon } from './icon';

const pad = (n: number) => String(n).padStart(2, '0');

function parts(ms: number) {
  const s = Math.floor(ms / 1000);
  return {
    d: Math.floor(s / 86400),
    h: Math.floor((s % 86400) / 3600),
    m: Math.floor((s % 3600) / 60),
    s: s % 60,
  };
}

/**
 * Live time-left pill. Over a day `2d 04h`, under `2:14:05`; flood under an hour.
 * Renders the server's view first (`now` = undefined → computed after mount) to avoid a hydration mismatch.
 */
export function Countdown({
  endsAt,
  endedLabel = 'Ended',
  className = '',
}: {
  endsAt: string;
  endedLabel?: string;
  className?: string;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const base = `inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-xs leading-4 font-medium tabular-nums whitespace-nowrap ${className}`;
  if (now === null) {
    return <span className={`${base} bg-surface-raised text-ink`}>&nbsp;</span>;
  }
  const left = new Date(endsAt).getTime() - now;
  if (left <= 0) {
    return <span className={`${base} px-0 text-ink-muted`}>{endedLabel}</span>;
  }
  const { d, h, m, s } = parts(left);
  const text = d > 0 ? `${d}d ${pad(h)}h` : `${h > 0 ? `${h}:` : ''}${pad(m)}:${pad(s)}`;
  const spoken =
    d > 0 ? `${d} days ${h} hours` : h > 0 ? `${h} hours ${m} minutes` : `${m} minutes`;
  return (
    <span
      className={`${base} ${left < 3_600_000 ? 'bg-flood text-on-flood' : 'bg-surface-raised text-ink'}`}
    >
      <Icon name="clock" size={13} />
      <span aria-hidden>{text}</span>
      <span className="sr-only">Ends in {spoken}</span>
    </span>
  );
}
