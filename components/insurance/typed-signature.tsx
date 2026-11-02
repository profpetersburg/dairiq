'use client';

import { useRef, useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Check, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

type FontStyle = {
  id: string;
  label: string;
  cssFamily: string;
  canvasFont: string;
};

const SIGNATURE_FONTS: FontStyle[] = [
  {
    id: 'cursive',
    label: 'Cursive',
    cssFamily: "'Brush Script MT', 'Segoe Script', cursive",
    canvasFont: '42px "Brush Script MT", "Segoe Script", cursive',
  },
  {
    id: 'italic',
    label: 'Italic',
    cssFamily: "'Georgia', 'Times New Roman', serif",
    canvasFont: 'italic 38px Georgia, "Times New Roman", serif',
  },
  {
    id: 'bold',
    label: 'Bold',
    cssFamily: "'Georgia', 'Times New Roman', serif",
    canvasFont: 'bold 36px Georgia, "Times New Roman", serif',
  },
];

export type TypedSignatureData = {
  dataUrl: string;
  fontId: string;
};

export function TypedSignature({
  name,
  onChange,
  className,
}: {
  name: string;
  onChange: (data: TypedSignatureData | null) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedFont, setSelectedFont] = useState<FontStyle>(SIGNATURE_FONTS[0]);
  const [hasPreview, setHasPreview] = useState(false);

  const renderSignature = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const cssW = Math.round(rect.width);
    const cssH = 120;
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cssW, cssH);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setHasPreview(false);
      onChange(null);
      return;
    }

    // Render the name in the selected signature font
    ctx.fillStyle = '#1e3250';
    ctx.font = selectedFont.canvasFont;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // Center vertically, left-align with some padding
    const x = 20;
    const y = cssH / 2;

    // Measure and scale down if text is too wide
    let metrics = ctx.measureText(trimmedName);
    const maxWidth = cssW - 40;
    if (metrics.width > maxWidth) {
      // Scale the font size down to fit
      const scale = maxWidth / metrics.width;
      const baseSize = selectedFont.id === 'cursive' ? 42 : selectedFont.id === 'italic' ? 38 : 36;
      const newSize = Math.max(16, Math.round(baseSize * scale));
      const weightPrefix = selectedFont.id === 'bold' ? 'bold ' : '';
      const stylePrefix = selectedFont.id === 'italic' ? 'italic ' : '';
      ctx.font = `${stylePrefix}${weightPrefix}${newSize}px Georgia, "Times New Roman", serif`;
      if (selectedFont.id === 'cursive') {
        ctx.font = `${newSize}px "Brush Script MT", "Segoe Script", cursive`;
      }
    }

    ctx.fillText(trimmedName, x, y);
    setHasPreview(true);
    onChange({ dataUrl: canvas.toDataURL('image/png'), fontId: selectedFont.id });
  }, [name, selectedFont, onChange]);

  // Re-render whenever name or font changes
  useEffect(() => {
    renderSignature();
  }, [renderSignature]);

  // Re-render on resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const resizeObserver = new ResizeObserver(() => renderSignature());
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [renderSignature]);

  return (
    <div className={cn('space-y-2', className)}>
      <div ref={containerRef} className="rounded-lg border border-border bg-white p-1">
        <canvas
          ref={canvasRef}
          className="block w-full"
          style={{ height: '120px' }}
        />
      </div>

      {/* Font style selector */}
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-muted-foreground mr-1">Style:</span>
        {SIGNATURE_FONTS.map((font) => (
          <button
            key={font.id}
            type="button"
            onClick={() => setSelectedFont(font)}
            className={cn(
              'px-3 py-1.5 rounded-md text-xs border transition-colors',
              selectedFont.id === font.id
                ? 'border-primary bg-primary/10 text-primary font-medium'
                : 'border-border text-muted-foreground hover:bg-muted/50',
            )}
            style={{ fontFamily: font.cssFamily, fontSize: '14px' }}
          >
            {font.label}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {hasPreview && name.trim() ? 'Signature preview ready' : 'Enter your name above to preview'}
        </p>
        <div className="flex gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const idx = SIGNATURE_FONTS.findIndex((f) => f.id === selectedFont.id);
              setSelectedFont(SIGNATURE_FONTS[(idx + 1) % SIGNATURE_FONTS.length]);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Change style
          </Button>
          {hasPreview && name.trim() && (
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
