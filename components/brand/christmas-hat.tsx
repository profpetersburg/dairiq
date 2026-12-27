'use client';

import { useEffect, useState } from 'react';
import { isChristmasSeason, msUntilNextKenyaDay } from '@/lib/christmas-season';

// Decorative and client-dated: cached landing HTML and installed PWAs do not
// keep a stale Christmas logo, and the first render matches server HTML.
export function ChristmasHat() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (timer !== undefined) clearTimeout(timer);
      const now = new Date();
      setVisible(isChristmasSeason(now));
      timer = setTimeout(update, msUntilNextKenyaDay(now));
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') update(); };
    update();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  if (!visible) return null;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 58 42"
      className="pointer-events-none absolute -top-[0.78em] left-1/2 z-10 h-[1.12em] w-[1.55em] -translate-x-1/2 overflow-visible drop-shadow-sm"
    >
      <path d="M6 33C10 20 14 6 27 3 38 0 47 7 50 18L42 24C39 16 35 15 33 17L37 31Z" fill="#cf2338" stroke="#8d1728" strokeWidth="1.2" strokeLinejoin="round"/>
      <path d="M12 28C16 15 20 8 27 6 20 15 19 22 18 30Z" fill="#ff6673" opacity=".7"/>
      <path d="M32 15C30 19 30 25 33 30L37 31 33 17C35 15 39 16 42 24L45 22C40 13 36 12 32 15Z" fill="#9f1b2d"/>
      <rect x="4" y="28" width="36" height="11" rx="5.5" fill="#fffdfb" stroke="#d6e0df" strokeWidth="1.1" transform="rotate(-7 22 33.5)"/>
      <circle cx="48" cy="24" r="7" fill="#fffdfb" stroke="#d6e0df" strokeWidth="1.1"/>
    </svg>
  );
}
