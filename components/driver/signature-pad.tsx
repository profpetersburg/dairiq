'use client';

import { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';

type SignaturePadProps = {
  /** Called after every finished stroke with a PNG, or with null once cleared. */
  onChange: (file: File | null) => void;
  initialFile?: File | null;
  hint: string;
  clearLabel: string;
  ariaLabel: string;
};

const HEIGHT = 160;

/** A finger-drawn signature on a white canvas, exported as a PNG the proof bucket accepts. */
export function SignaturePad({ onChange, hint, clearLabel, ariaLabel, initialFile }: SignaturePadProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const inked = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const paintBackground = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const width = wrapRef.current?.clientWidth || 320;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, HEIGHT);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = wrapRef.current?.clientWidth || 320;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(HEIGHT * ratio);
    canvas.style.height = `${HEIGHT}px`;
    ctx.scale(ratio, ratio);
    paintBackground();
    if (initialFile) {
      const url = URL.createObjectURL(initialFile);
      const img = new Image();
      img.onload = () => {ctx.drawImage(img, 0, 0, width, HEIGHT);inked.current=true;setHasInk(true);URL.revokeObjectURL(url)};
      img.onerror = () => URL.revokeObjectURL(url);
      img.src=url;
      return () => { img.onload=null; URL.revokeObjectURL(url); };
    }
    // Only restore the saved signature on mounting; subsequent strokes retain the canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = event.currentTarget.getContext('2d');
    if (!ctx) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const { x, y } = point(event);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const onMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = event.currentTarget.getContext('2d');
    if (!ctx) return;
    const { x, y } = point(event);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!inked.current) {
      inked.current = true;
      setHasInk(true);
    }
  };

  const onUp = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (!inked.current) return;
    canvasRef.current?.toBlob((blob) => {
      if (blob) onChange(new File([blob], 'signature.png', { type: 'image/png', lastModified: Date.now() }));
    }, 'image/png');
  };

  const clear = () => {
    paintBackground();
    inked.current = false;
    setHasInk(false);
    onChange(null);
  };

  return (
    <div className="space-y-2">
      <div ref={wrapRef} className="relative overflow-hidden rounded-xl border border-dashed border-border bg-white">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={ariaLabel}
          className="block w-full touch-none"
          style={{ height: HEIGHT }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        {!hasInk && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
            {hint}
          </p>
        )}
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 bottom-9 border-b border-slate-300" />
      </div>
      <Button type="button" variant="outline" className="min-h-touch" onClick={clear} disabled={!hasInk}>
        <Eraser className="mr-2 h-4 w-4" aria-hidden="true" />
        {clearLabel}
      </Button>
    </div>
  );
}
