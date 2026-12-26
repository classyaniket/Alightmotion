'use client';

import { ChevronDown, Clipboard, ClipboardPaste, Diamond } from 'lucide-react';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { parseColor, rgbToHex } from '@/engine/color';
import { makeCubicBezier } from '@/engine/easing';
import { findKeyframeAt } from '@/engine/keyframes';
import { ColorSchema, type Easing, type Keyframe, type Layer } from '@/engine/schema';
import { clamp } from '@/engine/utils';
import { useEditor } from './EditorContext';

export function formatNumber(value: number, decimals = 3): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10 ** decimals) / 10 ** decimals;
  return String(rounded);
}

interface NumberBoxProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function NumberBox({ value, min, max, step = 1, onChange, disabled, ariaLabel, className }: NumberBoxProps) {
  const [draft, setDraft] = useState(formatNumber(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatNumber(value));
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || draft.trim() === '') {
      setDraft(formatNumber(value));
      return;
    }
    const next = clamp(parsed, min, max);
    setDraft(formatNumber(next));
    if (Math.abs(next - value) > 1e-9) onChange(next);
  };

  return (
    <input
      className={`num-box ${className ?? ''}`}
      type="number"
      inputMode="decimal"
      value={draft}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={(event) => {
        setFocused(true);
        event.currentTarget.select();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') {
          setDraft(formatNumber(value));
          setFocused(false);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export function Fold({
  title,
  subtitle,
  defaultOpen = true,
  children,
  right,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: ReactNode;
  right?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`fold ${open ? 'is-open' : ''}`}>
      <div className="fold-head-row">
        <button type="button" className="fold-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="fold-title">{title}</span>
          {subtitle ? <span className="fold-sub">{subtitle}</span> : null}
          <ChevronDown size={17} className="fold-chevron" aria-hidden />
        </button>
        {right ? <div className="fold-right">{right}</div> : null}
      </div>
      {open ? <div className="fold-body">{children}</div> : null}
    </section>
  );
}

function keyframeAt(layer: Layer | undefined, property: string, keyTime: number): Keyframe | undefined {
  return findKeyframeAt(layer?.keyframes[property], keyTime, 0.035);
}

/** Diamond (add/remove key), copy keys and paste keys. */
export function KeyButtons({ layerId, property, disabled }: { layerId: string; property: string; disabled?: boolean }) {
  const ed = useEditor();
  const layer = ed.project.timeline.find((l) => l.id === layerId);
  const list = layer?.keyframes[property];
  const hasKeys = Boolean(list && list.length > 0);
  const key = keyframeAt(layer, property, ed.keyTime);
  const active = Boolean(key);
  const keyLabel = active ? 'Remove keyframe at playhead' : `Add keyframe at ${ed.keyTime.toFixed(2)}s`;
  return (
    <div className="key-buttons">
      <button
        type="button"
        className={`icon-btn key-btn ${active ? 'is-key' : ''} ${hasKeys ? 'has-keys' : ''}`}
        disabled={disabled}
        onClick={() => ed.onToggleKey(layerId, property)}
        aria-label={keyLabel}
        title={keyLabel}
      >
        <Diamond size={15} fill={active ? 'currentColor' : 'none'} />
      </button>
      <button
        type="button"
        className="icon-btn"
        disabled={disabled || !hasKeys}
        onClick={() => ed.onCopyKeys(layerId, property)}
        aria-label="Copy keyframes"
        title={hasKeys ? `Copy ${list?.length ?? 0} keyframe(s)` : 'No keyframes to copy'}
      >
        <Clipboard size={14} />
      </button>
      <button
        type="button"
        className="icon-btn"
        disabled={disabled || !ed.keyClipboardLabel}
        onClick={() => ed.onPasteKeys(layerId, property)}
        aria-label="Paste keyframes at playhead"
        title={ed.keyClipboardLabel ? `Paste: ${ed.keyClipboardLabel}` : 'Copy keyframes first'}
      >
        <ClipboardPaste size={14} />
      </button>
    </div>
  );
}

const EASING_OPTIONS: { value: string; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeIn', label: 'Ease in' },
  { value: 'easeOut', label: 'Ease out' },
  { value: 'easeInOut', label: 'Ease in out' },
  { value: 'hold', label: 'Hold' },
  { value: 'cubicBezier', label: 'Custom curve' },
];

/** Easing picker for the keyframe at the current playhead. Shows nothing when there is no key there. */
export function KeyEasingEditor({ layerId, property }: { layerId: string; property: string }) {
  const ed = useEditor();
  const layer = ed.project.timeline.find((l) => l.id === layerId);
  const key = keyframeAt(layer, property, ed.keyTime);
  if (!key) return null;
  const easing: Easing = key.easing ?? 'linear';
  const kind = typeof easing === 'object' ? 'cubicBezier' : easing;
  const points = typeof easing === 'object' ? easing.points : ([0.42, 0, 0.58, 1] as [number, number, number, number]);

  const setKind = (next: string) => {
    const value: Easing = next === 'cubicBezier' ? makeCubicBezier(0.42, 0, 0.58, 1) : (next as Easing);
    ed.onSetEasing(layerId, property, key.time, value);
  };
  const setPoint = (index: number, value: number) => {
    const next = [...points] as [number, number, number, number];
    next[index] = index === 0 || index === 2 ? clamp(value, 0, 1) : clamp(value, -5, 5);
    ed.onSetEasing(layerId, property, key.time, makeCubicBezier(next[0], next[1], next[2], next[3]));
  };

  return (
    <div className="key-easing">
      <div className="key-easing-row">
        <span className="mini-label">Key at {key.time.toFixed(2)}s</span>
        <select className="select mini-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Keyframe easing">
          {EASING_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {kind === 'cubicBezier' ? (
        <div className="bezier-row">
          <span className="mini-label">Curve x1 y1 x2 y2</span>
          <div className="bezier-inputs">
            {points.map((p, i) => (
              <NumberBox
                key={i}
                value={p}
                min={i === 0 || i === 2 ? 0 : -5}
                max={i === 0 || i === 2 ? 1 : 5}
                step={0.05}
                onChange={(v) => setPoint(i, v)}
                ariaLabel={`Bezier point ${i + 1}`}
                className="num-box-tiny"
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface PropRowProps {
  layerId: string;
  property: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  sliderMin?: number;
  sliderMax?: number;
  onChange: (value: number) => void;
  keyframable?: boolean;
  disabled?: boolean;
  hint?: string;
}

/** Slider + number box + keyframe tools for one numeric layer property or effect param. */
export function PropRow({
  layerId,
  property,
  label,
  value,
  min,
  max,
  step = 0.01,
  unit,
  sliderMin,
  sliderMax,
  onChange,
  keyframable = true,
  disabled,
  hint,
}: PropRowProps) {
  const sMin = sliderMin ?? Math.max(min, -1000);
  const sMax = sliderMax ?? Math.min(max, 1000);
  const shown = clamp(value, sMin, sMax);
  const pct = sMax > sMin ? ((shown - sMin) / (sMax - sMin)) * 100 : 0;
  const rangeStyle = {
    background: `linear-gradient(90deg, var(--lime) 0%, var(--lime) ${pct}%, rgba(255,255,255,0.13) ${pct}%, rgba(255,255,255,0.13) 100%)`,
  } as CSSProperties;

  return (
    <div className={`prop ${disabled ? 'is-disabled' : ''}`}>
      <div className="prop-head">
        <span className="prop-label">
          {label}
          {hint ? <span className="prop-hint">{hint}</span> : null}
        </span>
        <div className="prop-tools">
          <div className="num-wrap">
            <NumberBox value={value} min={min} max={max} step={step} onChange={onChange} disabled={disabled} ariaLabel={label} />
            {unit ? <span className="unit">{unit}</span> : null}
          </div>
          {keyframable ? <KeyButtons layerId={layerId} property={property} disabled={disabled} /> : null}
        </div>
      </div>
      <input
        className="range"
        type="range"
        min={sMin}
        max={sMax}
        step={step}
        value={shown}
        disabled={disabled}
        style={rangeStyle}
        aria-label={`${label} slider`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {keyframable ? <KeyEasingEditor layerId={layerId} property={property} /> : null}
    </div>
  );
}

export function AnchorRow({
  layerId,
  property = 'anchor',
  value,
  onChange,
  disabled,
}: {
  layerId: string;
  property?: string;
  value: [number, number];
  onChange: (value: [number, number]) => void;
  disabled?: boolean;
}) {
  const pctX = clamp(value[0], 0, 1) * 100;
  const pctY = clamp(value[1], 0, 1) * 100;
  return (
    <div className="prop">
      <div className="prop-head">
        <span className="prop-label">Anchor</span>
        <div className="prop-tools">
          <div className="anchor-inputs">
            <span className="mini-label">X</span>
            <NumberBox value={value[0]} min={0} max={1} step={0.01} onChange={(x) => onChange([x, value[1]])} disabled={disabled} ariaLabel="Anchor X" className="num-box-small" />
            <span className="mini-label">Y</span>
            <NumberBox value={value[1]} min={0} max={1} step={0.01} onChange={(y) => onChange([value[0], y])} disabled={disabled} ariaLabel="Anchor Y" className="num-box-small" />
          </div>
          <KeyButtons layerId={layerId} property={property} disabled={disabled} />
        </div>
      </div>
      <div className="anchor-sliders">
        <input
          className="range"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={clamp(value[0], 0, 1)}
          disabled={disabled}
          aria-label="Anchor X slider"
          style={{ background: `linear-gradient(90deg, var(--lime) 0%, var(--lime) ${pctX}%, rgba(255,255,255,0.13) ${pctX}%, rgba(255,255,255,0.13) 100%)` }}
          onChange={(event) => onChange([Number(event.target.value), value[1]])}
        />
        <input
          className="range"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={clamp(value[1], 0, 1)}
          disabled={disabled}
          aria-label="Anchor Y slider"
          style={{ background: `linear-gradient(90deg, var(--lime) 0%, var(--lime) ${pctY}%, rgba(255,255,255,0.13) ${pctY}%, rgba(255,255,255,0.13) 100%)` }}
          onChange={(event) => onChange([value[0], Number(event.target.value)])}
        />
      </div>
      <KeyEasingEditor layerId={layerId} property={property} />
    </div>
  );
}

export function ColorRow({
  label,
  value,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);
  const parsed = parseColor(value);
  const picker = parsed ? rgbToHex(parsed.r, parsed.g, parsed.b) : '#ffffff';
  const commit = () => {
    setFocused(false);
    const next = draft.trim();
    const check = ColorSchema.safeParse(next);
    if (!check.success) {
      setDraft(value);
      return;
    }
    if (next !== value) onChange(next);
  };
  return (
    <div className="color-row">
      <span className="prop-label">
        {label}
        {hint ? <span className="prop-hint">{hint}</span> : null}
      </span>
      <div className="color-tools">
        <input
          className="color-picker"
          type="color"
          value={picker}
          disabled={disabled}
          aria-label={`${label} color picker`}
          onChange={(event) => {
            setDraft(event.target.value);
            onChange(event.target.value);
          }}
        />
        <input
          className="text-input color-text"
          type="text"
          value={draft}
          disabled={disabled}
          spellCheck={false}
          aria-label={label}
          onFocus={() => setFocused(true)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </div>
    </div>
  );
}

export function SelectRow({
  label,
  value,
  options,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const known = options.some((o) => o.value === value);
  const all = known ? options : [{ value, label: `${value} (custom)` }, ...options];
  return (
    <label className="select-row">
      <span className="prop-label">
        {label}
        {hint ? <span className="prop-hint">{hint}</span> : null}
      </span>
      <select className="select" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {all.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TextRow({
  label,
  value,
  onChange,
  placeholder,
  multiline,
  rows = 3,
  maxLength = 2000,
  disabled,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
}) {
  return (
    <label className="text-row">
      {label ? <span className="prop-label">{label}</span> : null}
      {multiline ? (
        <textarea
          className="text-input text-area"
          value={value}
          rows={rows}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          className="text-input"
          type="text"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </label>
  );
}

/** Plain number field with a label. Used for start, end, trim and other non-keyed numbers. */
export function PlainNumberRow({
  label,
  value,
  min,
  max,
  step = 0.05,
  unit,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <div className="plain-number-row">
      <span className="prop-label">
        {label}
        {hint ? <span className="prop-hint">{hint}</span> : null}
      </span>
      <div className="num-wrap">
        <NumberBox value={value} min={min} max={max} step={step} onChange={onChange} disabled={disabled} ariaLabel={label} />
        {unit ? <span className="unit">{unit}</span> : null}
      </div>
    </div>
  );
}
