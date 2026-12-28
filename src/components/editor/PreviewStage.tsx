'use client';

import { LoaderCircle, Maximize2, Minimize2, Pause, Play, Repeat, SkipBack } from 'lucide-react';
import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { layerNumberAt } from '@/engine/keyframes';
import { clamp } from '@/engine/utils';
import { previewDimensions } from '@/engine/registry';
import { formatNumber } from './Fields';
import { useEditor } from './EditorContext';

export const PREVIEW_WIDTH = 540;
export const PREVIEW_HEIGHT = 960;

interface Point {
  x: number;
  y: number;
}

interface GestureBase {
  x0: number;
  y0: number;
  scale0: number;
  rotation0: number;
}

interface PinchBase extends GestureBase {
  d0: number;
  a0: number;
  mx0: number;
  my0: number;
}

interface GestureState {
  pointers: Map<number, Point>;
  mode: 'drag' | 'pinch';
  origin: Point;
  moved: boolean;
  base: GestureBase | null;
  pinch: PinchBase | null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function PreviewStage() {
  const ed = useEditor();
  const { project, selectedLayer, currentTime, playing, loop, fullscreen, exporting } = ed;
  const gestureRef = useRef<GestureState | null>(null);
  const edRef = useRef(ed);
  edRef.current = ed;

  const duration = project.canvas.duration;
  const pct = duration > 0 ? clamp((currentTime / duration) * 100, 0, 100) : 0;
  const rangeStyle = {
    background: `linear-gradient(90deg, var(--lime) 0%, var(--lime) ${pct}%, rgba(255,255,255,0.15) ${pct}%, rgba(255,255,255,0.15) 100%)`,
  } as CSSProperties;

  const readBase = (): GestureBase | null => {
    const now = edRef.current;
    const layer = now.selectedLayer;
    if (!layer || layer.locked || !layer.visible) return null;
    const time = now.currentTime;
    return {
      x0: layerNumberAt(layer, 'x', time, 0),
      y0: layerNumberAt(layer, 'y', time, 0),
      scale0: layerNumberAt(layer, 'scale', time, 1),
      rotation0: layerNumberAt(layer, 'rotation', time, 0),
    };
  };

  const beginPinch = (gesture: GestureState): void => {
    const base = readBase();
    if (!base) return;
    const points = [...gesture.pointers.values()];
    const a = points[0];
    const b = points[1];
    gesture.mode = 'pinch';
    gesture.moved = true;
    gesture.base = base;
    gesture.pinch = {
      ...base,
      d0: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      a0: Math.atan2(b.y - a.y, b.x - a.x),
      mx0: (a.x + b.x) / 2,
      my0: (a.y + b.y) / 2,
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const now = edRef.current;
    const layer = now.selectedLayer;
    if (!layer) {
      now.showToast('Pick a layer in the timeline first, then drag it here.');
      return;
    }
    if (layer.locked) {
      now.showToast('Layer is locked. Open Edit to unlock.');
      return;
    }
    if (!layer.visible) {
      now.showToast('Layer is hidden. Show it in Edit to drag it.');
      return;
    }
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors.
    }
    const existing = gestureRef.current;
    if (!existing) {
      const base = readBase();
      if (!base) return;
      gestureRef.current = {
        pointers: new Map([[event.pointerId, { x: event.clientX, y: event.clientY }]]),
        mode: 'drag',
        origin: { x: event.clientX, y: event.clientY },
        moved: false,
        base,
        pinch: null,
      };
      return;
    }
    if (!existing.pointers.has(event.pointerId) && existing.pointers.size < 2) {
      existing.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (existing.pointers.size >= 2) beginPinch(existing);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || !gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = edRef.current;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pxPerCss = now.project.canvas.width / rect.width;

    if (gesture.mode === 'pinch' && gesture.pinch && gesture.pointers.size >= 2) {
      const pinch = gesture.pinch;
      const points = [...gesture.pointers.values()];
      const a = points[0];
      const b = points[1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const scale = clamp(pinch.scale0 * (dist / pinch.d0), 0.01, 20);
      const rotation = clamp(pinch.rotation0 + ((angle - pinch.a0) * 180) / Math.PI, -3600, 3600);
      const x = pinch.x0 + (mx - pinch.mx0) * pxPerCss;
      const y = pinch.y0 + (my - pinch.my0) * pxPerCss;
      now.onGestureTransform({ x: round2(x), y: round2(y), scale: round4(scale), rotation: round2(rotation) });
      return;
    }

    if (gesture.mode === 'drag' && gesture.base) {
      const dx = event.clientX - gesture.origin.x;
      const dy = event.clientY - gesture.origin.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      gesture.moved = true;
      now.onGestureTransform({
        x: round2(gesture.base.x0 + dx * pxPerCss),
        y: round2(gesture.base.y0 + dy * pxPerCss),
      });
    }
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (!gesture.pointers.delete(event.pointerId)) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
    if (gesture.pointers.size === 0) {
      gestureRef.current = null;
      return;
    }
    if (gesture.pointers.size >= 2) {
      beginPinch(gesture);
      return;
    }
    // One finger remains: continue as a drag with no jump.
    const base = readBase();
    if (!base) {
      gestureRef.current = null;
      return;
    }
    const point = [...gesture.pointers.values()][0];
    gesture.mode = 'drag';
    gesture.origin = { x: point.x, y: point.y };
    gesture.base = base;
    gesture.pinch = null;
    gesture.moved = true;
  };

  let hint: string;
  if (exporting) hint = 'Preview paused while the video renders.';
  else if (!selectedLayer) hint = 'Pick a layer, then drag it here.';
  else if (selectedLayer.locked) hint = `${selectedLayer.name} is locked. Unlock it in Edit to drag.`;
  else if (!selectedLayer.visible) hint = `${selectedLayer.name} is hidden. Show it in Edit to drag.`;
  else hint = `Drag to move ${selectedLayer.name} · pinch to scale and turn`;

  const interactive = Boolean(selectedLayer && !selectedLayer.locked && selectedLayer.visible);

  const aspectStyle = { aspectRatio: `${project.canvas.width} / ${project.canvas.height}` } as CSSProperties;

  return (
    <div ref={ed.previewShellRef} className={`preview-shell ${fullscreen ? 'is-fullscreen' : ''}`}>
      <div className="preview-stage">
        <div className="preview-canvas-wrap" style={aspectStyle}>
          <canvas
            ref={ed.previewCanvasRef}
            className={`preview-canvas ${interactive ? 'is-interactive' : ''}`}
            width={PREVIEW_WIDTH}
            height={PREVIEW_HEIGHT}
            aria-label="Project preview. Drag the selected layer to move it."
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
            onContextMenu={(event) => event.preventDefault()}
          />
          {exporting ? (
            <div className="preview-exporting" role="status">
              <LoaderCircle size={16} className="spin" />
              Exporting video
            </div>
          ) : null}
          {fullscreen ? (
            <button type="button" className="preview-close" onClick={ed.onToggleFullscreen} aria-label="Exit full screen">
              <Minimize2 size={18} />
            </button>
          ) : null}
        </div>
        <p className="preview-hint">{hint}</p>
      </div>

      <div className="transport">
        <div className="transport-scrub">
          <span className="transport-time">{formatNumber(currentTime, 2)}s</span>
          <input
            className="range transport-range"
            type="range"
            min={0}
            max={duration}
            step={0.01}
            value={clamp(currentTime, 0, duration)}
            style={rangeStyle}
            onChange={(event) => ed.onSeek(Number(event.target.value))}
            aria-label="Scrub preview time"
          />
          <span className="transport-time right">{formatNumber(duration, 2)}s</span>
        </div>
        <div className="transport-buttons">
          <button type="button" className="icon-btn transport-small" onClick={() => ed.onSeek(0)} aria-label="Back to start" title="Back to start">
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={ed.onTogglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <button
            type="button"
            className={`icon-btn transport-small ${loop ? 'is-on' : ''}`}
            onClick={ed.onToggleLoop}
            aria-label={loop ? 'Loop is on' : 'Loop is off'}
            aria-pressed={loop}
            title={loop ? 'Loop is on' : 'Loop is off'}
          >
            <Repeat size={18} />
          </button>
          <button
            type="button"
            className="icon-btn transport-small"
            onClick={ed.onToggleFullscreen}
            aria-label="Full screen preview"
            title="Full screen preview"
          >
            <Maximize2 size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
