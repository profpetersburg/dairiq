'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { slideConfirmed } from './journey';
import { sliderFill, sliderGeometry, sliderPosition, type SliderGeometry } from './slider-gesture';

type Props = { label: string; busy: boolean; disabled: boolean; onConfirm: () => Promise<void> | void };
type Drag = { pointerId: number; startX: number; geometry: SliderGeometry };

export function ActionSlider({ label, busy, disabled, onConfirm }: Props) {
  const { t } = usePreferences();
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLButtonElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const locked = useRef(false);
  const latest = useRef({ busy, disabled, onConfirm });
  const [hint, setHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Transform only: no React re-render, layout calculation, or easing on pointer moves.
  const paint = useCallback((distance: number, geometry: SliderGeometry, instant: boolean) => {
    if (thumb.current) {
      thumb.current.style.transition = instant ? 'none' : '';
      thumb.current.style.transform = `translate3d(${distance}px, 0, 0)`;
    }
    if (fill.current) {
      fill.current.style.transition = instant ? 'none' : '';
      fill.current.style.transform = `scaleX(${sliderFill(distance, geometry)})`;
    }
  }, []);

  const measure = useCallback(() => sliderGeometry(track.current?.clientWidth ?? 0, thumb.current?.offsetWidth ?? 0), []);
  const detach = useCallback(() => {
    const current = drag.current;
    drag.current = null;
    if (current && track.current?.hasPointerCapture(current.pointerId)) {
      try { track.current.releasePointerCapture(current.pointerId); } catch { /* already released */ }
    }
  }, []);

  const cancel = useCallback((showHint = false) => {
    detach();
    if (!locked.current) {
      paint(0, measure(), false);
      if (showHint) setHint(true);
    }
  }, [detach, measure, paint]);

  const confirm = useCallback(async (geometry: SliderGeometry) => {
    if (locked.current || latest.current.busy || latest.current.disabled || geometry.travel <= 0) {
      cancel();
      return;
    }
    locked.current = true;
    setHint(false);
    setSubmitting(true);
    // Snap to the end on a valid release and stay there until the server action settles.
    paint(geometry.travel, geometry, false);
    try {
      await latest.current.onConfirm();
    } finally {
      locked.current = false;
      setSubmitting(false);
      paint(0, measure(), false);
    }
  }, [cancel, measure, paint]);

  useEffect(() => {
    latest.current = { busy, disabled, onConfirm };
    if ((busy || disabled) && drag.current) cancel();
  }, [busy, disabled, onConfirm, cancel]);

  // Native window listeners are a fallback if a mobile WebView cannot capture a pointer.
  // Only the stable track captures the gesture; the moving thumb never owns it.
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.pointerId) return;
      if (latest.current.busy || latest.current.disabled) { cancel(); return; }
      if (event.cancelable) event.preventDefault();
      paint(sliderPosition(current.startX, event.clientX, current.geometry.travel), current.geometry, true);
    };
    const up = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const distance = sliderPosition(current.startX, event.clientX, current.geometry.travel);
      detach(); // release before confirmation; pointer-capture loss must not reset a submitted gesture
      if (slideConfirmed(distance, current.geometry.travel)) void confirm(current.geometry).catch(() => {});
      else {
        paint(0, current.geometry, false);
        setHint(true);
      }
    };
    const lost = (event: PointerEvent) => {
      if (drag.current?.pointerId === event.pointerId) cancel();
    };
    const blur = () => { if (drag.current) cancel(); };
    const resize = () => {
      if (drag.current) cancel();
      else { const geometry = measure(); paint(locked.current ? geometry.travel : 0, geometry, true); }
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', lost);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', resize);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (track.current) observer?.observe(track.current);
    paint(0, measure(), true);
    return () => {
      detach();
      observer?.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', lost);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', resize);
    };
  }, [cancel, confirm, detach, measure, paint]);

  const start = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (locked.current || busy || disabled || drag.current || !event.isPrimary || event.button !== 0) return;
    const geometry = measure();
    if (geometry.travel <= 0) return;
    event.preventDefault();
    if (event.pointerType === 'mouse') event.currentTarget.focus({ preventScroll: true });
    setHint(false);
    paint(0, geometry, true);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, geometry };
    try { track.current?.setPointerCapture(event.pointerId); } catch { /* window listeners retain the drag */ }
  };

  const waiting = busy || submitting;

  return <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 select-none px-3 pb-2 min-[960px]:bottom-0">
    <div className="relative mx-auto max-w-lg rounded-2xl border bg-card/95 p-2 shadow-lg">
      {hint && !waiting && !disabled && <p role="status" className="pointer-events-none absolute inset-x-2 bottom-full mb-1 rounded-lg border bg-card px-2 py-1 text-center text-xs text-muted-foreground shadow-sm">{t('mp.drv.ui.slideHint')}</p>}
      <div ref={track} data-driver-slider-track className="relative h-14 touch-none overflow-hidden rounded-full border bg-muted" style={{touchAction:'none'}} aria-disabled={disabled || waiting}
        onLostPointerCapture={event => { if (event.target === event.currentTarget && drag.current?.pointerId === event.pointerId) cancel(); }}>
        <div ref={fill} aria-hidden="true" className="pointer-events-none absolute inset-0 origin-left rounded-full bg-primary/15 motion-safe:transition-transform motion-safe:duration-150 motion-reduce:transition-none" style={{transform:'scaleX(0)'}}/>
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-16 text-center text-sm font-semibold">{waiting ? t('mp.drv.ui.updating') : label}</span>
        <button ref={thumb} data-driver-slider-thumb type="button" disabled={waiting || disabled}
          aria-label={t('mp.drv.ui.slideLabel', { label })}
          className="absolute left-0 top-0 z-10 grid h-14 w-14 cursor-grab touch-none place-items-center rounded-full bg-accent text-accent-foreground shadow active:cursor-grabbing disabled:cursor-default disabled:opacity-60 motion-safe:transition-transform motion-safe:duration-150 motion-reduce:transition-none"
          style={{touchAction:'none', transform:'translate3d(0, 0, 0)'}}
          onPointerDown={start}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              if (!event.repeat) void confirm(measure()).catch(() => {});
            }
          }}>
          {waiting ? <Loader2 className="h-5 w-5 motion-safe:animate-spin"/> : <ChevronRight className="h-6 w-6"/>}
        </button>
      </div>
    </div>
  </div>;
}
