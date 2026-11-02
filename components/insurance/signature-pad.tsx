'use client';

import { useRef, useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Eraser, Check, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type Point = { x: number; y: number };
type Stroke = Point[];

export function SignaturePad({
  onChange,
  className,
}: {
  onChange: (dataUrl: string | null) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);
  const currentStroke = useRef<Stroke>([]);
  const strokesRef = useRef<Stroke[]>([]);
  const dprRef = useRef(1);
  const cssSizeRef = useRef({ w: 0, h: 0 });

  // ---- Canvas setup: handle DPR and responsive sizing ----
  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const cssW = Math.round(rect.width);
    const cssH = 180; // fixed height for comfortable signing area

    const dpr = window.devicePixelRatio || 1;
    dprRef.current = dpr;
    cssSizeRef.current = { w: cssW, h: cssH };

    // Set the canvas internal resolution to match DPR for crisp rendering
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Scale the context so we can draw using CSS pixel coordinates
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1e3250';
    ctx.lineWidth = 2.5;

    // Redraw existing strokes after resize
    redrawAll(ctx, cssW, cssH);
  }, []);

  // Redraw all strokes — used after canvas resize to preserve the signature
  const redrawAll = (ctx: CanvasRenderingContext2D, cssW: number, cssH: number) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cssW, cssH);
    for (const stroke of strokesRef.current) {
      if (stroke.length < 2) {
        // Draw a dot for single-point strokes
        if (stroke.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke[0].x, stroke[0].y, 1.25, 0, Math.PI * 2);
          ctx.fillStyle = '#1e3250';
          ctx.fill();
        }
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        ctx.lineTo(stroke[i].x, stroke[i].y);
      }
      ctx.strokeStyle = '#1e3250';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  };

  // Convert pointer event coordinates to canvas CSS-pixel coordinates
  const getCanvasPoint = (e: React.PointerEvent): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (cssSizeRef.current.w / rect.width),
      y: (e.clientY - rect.top) * (cssSizeRef.current.h / rect.height),
    };
  };

  const startDrawing = (e: React.PointerEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Capture the pointer so we keep receiving move events even if finger leaves canvas
    canvas.setPointerCapture(e.pointerId);
    setIsDrawing(true);
    const point = getCanvasPoint(e);
    currentStroke.current = [point];
  };

  const draw = (e: React.PointerEvent) => {
    if (!isDrawing) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const point = getCanvasPoint(e);
    const stroke = currentStroke.current;
    const prev = stroke[stroke.length - 1];

    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(point.x, point.y);
    ctx.strokeStyle = '#1e3250';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    stroke.push(point);
    if (!hasSignature) setHasSignature(true);
  };

  const stopDrawing = useCallback(() => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (currentStroke.current.length > 0) {
      strokesRef.current.push([...currentStroke.current]);
      currentStroke.current = [];
    }
    // Output the signature image
    const canvas = canvasRef.current;
    if (canvas && strokesRef.current.length > 0) {
      onChange(canvas.toDataURL('image/png'));
    }
  }, [isDrawing, hasSignature, onChange]);

  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h } = cssSizeRef.current;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    strokesRef.current = [];
    currentStroke.current = [];
    setHasSignature(false);
    onChange(null);
  };

  const undo = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h } = cssSizeRef.current;
    redrawAll(ctx, w, h);
    if (strokesRef.current.length === 0) {
      setHasSignature(false);
      onChange(null);
    } else {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  // Prevent touch scrolling on the canvas via touch-action, and
  // set up initial canvas + resize observer
  useEffect(() => {
    setupCanvas();

    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver(() => {
      setupCanvas();
    });
    resizeObserver.observe(container);

    // Handle orientation changes
    const handleOrientation = () => setupCanvas();
    window.addEventListener('orientationchange', handleOrientation);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', handleOrientation);
    };
  }, [setupCanvas]);

  return (
    <div className={cn('space-y-2', className)}>
      <div ref={containerRef} className="rounded-lg border-2 border-dashed border-border bg-white p-0.5">
        <canvas
          ref={canvasRef}
          className="block w-full cursor-crosshair"
          style={{ touchAction: 'none', height: '180px' }}
          onPointerDown={startDrawing}
          onPointerMove={draw}
          onPointerUp={stopDrawing}
          onPointerCancel={stopDrawing}
        />
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {hasSignature ? 'Signature captured' : 'Sign above using your finger or stylus'}
        </p>
        <div className="flex gap-1.5">
          <Button variant="outline" size="sm" onClick={undo} disabled={strokesRef.current.length === 0}>
            <Undo2 className="h-3.5 w-3.5 mr-1" />
            Undo
          </Button>
          <Button variant="outline" size="sm" onClick={clear} disabled={!hasSignature}>
            <Eraser className="h-3.5 w-3.5 mr-1" />
            Clear
          </Button>
          {hasSignature && (
            <Button size="sm" variant="ghost" className="text-success">
              <Check className="h-3.5 w-3.5 mr-1" />
              Ready
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
