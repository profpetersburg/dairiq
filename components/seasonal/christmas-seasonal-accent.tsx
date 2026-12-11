'use client';

import { useEffect, useState } from 'react';
import { Gift, Sparkles, Snowflake } from 'lucide-react';

type ChristmasSeasonalAccentProps = {
  variant: 'landing' | 'app';
};

function isChristmasSeason(date: Date) {
  const month = date.getMonth();
  const day = date.getDate();

  // Runs every year from 25 November through 6 January (inclusive).
  return (month === 10 && day >= 25) || (month === 11) || (month === 0 && day <= 6);
}

export function ChristmasSeasonalAccent({ variant }: ChristmasSeasonalAccentProps) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const refreshSeason = () => setActive(isChristmasSeason(new Date()));
    refreshSeason();

    // Re-check on a short interval and when the tab/PWA becomes visible so
    // the seasonal treatment expires automatically even in a long-lived session.
    const interval = window.setInterval(refreshSeason, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshSeason();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', refreshSeason);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', refreshSeason);
    };
  }, []);

  if (!active) return null;

  if (variant === 'landing') {
    return (
      <div
        role="note"
        aria-label="DairiQ Christmas greetings"
        className="relative z-40 flex min-h-10 items-center justify-center gap-2 overflow-hidden bg-[#103d2e] px-3 py-2 text-center text-xs font-medium text-white sm:text-sm"
      >
        <Snowflake aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#f2c66d]" />
        <span>Season’s greetings from DairiQ — wishing you and your herd a healthy, fruitful Christmas.</span>
        <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#f2c66d]" />
        <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 h-20 w-20 rounded-full bg-white/5 blur-xl" />
      </div>
    );
  }

  return (
    <div
      role="note"
      aria-label="DairiQ Christmas greetings"
      className="mb-4 flex items-center gap-3 overflow-hidden rounded-2xl border border-amber-300/40 bg-gradient-to-r from-[#103d2e] via-[#174d39] to-[#22583f] px-3.5 py-3 text-white shadow-sm sm:px-4"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#f4cf83]">
        <Gift aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-tight">Merry Christmas from DairiQ</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-white/80">Wishing you, your family and your herd a healthy and fruitful season.</span>
      </span>
      <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-[#f4cf83]" />
    </div>
  );
}
