'use client';

import {
  ArrowDown,
  ArrowUp,
  CopyPlus,
  Diamond,
  EyeOff,
  Lock,
  Magnet,
  Scissors,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { EFFECT_MAP, LAYER_PROP_MAP } from '@/engine/registry';
import { MIN_LAYER_DURATION, type Layer } from '@/engine/schema';
import { clamp } from '@/engine/utils';
import { parseEffectKey } from '@/engine/keyframes';
import { formatNumber } from './Fields';
import { useEditor } from './EditorContext';
import { LayerTypeIcon, LAYER_TYPE_COLOR } from './layerMeta';

const ROW_H = 44;
const RULER_H = 28;
const LABEL_W = 108;
const MIN_PPS = 22;
const MAX_PPS = 130;
const DEFAULT_PPS = 58;

interface BarDrag {
  kind: 'move' | 'trimL' | 'trimR';
  layerId: string;
  pointerId: number;
  originX: number;
  originStart: number;
  originEnd: number;
  originTrim: number;
  pps: number;
  media: boolean;
  moved: boolean;
}

interface ScrubRef {
  pointerId: number;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function targetLabel(property: string): string {
  const parsed = parseEffectKey(property);
  if (parsed) {
    const fx = EFFECT_MAP[parsed.effectId];
    const def = fx ? EFFECT_MAP[fx.name] : undefined;
    const param = def?.params.find((p) => p.key === parsed.param);
    if (def) return `${def.label} · ${param?.label ?? parsed.param}`;
    return `${parsed.effectId} · ${parsed.param}`;
  }
  return LAYER_PROP_MAP[property]?.label ?? property;
}

export function Timeline() {
  const ed = useEditor();
  const { project, selectedLayer, selectedLayerId, activeKeyProperty, snapBeats, currentTime, playing } = ed;
  const [pps, setPps] = useState(DEFAULT_PPS);
  const [waveforms, setWaveforms] = useState<Record<string, { src: string; peaks: number[] }>>({});
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<BarDrag | null>(null);
  const scrubRef = useRef<ScrubRef | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const duration = project.canvas.duration;
  const displayLayers = useMemo(() => [...project.timeline].reverse(), [project.timeline]);
  const pxWidth = Math.max(duration * pps, 260);
  const totalHeight = RULER_H + Math.max(displayLayers.length, 1) * ROW_H + 10;
  const layerIndexById = useMemo(() => new Map(project.timeline.map((l, i) => [l.id, i])), [project.timeline]);
  const selectedIndex = selectedLayerId ? layerIndexById.get(selectedLayerId) ?? -1 : -1;
  const selectedTop = selectedIndex === project.timeline.length - 1;
  const selectedBottom = selectedIndex === 0;
  const canSplit = Boolean(
    selectedLayer && currentTime > selectedLayer.start + MIN_LAYER_DURATION && currentTime < selectedLayer.end - MIN_LAYER_DURATION,
  );

  // Load waveform peaks for each audio layer. AssetManager caches by source.
  const audioSig = project.timeline
    .filter((l) => l.type === 'audio' && l.src)
    .map((l) => `${l.id}|${l.src}`)
    .join(',');
  const media = ed.media;
  useEffect(() => {
    let cancelled = false;
    const audioLayers = project.timeline.filter((l) => l.type === 'audio' && l.src);
    for (const layer of audioLayers) {
      const src = layer.src ?? '';
      media
        .getWaveform(layer, 480)
        .then((peaks) => {
          if (cancelled || !peaks) return;
          setWaveforms((prev) => {
            if (prev[layer.id]?.src === src) return prev;
            return { ...prev, [layer.id]: { src, peaks } };
          });
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioSig, media]);

  // Keep the playhead in view while it moves (playback, seek buttons).
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const x = clamp(currentTime, 0, duration) * pps;
    const pad = 16;
    const left = scroller.scrollLeft;
    const right = left + scroller.clientWidth;
    if (x < left + pad || x > right - pad) {
      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      scroller.scrollLeft = clamp(x - scroller.clientWidth * 0.28, 0, maxScroll);
    }
  }, [currentTime, duration, pps]);

  // After zoom changes, center the playhead again.
  const changePps = (next: number) => {
    const value = clamp(next, MIN_PPS, MAX_PPS);
    setPps(value);
    const scroller = scrollRef.current;
    if (scroller) {
      const maxScroll = Math.max(0, value * duration - scroller.clientWidth);
      scroller.scrollLeft = clamp(currentTime * value - scroller.clientWidth * 0.3, 0, maxScroll);
    }
  };

  const timeFromEvent = (event: ReactPointerEvent): number => {
    const rect = contentRef.current?.getBoundingClientRect();
    if (!rect) return currentTime;
    const raw = (event.clientX - rect.left) / pps;
    return clamp(raw, 0, duration);
  };

  // Scrub on the ruler and empty track space.
  const handleScrubDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-bar]') || target.closest('[data-no-scrub]')) return;
    scrubRef.current = { pointerId: event.pointerId };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors.
    }
    ed.onSeek(timeFromEvent(event));
  };
  const handleScrubMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scrubRef.current?.pointerId !== event.pointerId) return;
    ed.onSeek(timeFromEvent(event));
  };
  const endScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scrubRef.current?.pointerId !== event.pointerId) return;
    scrubRef.current = null;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
  };

  // Drag bars to move, drag edges to trim.
  const handleBarDown = (event: ReactPointerEvent<HTMLDivElement>, layer: Layer, kind: BarDrag['kind']) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.stopPropagation();
    ed.onSelectLayer(layer.id);
    if (layer.locked) {
      ed.showToast('Layer is locked. Open Edit to unlock.');
      return;
    }
    event.preventDefault();
    dragRef.current = {
      kind,
      layerId: layer.id,
      pointerId: event.pointerId,
      originX: event.clientX,
      originStart: layer.start,
      originEnd: layer.end,
      originTrim: layer.trimStart ?? 0,
      pps,
      media: layer.type === 'video' || layer.type === 'audio',
      moved: false,
    };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors.
    }
  };

  const handleBarMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.originX;
    if (!drag.moved && Math.abs(dx) < 3) return;
    drag.moved = true;
    const dt = dx / drag.pps;
    const layerLen = drag.originEnd - drag.originStart;

    if (drag.kind === 'move') {
      const maxStart = Math.max(0, duration - layerLen);
      const newStart = clamp(drag.originStart + dt, 0, maxStart);
      ed.onTimingChange(drag.layerId, round3(newStart), round3(newStart + layerLen));
      return;
    }

    if (drag.kind === 'trimR') {
      const minEnd = drag.originStart + MIN_LAYER_DURATION;
      const newEnd = clamp(drag.originEnd + dt, Math.min(duration, minEnd), duration);
      ed.onTrimLayer(drag.layerId, { end: round3(newEnd) });
      return;
    }

    // Left trim: move start, and shift into the source file for video and audio.
    const maxStart = drag.originEnd - MIN_LAYER_DURATION;
    let newStart = clamp(drag.originStart + dt, 0, Math.max(0, maxStart));
    if (drag.media) {
      const minStart = Math.max(0, drag.originStart - drag.originTrim);
      newStart = clamp(newStart, minStart, Math.max(minStart, maxStart));
      const delta = newStart - drag.originStart;
      const newTrim = clamp(drag.originTrim + delta, 0, 7200);
      ed.onTrimLayer(drag.layerId, { start: round3(newStart), trimStart: round3(newTrim) });
    } else {
      ed.onTrimLayer(drag.layerId, { start: round3(newStart) });
    }
  };

  const endBarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore.
    }
  };

  const ticks: number[] = [];
  const tickStep = pps < 34 ? 2 : pps < 66 ? 1 : 0.5;
  for (let t = 0; t <= duration + 1e-6; t += tickStep) ticks.push(Number(t.toFixed(3)));
  const beatStep = project.beats.length > 180 ? Math.ceil(project.beats.length / 180) : 1;
  const visibleBeats = project.beats.filter((_, i) => i % beatStep === 0);

  const selectedKeys = selectedLayer && activeKeyProperty ? selectedLayer.keyframes[activeKeyProperty] ?? [] : [];
  const selectedRow = displayLayers.findIndex((l) => l.id === selectedLayerId);

  return (
    <section className="timeline-card" aria-label="Timeline">
      <div className="tl-toolbar">
        <button
          type="button"
          className={`tl-toggle ${snapBeats ? 'is-active' : ''}`}
          aria-pressed={snapBeats}
          onClick={ed.onToggleSnap}
          title="Snap new keyframes to the nearest beat"
        >
          <Magnet size={14} />
          Snap keys
        </button>
        <span className="tl-beats">
          {project.beats.length} beat{project.beats.length === 1 ? '' : 's'}
        </span>
        <div className="tl-toolbar-fill" />
        <div className="tl-zoom">
          <button type="button" className="icon-btn" onClick={() => changePps(pps - 14)} disabled={pps <= MIN_PPS} aria-label="Zoom out timeline">
            <ZoomOut size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={() => changePps(pps + 14)} disabled={pps >= MAX_PPS} aria-label="Zoom in timeline">
            <ZoomIn size={15} />
          </button>
        </div>
      </div>

      {selectedLayer && activeKeyProperty ? (
        <div className="tl-key-row">
          <span className="tl-key-chip">
            <Diamond size={11} fill="currentColor" />
            {targetLabel(activeKeyProperty)} · {selectedKeys.length} key{selectedKeys.length === 1 ? '' : 's'}
          </span>
          <button type="button" className="icon-btn" onClick={() => ed.onSetActiveKeyProperty(null)} aria-label="Hide keyframes on timeline">
            <X size={13} />
          </button>
        </div>
      ) : null}

      <div className="tl-body">
        <div className="tl-labels" style={{ width: LABEL_W }}>
          <div className="tl-label-spacer" style={{ height: RULER_H }} />
          {displayLayers.map((layer) => {
            const selected = layer.id === selectedLayerId;
            return (
              <button
                key={layer.id}
                type="button"
                className={`tl-label ${selected ? 'is-selected' : ''} ${layer.visible ? '' : 'is-hidden'}`}
                style={{ height: ROW_H }}
                aria-pressed={selected}
                onClick={() => ed.onSelectLayer(layer.id)}
              >
                <span className="tl-label-icon" style={{ color: LAYER_TYPE_COLOR[layer.type] }}>
                  <LayerTypeIcon type={layer.type} size={14} />
                </span>
                <span className="tl-label-name">{layer.name}</span>
                {layer.locked ? <Lock size={10} className="tl-label-flag" aria-label="Locked" /> : null}
                {!layer.visible ? <EyeOff size={10} className="tl-label-flag" aria-label="Hidden" /> : null}
              </button>
            );
          })}
        </div>

        <div className="tl-scroll" ref={scrollRef}>
          <div
            ref={contentRef}
            className={`tl-content ${dragging ? 'is-dragging' : ''}`}
            style={{ width: pxWidth, height: totalHeight }}
            onPointerDown={handleScrubDown}
            onPointerMove={handleScrubMove}
            onPointerUp={endScrub}
            onPointerCancel={endScrub}
            onLostPointerCapture={endScrub}
          >
            <div className="tl-ruler" style={{ height: RULER_H }}>
              {ticks.map((t) => {
                const major = Math.abs(t - Math.round(t)) < 1e-6;
                return (
                  <div key={t} className={`tl-tick ${major ? 'is-major' : ''}`} style={{ left: t * pps }}>
                    {major ? <span>{Math.round(t)}s</span> : null}
                  </div>
                );
              })}
            </div>

            {visibleBeats.length > 0 ? (
              <div className="tl-beats-layer" aria-hidden>
                {visibleBeats.map((t, i) => {
                  const originalIndex = project.beats.indexOf(t);
                  return (
                    <span
                      key={`${t}-${i}`}
                      className={`tl-beat-line ${originalIndex >= 0 && originalIndex % 4 === 0 ? 'is-strong' : ''}`}
                      style={{ left: t * pps, top: RULER_H - 1, height: totalHeight - RULER_H + 1 }}
                    />
                  );
                })}
              </div>
            ) : null}

            <div className="tl-tracks">
              {displayLayers.map((layer, rowIndex) => {
                const top = RULER_H + rowIndex * ROW_H;
                const left = layer.start * pps;
                const width = Math.max((layer.end - layer.start) * pps, 24);
                const selected = layer.id === selectedLayerId;
                const wave = layer.type === 'audio' && layer.src ? waveforms[layer.id] : undefined;
                const waveBars = wave ? clamp(Math.floor(width / 5), 14, 120) : 0;
                const barStyle = {
                  left,
                  width,
                  top: top + 7,
                  '--layer-color': LAYER_TYPE_COLOR[layer.type],
                } as CSSProperties;
                return (
                  <div key={layer.id} className={`tl-row ${selected ? 'is-selected' : ''}`} style={{ top, height: ROW_H }}>
                    {selected ? <span className="tl-row-highlight" style={{ left: 0, width: pxWidth }} /> : null}
                    <div
                      data-bar
                      className={`tl-bar ${selected ? 'is-selected' : ''} ${layer.locked ? 'is-locked' : ''} ${layer.visible ? '' : 'is-hidden'}`}
                      style={barStyle}
                      onPointerDown={(event) => handleBarDown(event, layer, 'move')}
                      onPointerMove={handleBarMove}
                      onPointerUp={endBarDrag}
                      onPointerCancel={endBarDrag}
                      onLostPointerCapture={endBarDrag}
                      title={layer.locked ? 'Locked layer' : 'Drag to move. Drag edges to trim.'}
                    >
                      <div
                        className="tl-handle tl-handle-left"
                        onPointerDown={(event) => handleBarDown(event, layer, 'trimL')}
                        aria-hidden
                      />
                      {wave ? (
                        <div className="tl-wave" aria-hidden>
                          {Array.from({ length: waveBars }, (_, i) => {
                            const idx = Math.min(wave.peaks.length - 1, Math.floor(((i + 0.5) / waveBars) * wave.peaks.length));
                            const peak = wave.peaks[idx] ?? 0;
                            return <i key={i} style={{ height: `${Math.max(10, Math.min(100, peak * 100))}%` }} />;
                          })}
                        </div>
                      ) : null}
                      <span className="tl-bar-name">
                        <LayerTypeIcon type={layer.type} size={12} />
                        <span>{layer.name}</span>
                      </span>
                      <div
                        className="tl-handle tl-handle-right"
                        onPointerDown={(event) => handleBarDown(event, layer, 'trimR')}
                        aria-hidden
                      />
                    </div>
                  </div>
                );
              })}
              {displayLayers.length === 0 ? (
                <div className="tl-empty" style={{ top: RULER_H, height: ROW_H * 2 }}>
                  No layers yet. Open Media to add a clip, text or shape.
                </div>
              ) : null}
            </div>

            {selectedLayer && activeKeyProperty && selectedRow >= 0
              ? selectedKeys.map((kf, i) => (
                  <button
                    key={`${kf.time}-${i}`}
                    type="button"
                    data-no-scrub
                    className="tl-key-dot"
                    style={{ left: kf.time * pps, top: RULER_H + selectedRow * ROW_H + ROW_H / 2 - 6 }}
                    aria-label={`Keyframe at ${formatNumber(kf.time, 2)}s. Tap to move playhead there.`}
                    title={`Key at ${formatNumber(kf.time, 2)}s`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      ed.onSeek(kf.time);
                    }}
                  >
                    <span />
                  </button>
                ))
              : null}

            <div className="tl-playhead" style={{ left: currentTime * pps, height: totalHeight }} aria-hidden>
              <span className="tl-playhead-head" />
            </div>
          </div>
        </div>
      </div>

      <div className="tl-quick-row">
        <button
          type="button"
          className="tl-quick"
          disabled={!selectedLayer || selectedLayer.locked || !canSplit}
          onClick={() => ed.onLayerAction('split')}
        >
          <Scissors size={15} />
          Split
        </button>
        <button type="button" className="tl-quick" disabled={!selectedLayer} onClick={() => ed.onLayerAction('duplicate')}>
          <CopyPlus size={15} />
          Copy
        </button>
        <button type="button" className="tl-quick" disabled={!selectedLayer || selectedTop} onClick={() => ed.onLayerAction('up')}>
          <ArrowUp size={15} />
          Up
        </button>
        <button type="button" className="tl-quick" disabled={!selectedLayer || selectedBottom} onClick={() => ed.onLayerAction('down')}>
          <ArrowDown size={15} />
          Down
        </button>
        <button
          type="button"
          className="tl-quick danger"
          disabled={!selectedLayer || selectedLayer.locked}
          onClick={() => ed.onLayerAction('delete')}
        >
          <Trash2 size={15} />
          Delete
        </button>
      </div>
      <div className="tl-foot">
        <span>{playing ? 'Playing' : selectedLayer ? `Selected: ${selectedLayer.name}` : 'Tap a ruler or bar to move the playhead'}</span>
        <span>{formatNumber(currentTime, 2)}s / {formatNumber(duration, 2)}s</span>
      </div>
    </section>
  );
}
