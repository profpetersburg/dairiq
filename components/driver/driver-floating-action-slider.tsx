'use client';

import { useRef, useState } from 'react';
import { Check, ChevronRight, Loader2, Truck } from 'lucide-react';

type DriverFloatingActionSliderProps = {
  label: string;
  orderNumber: string;
  disabled?: boolean;
  loading?: boolean;
  onConfirm: () => void;
};

export function DriverFloatingActionSlider({
  label,
  orderNumber,
  disabled = false,
  loading = false,
  onConfirm,
}: DriverFloatingActionSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  const updateProgress = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const bounds = track.getBoundingClientRect();
    const thumbWidth = 52;
    const usableWidth = Math.max(1, bounds.width - thumbWidth);
    const next = Math.max(0, Math.min(1, (clientX - bounds.left - thumbWidth / 2) / usableWidth));
    setProgress(next);
  };

  const finish = (clientX: number) => {
    const track = trackRef.current;
    const bounds = track?.getBoundingClientRect();
    const thumbWidth = 52;
    const usableWidth = Math.max(1, (bounds?.width ?? thumbWidth) - thumbWidth);
    const finalProgress = bounds ? Math.max(0, Math.min(1, (clientX - bounds.left - thumbWidth / 2) / usableWidth)) : progress;
    const confirmed = finalProgress >= 0.82;
    setDragging(false);
    setProgress(0);
    if (confirmed && !disabled && !loading) onConfirm();
  };

  return (
    <aside
      className="fixed inset-x-0 z-50 px-3"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      aria-label="Delivery action"
    >
      <div className="mx-auto max-w-xl rounded-2xl border border-primary/20 bg-background/95 p-3 shadow-[0_12px_40px_rgba(0,0,0,0.22)] backdrop-blur-md">
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">Next delivery event</p>
            <p className="truncate text-sm font-semibold">{label}</p>
            <p className="text-[11px] text-muted-foreground">{orderNumber}</p>
          </div>
          <Truck className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        </div>

        <div
          ref={trackRef}
          className="relative h-14 overflow-hidden rounded-xl border border-primary/20 bg-muted/80"
          aria-disabled={disabled || loading}
        >
          <div
            className="absolute inset-y-0 left-0 rounded-xl bg-primary/15 transition-[width] duration-75"
            style={{ width: `calc(${progress * 100}% + 3.25rem)` }}
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-14 text-center text-xs font-semibold text-foreground">
            {loading ? 'Updating delivery…' : disabled ? 'Reconnect to continue' : dragging ? 'Release to confirm' : 'Slide to confirm'}
          </div>
          <button
            type="button"
            aria-label={`Slide to confirm: ${label}`}
            disabled={disabled || loading}
            onPointerDown={(event) => {
              if (disabled || loading) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragging(true);
              updateProgress(event.clientX);
            }}
            onPointerMove={(event) => {
              if (dragging && event.currentTarget.hasPointerCapture(event.pointerId)) updateProgress(event.clientX);
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
              finish(event.clientX);
            }}
            onPointerCancel={() => {
              setDragging(false);
              setProgress(0);
            }}
            onLostPointerCapture={() => {
              if (dragging) {
                setDragging(false);
                setProgress(0);
              }
            }}
            className="absolute left-0 top-0 z-10 flex h-14 w-[3.25rem] touch-pan-y items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md transition-transform disabled:cursor-not-allowed disabled:opacity-60"
            style={{ left: `calc(${progress * 100}% - ${progress * 52}px)`, touchAction: 'pan-y pinch-zoom' }}
          >
            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : progress >= 0.82 ? <Check className="h-5 w-5" /> : <ChevronRight className="h-6 w-6" />}
          </button>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-3 px-1">
          <p className="text-[10px] text-muted-foreground">Swipe the control to complete this event</p>
          <button
            type="button"
            className="shrink-0 text-xs font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50"
            disabled={disabled || loading}
            onClick={onConfirm}
          >
            Tap to confirm
          </button>
        </div>
      </div>
    </aside>
  );
}
