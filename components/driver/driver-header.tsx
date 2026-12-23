'use client';
import { useEffect, useState } from 'react';
import { Moon, Sun, LocateFixed } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { type DeliveryDriver, vehicleLabelKey } from '@/lib/marketplace';
export function DriverHeader({ driver, gps, online, onProfile }: { driver: DeliveryDriver; gps: boolean; online: boolean; onProfile: () => void }) {
  const { t, language, setLanguage } = usePreferences();
  const [dark,setDark]=useState(false);
  useEffect(() => {
    const root=document.documentElement;
    const previous=root.classList.contains('dark');
    let saved: string|null = null;
    try { saved=localStorage.getItem('dairiq-driver-theme'); } catch {}
    const value=saved ? saved==='dark' : previous || window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark',value);setDark(value);
    return () => {root.classList.toggle('dark',previous);};
  },[]);
  const toggle=()=>{const value=!dark;document.documentElement.classList.toggle('dark',value);setDark(value);try{localStorage.setItem('dairiq-driver-theme',value?'dark':'light')}catch{}};
  const initials=driver.full_name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();
  return <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
    <div className="mx-auto flex max-w-6xl min-h-16 items-center justify-between gap-2 px-3 py-2 sm:px-6">
      <button type="button" onClick={onProfile} className="flex min-w-0 items-center gap-2 text-left min-h-11" aria-label={t('mp.drv.profileTitle')}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground">{initials}</span>
        <span className="min-w-0"><span className="block truncate font-display text-sm font-semibold">{driver.full_name}</span><span className="block truncate text-xs text-muted-foreground">{t(vehicleLabelKey(driver.vehicle_type))}{driver.vehicle_registration ? ' · '+driver.vehicle_registration : ''}</span></span>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        {driver.is_active&&driver.verification_status==='VERIFIED'&&<button type="button" onClick={onProfile} className={'min-h-11 min-w-11 rounded-full px-2 text-xs font-medium border '+(gps?'border-success/30 bg-success/10 text-success':'border-border text-muted-foreground')}><LocateFixed aria-hidden className="inline h-3.5 w-3.5 sm:mr-1"/><span className="sr-only sm:not-sr-only">{t(gps?'mp.drv.ui.gpsActive':'mp.drv.ui.gpsPaused')}</span></button>}
        <span role="status" className={'rounded-full border px-2 py-2 text-xs font-semibold '+(online?'border-success/30 text-success':'border-warning/30 text-warning')}>{t(online?'mp.drv.ui.online':'mp.drv.ui.offline')}</span>
        <button type="button" onClick={toggle} aria-label={t('mp.drv.ui.theme')} className="grid h-11 w-11 place-items-center rounded-xl border">{dark?<Sun className="h-4 w-4"/>:<Moon className="h-4 w-4"/>}</button>
        <button type="button" onClick={()=>void setLanguage(language==='en'?'sw':'en')} aria-label={t('mp.drv.ui.language')} className="h-11 min-w-11 px-1 text-xs font-semibold">{language==='en'?'SW':'EN'}</button>
      </div>
    </div>
    {!online&&<p role="status" className="bg-warning/10 px-3 py-2 text-center text-sm text-warning">{t('mp.drv.ui.offlineNotice')}</p>}
  </header>;
}
