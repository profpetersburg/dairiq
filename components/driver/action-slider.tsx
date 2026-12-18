'use client';
import { useRef, useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { slideConfirmed } from './journey';

export function ActionSlider({label, busy, disabled, onConfirm}:{label:string;busy:boolean;disabled:boolean;onConfirm:()=>Promise<void>|void}) {
 const {t}=usePreferences();const track=useRef<HTMLDivElement>(null);const drag=useRef<{x:number;id:number}|null>(null);const locked=useRef(false);const [progress,setProgress]=useState(0);const [hint,setHint]=useState(false);
 async function confirm(){if(locked.current||busy||disabled)return;locked.current=true;try{await onConfirm()}finally{locked.current=false;setProgress(0)}}
 const usable=()=>Math.max(1,(track.current?.clientWidth??56)-56);
 return <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 px-3 pb-2 min-[960px]:bottom-0">
  <div className="mx-auto max-w-lg rounded-2xl border bg-card/95 p-2 shadow-lg">
   <div ref={track} className="relative h-14 overflow-hidden rounded-full border bg-muted" aria-disabled={disabled||busy}>
    <div className="absolute inset-y-0 left-0 rounded-full bg-primary/15" style={{width:`calc(${progress*100}% + ${56*(1-progress)}px)`}}/>
    <span className="absolute inset-0 flex items-center justify-center pl-16 pr-3 text-center text-sm font-semibold">{busy?t('mp.drv.ui.updating'):label}</span>
    <button type="button" disabled={busy||disabled} aria-label={t('mp.drv.ui.slideLabel',{label})} className="absolute top-0 z-10 grid h-14 w-14 touch-none place-items-center rounded-full bg-accent text-accent-foreground shadow motion-safe:transition-[left] disabled:opacity-60" style={{left:`calc(${progress*100}% - ${progress*56}px)`}}
      onPointerDown={e=>{if(locked.current)return;drag.current={x:e.clientX,id:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId);setHint(false)}}
      onPointerMove={e=>{if(drag.current?.id===e.pointerId)setProgress(Math.max(0,Math.min(1,(e.clientX-drag.current.x)/usable())))}}
      onPointerUp={e=>{const d=drag.current;drag.current=null;setProgress(0);if(d?.id===e.pointerId&&slideConfirmed(e.clientX-d.x,usable()))void confirm();else setHint(true)}}
      onPointerCancel={()=>{drag.current=null;setProgress(0)}} onLostPointerCapture={()=>{drag.current=null;setProgress(0)}}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)void confirm()}}}>
      {busy?<Loader2 className="h-5 w-5 motion-safe:animate-spin"/>:<ChevronRight className="h-6 w-6"/>}
    </button>
   </div>{hint&&!disabled&&!busy&&<p role="status" className="p-1 text-center text-xs text-muted-foreground">{t('mp.drv.ui.slideHint')}</p>}
  </div>
 </div>
}
