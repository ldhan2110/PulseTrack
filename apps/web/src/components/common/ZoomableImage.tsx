// apps/web/src/components/common/ZoomableImage.tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5;
const STEP = 1.25;

function clamp(v: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v));
}

interface ZoomableImageProps {
  src: string;
  alt: string;
  className?: string;
  onError?: React.ReactEventHandler<HTMLImageElement>;
}

/**
 * Image viewer with zoom in/out (buttons, mouse wheel, +/-/0 keys, double-click)
 * and drag-to-pan while zoomed. Remount (via `key`) to reset when the image changes.
 */
export function ZoomableImage({ src, alt, className, onError }: ZoomableImageProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const applyScale = useCallback((next: number) => {
    const s = clamp(next);
    setScale(s);
    if (s <= 1) setOffset({ x: 0, y: 0 });
  }, []);

  const zoomIn = useCallback(() => setScale((s) => clamp(s * STEP)), []);
  const zoomOut = useCallback(() => {
    setScale((s) => {
      const n = clamp(s / STEP);
      if (n <= 1) setOffset({ x: 0, y: 0 });
      return n;
    });
  }, []);
  const reset = useCallback(() => applyScale(1), [applyScale]);

  // Wheel zoom — native listener so preventDefault works (React wheel is passive).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY < 0) zoomIn();
      else if (e.deltaY > 0) zoomOut();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomIn, zoomOut]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomIn(); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomOut(); }
      else if (e.key === '0') { e.preventDefault(); reset(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomIn, zoomOut, reset]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scale <= 1 || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setOffset({
      x: d.ox + (e.clientX - d.x) / scale,
      y: d.oy + (e.clientY - d.y) / scale,
    });
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return (
    <div className="flex flex-col items-center gap-2 w-full">
      <div
        ref={viewportRef}
        data-testid="zoom-viewport"
        className={cn(
          'relative overflow-hidden flex items-center justify-center rounded-md select-none touch-none',
          scale > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in',
          className,
        )}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => applyScale(scale === 1 ? 2 : 1)}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          onError={onError}
          className={cn(
            'max-w-full max-h-full object-contain rounded-md',
            !dragging && 'transition-transform duration-150',
          )}
          style={{ transform: `scale(${scale}) translate(${offset.x}px, ${offset.y}px)` }}
        />
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          className="size-7"
          onClick={zoomOut}
          disabled={scale <= MIN_ZOOM}
          aria-label="Zoom out"
        >
          <ZoomOut className="size-3.5" />
        </Button>
        <span className="text-xs tabular-nums w-12 text-center text-muted-foreground" aria-live="polite">
          {Math.round(scale * 100)}%
        </span>
        <Button
          variant="outline"
          size="icon"
          className="size-7"
          onClick={zoomIn}
          disabled={scale >= MAX_ZOOM}
          aria-label="Zoom in"
        >
          <ZoomIn className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={reset}
          disabled={scale === 1}
          aria-label="Reset zoom"
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
