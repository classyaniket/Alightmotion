'use client';

import {
  ArrowDown,
  ArrowUp,
  CopyPlus,
  Eye,
  EyeOff,
  Lock,
  Music,
  Scissors,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { layerAnchorAt, layerNumberAt } from '@/engine/keyframes';
import { ASPECT_RATIO_PRESETS, aspectRatioLabel, FONT_OPTIONS, FONT_WEIGHT_OPTIONS, LIMITS, TYPE_DEFAULTS } from '@/engine/registry';
import { MIN_LAYER_DURATION, type Layer, type ShapeKind } from '@/engine/schema';
import { clamp } from '@/engine/utils';
import { useEditor, type LayerAction } from './EditorContext';
import {
  AnchorRow,
  ColorRow,
  Fold,
  PlainNumberRow,
  PropRow,
  SelectRow,
  TextRow,
  formatNumber,
} from './Fields';
import { LayerTypeIcon, LAYER_TYPE_LABEL, describeSrc } from './layerMeta';

function ActionButton({
  label,
  onClick,
  disabled,
  tone,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'danger' | 'normal';
  children: React.ReactNode;
}) {
  return (
    <button type="button" className={`action-btn ${tone === 'danger' ? 'danger' : ''}`} onClick={onClick} disabled={disabled}>
      {children}
      <span>{label}</span>
    </button>
  );
}

function AspectRatioFold() {
  const ed = useEditor();
  const { project } = ed;
  const currentLabel = aspectRatioLabel(project.canvas.width, project.canvas.height);

  return (
    <Fold title="Layout" subtitle={`Currently ${currentLabel} · ${project.canvas.width}×${project.canvas.height}`} defaultOpen>
      <div className="aspect-grid">
        {ASPECT_RATIO_PRESETS.map((preset) => {
          const active = project.canvas.width === preset.width && project.canvas.height === preset.height;
          return (
            <button
              key={preset.id}
              type="button"
              className={`aspect-card ${active ? 'is-active' : ''}`}
              onClick={() => ed.onSetCanvasAspect(preset.id)}
              aria-pressed={active}
              title={`${preset.ratio} · ${preset.width}×${preset.height}`}
            >
              <span className={`aspect-thumb ratio-${preset.ratio.replace(/[^a-z0-9]/gi, '')}`} aria-hidden="true" />
              <span className="aspect-label">{preset.label}</span>
              <span className="aspect-ratio">{preset.ratio}</span>
            </button>
          );
        })}
      </div>
      <p className="panel-note">Change the layout anytime. Layers and effects move with the new canvas.</p>
    </Fold>
  );
}

function NameField({ layer }: { layer: Layer }) {
  const ed = useEditor();
  const [draft, setDraft] = useState(layer.name);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(layer.name);
  }, [layer.name, focused]);
  const commit = () => {
    setFocused(false);
    const next = draft.trim();
    if (!next) {
      setDraft(layer.name);
      return;
    }
    if (next !== layer.name) ed.onSetField(layer.id, 'name', next.slice(0, 80));
  };
  return (
    <input
      className="text-input layer-name-input"
      type="text"
      value={draft}
      maxLength={80}
      aria-label="Layer name"
      onFocus={() => setFocused(true)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

const TRANSFORM_ROWS: Record<
  'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'scaleX' | 'scaleY',
  { label: string; min: number; max: number; step: number; sliderMin: number; sliderMax: number; unit?: string }
> = {
  x: { label: 'X position', min: -20000, max: 20000, step: 1, sliderMin: -900, sliderMax: 900, unit: 'px' },
  y: { label: 'Y position', min: -20000, max: 20000, step: 1, sliderMin: -1000, sliderMax: 1000, unit: 'px' },
  scale: { label: 'Scale', min: 0.001, max: 20, step: 0.01, sliderMin: 0.05, sliderMax: 4, unit: 'x' },
  rotation: { label: 'Rotate', min: -3600, max: 3600, step: 1, sliderMin: -180, sliderMax: 180, unit: '°' },
  opacity: { label: 'Opacity', min: 0, max: 1, step: 0.01, sliderMin: 0, sliderMax: 1 },
  scaleX: { label: 'Stretch X', min: 0.001, max: 20, step: 0.01, sliderMin: 0.05, sliderMax: 4, unit: 'x' },
  scaleY: { label: 'Stretch Y', min: 0.001, max: 20, step: 0.01, sliderMin: 0.05, sliderMax: 4, unit: 'x' },
};

const SHAPE_OPTIONS: { value: ShapeKind; label: string }[] = [
  { value: 'rect', label: 'Rounded box' },
  { value: 'circle', label: 'Circle' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'star', label: 'Star' },
  { value: 'line', label: 'Line / pill bar' },
];

export function EditPanel() {
  const ed = useEditor();
  const { project, selectedLayer: layer, currentTime, selectedLayerId } = ed;
  const fileRef = useRef<HTMLInputElement>(null);
  const [pickKind, setPickKind] = useState<'video' | 'image' | 'audio' | null>(null);

  if (!layer || !selectedLayerId) {
    return (
      <div className="panel-stack">
        <AspectRatioFold />
        <div className="panel-empty">
          <div className="panel-empty-icon">
            <Scissors size={22} />
          </div>
          <h3>No layer selected</h3>
          <p>Tap a layer name in the timeline, or add media, text or shapes in the Media tab.</p>
          <div className="panel-empty-actions">
            <button type="button" className="btn btn-soft" onClick={() => ed.setTab('media')}>
              Open Media
            </button>
          </div>
        </div>
      </div>
    );
  }

  const locked = layer.locked;
  const index = project.timeline.findIndex((l) => l.id === layer.id);
  const isTop = index === project.timeline.length - 1;
  const isBottom = index === 0;
  const canSplit = currentTime > layer.start + MIN_LAYER_DURATION && currentTime < layer.end - MIN_LAYER_DURATION;
  const duration = project.canvas.duration;
  const srcLabel = describeSrc(layer.src);
  const layerDuration = layer.end - layer.start;

  const fieldNumber = (property: 'x' | 'y' | 'scale' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity', fallback: number): number =>
    layerNumberAt(layer, property, currentTime, fallback);
  const set = (property: string, value: number | string | boolean | [number, number]) => ed.onSetField(layer.id, property, value);

  const openPicker = (kind: 'video' | 'image' | 'audio') => {
    setPickKind(kind);
    fileRef.current?.click();
  };

  const textColor = layer.color ?? TYPE_DEFAULTS.text.color;
  const fontWeight = layer.fontWeight ?? TYPE_DEFAULTS.text.fontWeight;

  const FontOptions = [...FONT_OPTIONS];
  const weightOptions = FONT_WEIGHT_OPTIONS.map((w) => ({ value: String(w), label: String(w) }));

  return (
    <div className="panel-stack">
      <AspectRatioFold />
      <div className="layer-head">
        <div className="layer-head-icon" style={{ color: 'var(--lime)' }}>
          <LayerTypeIcon type={layer.type} size={18} />
        </div>
        <div className="layer-head-main">
          <NameField layer={layer} />
          <div className="layer-head-meta">
            <span className="chip chip-type">{LAYER_TYPE_LABEL[layer.type]}</span>
            <span>
              {formatNumber(layer.start, 2)}s – {formatNumber(layer.end, 2)}s
            </span>
          </div>
        </div>
        <div className="layer-head-toggles">
          <button
            type="button"
            className={`icon-btn ${layer.visible ? '' : 'is-off'}`}
            onClick={() => set('visible', !layer.visible)}
            aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
            title={layer.visible ? 'Hide layer' : 'Show layer'}
          >
            {layer.visible ? <Eye size={17} /> : <EyeOff size={17} />}
          </button>
          <button
            type="button"
            className={`icon-btn ${layer.locked ? 'is-on' : ''}`}
            onClick={() => set('locked', !layer.locked)}
            aria-label={layer.locked ? 'Unlock layer' : 'Lock layer'}
            title={layer.locked ? 'Unlock layer' : 'Lock layer'}
          >
            {layer.locked ? <Lock size={17} /> : <Unlock size={17} />}
          </button>
        </div>
      </div>

      <div className="action-row">
        <ActionButton label="Copy" onClick={() => ed.onLayerAction('duplicate')}>
          <CopyPlus size={18} />
        </ActionButton>
        <ActionButton label="Split" onClick={() => ed.onLayerAction('split')} disabled={!canSplit || locked}>
          <Scissors size={18} />
        </ActionButton>
        <ActionButton label="Up" onClick={() => ed.onLayerAction('up')} disabled={isTop}>
          <ArrowUp size={18} />
        </ActionButton>
        <ActionButton label="Down" onClick={() => ed.onLayerAction('down')} disabled={isBottom}>
          <ArrowDown size={18} />
        </ActionButton>
        <ActionButton label="Delete" tone="danger" onClick={() => ed.onLayerAction('delete')} disabled={locked}>
          <Trash2 size={18} />
        </ActionButton>
      </div>

      {locked ? <div className="lock-note">This layer is locked. Unlock it to edit or drag it.</div> : null}

      <Fold title="Transform" subtitle="Tap the diamond to key a value at the playhead" defaultOpen>
        {(['x', 'y', 'scale', 'rotation', 'opacity'] as const).map((key) => {
          const cfg = TRANSFORM_ROWS[key];
          return (
            <PropRow
              key={key}
              layerId={layer.id}
              property={key}
              label={cfg.label}
              value={fieldNumber(key, key === 'opacity' ? 1 : key === 'scale' ? 1 : 0)}
              min={cfg.min}
              max={cfg.max}
              step={cfg.step}
              unit={cfg.unit}
              sliderMin={cfg.sliderMin}
              sliderMax={cfg.sliderMax}
              onChange={(v) => set(key, v)}
              disabled={locked}
            />
          );
        })}
        <div className="nested-fold">
          <Fold title="Stretch & anchor" defaultOpen={false}>
            {(['scaleX', 'scaleY'] as const).map((key) => {
              const cfg = TRANSFORM_ROWS[key];
              return (
                <PropRow
                  key={key}
                  layerId={layer.id}
                  property={key}
                  label={cfg.label}
                  value={fieldNumber(key, 1)}
                  min={cfg.min}
                  max={cfg.max}
                  step={cfg.step}
                  unit={cfg.unit}
                  sliderMin={cfg.sliderMin}
                  sliderMax={cfg.sliderMax}
                  onChange={(v) => set(key, v)}
                  disabled={locked}
                />
              );
            })}
            <AnchorRow layerId={layer.id} value={layerAnchorAt(layer, currentTime)} onChange={(v) => set('anchor', v)} disabled={locked} />
          </Fold>
        </div>
      </Fold>

      <Fold title="Timing" defaultOpen={false}>
        <PlainNumberRow
          label="Start"
          value={layer.start}
          min={0}
          max={Math.max(0, layer.end - MIN_LAYER_DURATION)}
          step={0.05}
          unit="s"
          onChange={(v) => set('start', v)}
          disabled={locked}
        />
        <PlainNumberRow
          label="End"
          value={layer.end}
          min={Math.min(duration, layer.start + MIN_LAYER_DURATION)}
          max={duration}
          step={0.05}
          unit="s"
          onChange={(v) => set('end', v)}
          disabled={locked}
        />
        <div className="info-line">
          <span>Length</span>
          <strong>{formatNumber(layerDuration, 2)}s</strong>
        </div>
        <p className="field-note">To change timing by touch, drag the bar or its edge handles in the timeline.</p>
      </Fold>

      {layer.type === 'text' ? (
        <Fold title="Text" defaultOpen>
          <TextRow label="Words" value={layer.text ?? ''} onChange={(v) => set('text', v.slice(0, 2000))} multiline rows={3} placeholder="Type your title" disabled={locked} />
          <SelectRow
            label="Font"
            value={layer.fontFamily ?? TYPE_DEFAULTS.text.fontFamily}
            options={FontOptions}
            onChange={(v) => set('fontFamily', v)}
            disabled={locked}
          />
          <div className="two-col">
            <SelectRow
              label="Weight"
              value={String(fontWeight)}
              options={weightOptions}
              onChange={(v) => set('fontWeight', Number(v))}
              disabled={locked}
            />
            <SelectRow
              label="Align"
              value={layer.align ?? TYPE_DEFAULTS.text.align}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Center' },
                { value: 'right', label: 'Right' },
              ]}
              onChange={(v) => set('align', v)}
              disabled={locked}
            />
          </div>
          <button
            type="button"
            className={`toggle-line ${layer.italic ? 'is-on' : ''}`}
            disabled={locked}
            onClick={() => set('italic', !layer.italic)}
            aria-pressed={Boolean(layer.italic)}
          >
            <span className="toggle-dot" />
            Italic text
          </button>
          <PropRow
            layerId={layer.id}
            property="fontSize"
            label="Font size"
            value={layerNumberAt(layer, 'fontSize', currentTime, TYPE_DEFAULTS.text.fontSize)}
            min={4}
            max={500}
            step={1}
            unit="px"
            sliderMin={12}
            sliderMax={320}
            onChange={(v) => set('fontSize', v)}
            disabled={locked}
          />
          <ColorRow label="Fill" value={textColor} onChange={(v) => set('color', v)} disabled={locked} />
          <ColorRow label="Stroke color" value={layer.strokeColor ?? TYPE_DEFAULTS.text.strokeColor} onChange={(v) => set('strokeColor', v)} disabled={locked} />
          <PropRow
            layerId={layer.id}
            property="strokeWidth"
            label="Stroke width"
            value={layerNumberAt(layer, 'strokeWidth', currentTime, 0)}
            min={0}
            max={80}
            step={0.5}
            unit="px"
            sliderMin={0}
            sliderMax={30}
            onChange={(v) => set('strokeWidth', v)}
            disabled={locked}
          />
          <ColorRow label="Shadow color" value={layer.shadowColor ?? TYPE_DEFAULTS.text.shadowColor} onChange={(v) => set('shadowColor', v)} disabled={locked} />
          <PropRow
            layerId={layer.id}
            property="shadowBlur"
            label="Shadow blur"
            value={layerNumberAt(layer, 'shadowBlur', currentTime, 0)}
            min={0}
            max={120}
            step={1}
            unit="px"
            sliderMin={0}
            sliderMax={80}
            onChange={(v) => set('shadowBlur', v)}
            disabled={locked}
          />
          <div className="two-col">
            <PropRow
              layerId={layer.id}
              property="shadowX"
              label="Shadow X"
              value={layerNumberAt(layer, 'shadowX', currentTime, 0)}
              min={-100}
              max={100}
              step={1}
              unit="px"
              sliderMin={-50}
              sliderMax={50}
              onChange={(v) => set('shadowX', v)}
              disabled={locked}
            />
            <PropRow
              layerId={layer.id}
              property="shadowY"
              label="Shadow Y"
              value={layerNumberAt(layer, 'shadowY', currentTime, 0)}
              min={-100}
              max={100}
              step={1}
              unit="px"
              sliderMin={-50}
              sliderMax={50}
              onChange={(v) => set('shadowY', v)}
              disabled={locked}
            />
          </div>
          <PlainNumberRow
            label="Line spacing"
            value={layer.lineHeight ?? TYPE_DEFAULTS.text.lineHeight}
            min={0.6}
            max={3}
            step={0.02}
            unit="x"
            onChange={(v) => set('lineHeight', v)}
            disabled={locked}
          />
          <p className="field-note">Typewriter, pop in, bounce, neon, wave and shake are in the FX tab.</p>
        </Fold>
      ) : null}

      {layer.type === 'shape' ? (
        <Fold title="Shape" defaultOpen>
          <SelectRow
            label="Kind"
            value={layer.shape ?? 'rect'}
            options={SHAPE_OPTIONS}
            onChange={(v) => set('shape', v)}
            disabled={locked}
          />
          <ColorRow label="Fill" value={layer.fill ?? TYPE_DEFAULTS.shape.fill} onChange={(v) => set('fill', v)} disabled={locked} hint="Color or linear-gradient" />
          <ColorRow label="Stroke color" value={layer.stroke ?? TYPE_DEFAULTS.shape.stroke} onChange={(v) => set('stroke', v)} disabled={locked} />
          <PropRow
            layerId={layer.id}
            property="strokeWidth"
            label="Stroke width"
            value={layerNumberAt(layer, 'strokeWidth', currentTime, 0)}
            min={0}
            max={80}
            step={0.5}
            unit="px"
            sliderMin={0}
            sliderMax={30}
            onChange={(v) => set('strokeWidth', v)}
            disabled={locked}
          />
          <PropRow
            layerId={layer.id}
            property="width"
            label="Width"
            value={layerNumberAt(layer, 'width', currentTime, TYPE_DEFAULTS.shape.width)}
            min={1}
            max={10000}
            step={1}
            unit="px"
            sliderMin={20}
            sliderMax={1300}
            onChange={(v) => set('width', v)}
            disabled={locked}
          />
          <PropRow
            layerId={layer.id}
            property="height"
            label="Height"
            value={layerNumberAt(layer, 'height', currentTime, TYPE_DEFAULTS.shape.height)}
            min={1}
            max={10000}
            step={1}
            unit="px"
            sliderMin={20}
            sliderMax={1920}
            onChange={(v) => set('height', v)}
            disabled={locked}
          />
          <PropRow
            layerId={layer.id}
            property="radius"
            label="Corner"
            value={layerNumberAt(layer, 'radius', currentTime, TYPE_DEFAULTS.shape.radius)}
            min={0}
            max={2000}
            step={1}
            unit="px"
            sliderMin={0}
            sliderMax={400}
            onChange={(v) => set('radius', v)}
            disabled={locked}
          />
        </Fold>
      ) : null}

      {layer.type === 'solid' ? (
        <Fold title="Fill" defaultOpen>
          <ColorRow label="Color" value={layer.fill ?? TYPE_DEFAULTS.solid.fill} onChange={(v) => set('fill', v)} disabled={locked} hint="Color or linear-gradient" />
        </Fold>
      ) : null}

      {layer.type === 'video' || layer.type === 'image' ? (
        <Fold title={layer.type === 'video' ? 'Video' : 'Image'} defaultOpen>
          <div className="media-src-card">
            <span className="media-src-label">Source</span>
            <strong>{srcLabel}</strong>
          </div>
          <button type="button" className="btn btn-soft btn-block" disabled={locked} onClick={() => openPicker(layer.type === 'video' ? 'video' : 'image')}>
            <Upload size={16} />
            {layer.src ? `Replace ${layer.type}` : `Pick ${layer.type} from phone`}
          </button>
          <SelectRow
            label="Fit"
            value={layer.fit ?? 'cover'}
            options={[
              { value: 'cover', label: 'Cover the frame' },
              { value: 'contain', label: 'Fit inside the frame' },
              { value: 'stretch', label: 'Stretch to the frame' },
            ]}
            onChange={(v) => set('fit', v)}
            disabled={locked}
          />
          {layer.type === 'video' ? (
            <PlainNumberRow
              label="Trim start"
              value={layer.trimStart ?? 0}
              min={0}
              max={7200}
              step={0.05}
              unit="s"
              hint="Seconds skipped at the start of the file"
              onChange={(v) => set('trimStart', v)}
              disabled={locked}
            />
          ) : null}
          <p className="field-note">Phone files stay in this browser. Exported project JSON only keeps a reference, not the file bytes.</p>
        </Fold>
      ) : null}

      {layer.type === 'audio' ? (
        <Fold title="Music" defaultOpen>
          <div className="media-src-card">
            <span className="media-src-label">Source</span>
            <strong>{srcLabel}</strong>
          </div>
          <button type="button" className="btn btn-soft btn-block" disabled={locked} onClick={() => openPicker('audio')}>
            <Upload size={16} />
            {layer.src ? 'Replace music' : 'Pick music from phone'}
          </button>
          <button
            type="button"
            className="btn btn-soft btn-block"
            disabled={locked || !layer.src}
            onClick={() => ed.onFindBeats(layer.id)}
          >
            <Music size={16} />
            Find beats
          </button>
          <div className="info-line">
            <span>Beat markers in project</span>
            <strong>{project.beats.length}</strong>
          </div>
          <PropRow
            layerId={layer.id}
            property="volume"
            label="Volume"
            value={layerNumberAt(layer, 'volume', currentTime, 1)}
            min={0}
            max={2}
            step={0.01}
            sliderMin={0}
            sliderMax={2}
            onChange={(v) => set('volume', v)}
            disabled={locked}
          />
          <div className="two-col">
            <PropRow
              layerId={layer.id}
              property="fadeIn"
              label="Fade in"
              value={layerNumberAt(layer, 'fadeIn', currentTime, 0)}
              min={0}
              max={15}
              step={0.05}
              unit="s"
              sliderMin={0}
              sliderMax={10}
              onChange={(v) => set('fadeIn', v)}
              disabled={locked}
            />
            <PropRow
              layerId={layer.id}
              property="fadeOut"
              label="Fade out"
              value={layerNumberAt(layer, 'fadeOut', currentTime, 0)}
              min={0}
              max={15}
              step={0.05}
              unit="s"
              sliderMin={0}
              sliderMax={10}
              onChange={(v) => set('fadeOut', v)}
              disabled={locked}
            />
          </div>
          <PlainNumberRow
            label="Trim start"
            value={layer.trimStart ?? 0}
            min={0}
            max={7200}
            step={0.1}
            unit="s"
            onChange={(v) => set('trimStart', v)}
            disabled={locked}
          />
          <p className="field-note">Find beats listens to the low-end pulse and places markers on the ruler. Tap Snap in the timeline header to snap new keys to beats.</p>
        </Fold>
      ) : null}

      <input
        ref={fileRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept={pickKind === 'video' ? 'video/*' : pickKind === 'image' ? 'image/*' : 'audio/*'}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file && pickKind) ed.onImportFile(file, pickKind, layer.id);
        }}
      />
      <p className="limits-note">
        Max {LIMITS.maxVideoMb} MB video · {LIMITS.maxImageMb} MB image · {LIMITS.maxAudioMb} MB music
      </p>
    </div>
  );
}
