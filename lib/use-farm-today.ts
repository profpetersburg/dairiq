'use client';
import { useEffect, useState } from 'react';
import { farmDateKey, farmTimeZone } from '@/lib/farm-date';

export function useFarmToday(timezone?: string | null) {
  const zone = farmTimeZone(timezone);
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock((previous) => farmDateKey(previous, zone) === farmDateKey(now, zone) ? previous : now);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [zone]);
  return farmDateKey(new Date(Math.max(clock.getTime(), Date.now())), zone);
}
