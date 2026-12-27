'use client';

import { Eye, EyeOff, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { effectParamValueAt } from '@/engine/keyframes';
import { listPresets } from '@/engine/presets';
import { EFFECT_LIST, EFFECT_MAP, LIMITS, type EffectCategory, type EffectParamDef } from '@/engine/registry';
import { clamp } from '@/engine/utils';
import { useEditor } from './EditorContext';
import { ColorRow, PropRow, SelectRow } from './Fields';

const CATEGORY_ORDER: EffectCategory[] = ['Transform', 'Color & Light', 'Glitch', 'Distort', 'Time', 'Text'];

function presetTone(category: string): string {
  if (category === 'Beat') return 'cat-beat';
  if (category === 'Transition') return 'cat-transition';
  if (category === 'Glitch') return 'cat-glitch';
  return 'cat-text';
}

export function FxPanel() {
  const ed = useEditor();
  const { project, selectedLayer: layer, currentTime, busy } = ed;
  const presets = useMemo(() => listPresets(), []);
  const [addName, setAddName] = useState<string>('');

  const compatible = useMemo(() => (layer ? EFFECT_LIST.filter((fx) => fx.layerTypes.includes(layer.type)) : []), [layer]);

  useEffect(() => {
    if (compatible.length === 0) {
      setAddName('');
      return;
    }
    if (!compatible.some((fx) => fx.name === addName)) setAddName(compatible[0].name);
  }, [compatible, addName]);

  const grouped = useMemo(() => {
    const groups = new Map<EffectCategory, typeof EFFECT_LIST>();
    for (const cat of CATEGORY_ORDER) {
      const list = compatible.filter((fx) => fx.category === cat);
      if (list.length > 0) groups.set(cat, list);
    }
    return groups;
  }, [compatible]);

  const appliedPresetIds = new Set(project.presets.map((p) => p.preset));
  const atEffectLimit = Boolean(layer && layer.effects.length >= LIMITS.maxEffectsPerLayer);

  return (
    <div className="panel-stack">
      <div className="section-head">
        <h3>
          <Sparkles size={16} aria-hidden /> Presets
        </h3>
        <span className="section-count">Tap to apply · {project.presets.length} used</span>
      </div>
      <p className="section-note">
        AMV style bundles for the selected layer. Beat zoom and velocity use the beat markers and layer length. Flash cut adds a new top layer.
      </p>
      <div className="preset-grid">
        {presets.map((preset) => {
          const used = appliedPresetIds.has(preset.id);
          const needsText = preset.kind === 'text';
          return (
            <button
              key={preset.id}
              type="button"
              className={`preset-card ${presetTone(preset.category)} ${used ? 'is-used' : ''}`}
              disabled={Boolean(busy)}
              onClick={() => ed.onApplyPreset(preset.id)}
              title={preset.description}
            >
              <span className="preset-top">
                <span className="preset-cat">{preset.category}</span>
                {used ? <span className="preset-used">Used</span> : null}
              </span>
              <strong>{preset.name}</strong>
              <span className="preset-desc">{preset.description}</span>
              <span className="preset-foot">{needsText ? 'Text layers' : preset.layerOptional ? 'No layer needed' : 'Selected layer'}</span>
            </button>
          );
        })}
      </div>

      <div className="section-head spaced">
        <h3>Effects</h3>
        <span className="section-count">{layer ? `${layer.effects.length} / ${LIMITS.maxEffectsPerLayer} on ${layer.name}` : 'No layer'}</span>
      </div>

      {!layer ? (
        <div className="panel-empty slim">
          <h3>Pick a layer first</h3>
          <p>Select a layer in the timeline or Media tab, then add effects here. Presets above use the top matching layer, or add a flash cut without a layer.</p>
        </div>
      ) : (
        <>
          <div className="fx-add-row">
            <select
              className="select"
              value={addName}
              onChange={(event) => setAddName(event.target.value)}
              aria-label="Effect to add"
              disabled={layer.locked || compatible.length === 0}
            >
              {[...grouped.entries()].map(([cat, list]) => (
                <optgroup key={cat} label={cat}>
                  {list.map((fx) => (
                    <option key={fx.name} value={fx.name}>
                      {fx.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary btn-add-fx"
              disabled={!addName || layer.locked || atEffectLimit || Boolean(busy)}
              onClick={() => ed.onAddEffect(layer.id, addName)}
            >
              <Plus size={17} />
              Add
            </button>
          </div>
          {layer.locked ? <div className="lock-note">This layer is locked. Unlock it in Edit to change effects.</div> : null}
          {atEffectLimit ? <div className="lock-note">This layer has the maximum of {LIMITS.maxEffectsPerLayer} effects.</div> : null}

          {layer.effects.length === 0 ? (
            <div className="panel-empty slim">
              <h3>No effects yet</h3>
              <p>Pick one above and tap Add. Every number param can be keyed with the diamond button.</p>
            </div>
          ) : (
            <div className="fx-list">
              {layer.effects.map((fx) => {
                const def = EFFECT_MAP[fx.name];
                if (!def) {
                  return (
                    <div key={fx.id} className="fx-card is-off">
                      <div className="fx-card-head">
                        <div>
                          <strong>Unknown effect: {fx.name}</strong>
                          <small>{fx.id}</small>
                        </div>
                        <button type="button" className="icon-btn" onClick={() => ed.onRemoveEffect(layer.id, fx.id)} aria-label="Remove effect">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  );
                }
                const disabled = layer.locked || !fx.enabled;
                return (
                  <div key={fx.id} className={`fx-card ${fx.enabled ? '' : 'is-off'}`}>
                    <div className="fx-card-head">
                      <div className="fx-title">
                        <strong>{def.label}</strong>
                        <small>
                          {def.category} · <code>{fx.id}</code>
                        </small>
                      </div>
                      <div className="fx-head-actions">
                        <button
                          type="button"
                          className={`icon-btn ${fx.enabled ? '' : 'is-off'}`}
                          disabled={layer.locked}
                          onClick={() => ed.onToggleEffectEnabled(layer.id, fx.id)}
                          aria-label={fx.enabled ? 'Turn effect off' : 'Turn effect on'}
                          title={fx.enabled ? 'Turn effect off' : 'Turn effect on'}
                        >
                          {fx.enabled ? <Eye size={16} /> : <EyeOff size={16} />}
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          disabled={layer.locked}
                          onClick={() => ed.onRemoveEffect(layer.id, fx.id)}
                          aria-label={`Remove ${def.label}`}
                          title="Remove effect"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                    <p className="fx-desc">{def.description}</p>
                    <div className="fx-params">
                      {def.params.map((param) => (
                        <EffectParamControl
                          key={param.key}
                          layerId={layer.id}
                          effectId={fx.id}
                          param={param}
                          baseValue={fx.params[param.key] ?? param.defaultValue}
                          time={currentTime}
                          disabled={disabled}
                          onValue={(value) => ed.onSetEffectParam(layer.id, fx.id, param.key, value)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EffectParamControl({
  layerId,
  effectId,
  param,
  baseValue,
  time,
  disabled,
  onValue,
}: {
  layerId: string;
  effectId: string;
  param: EffectParamDef;
  baseValue: string | number | boolean | number[];
  time: number;
  disabled: boolean;
  onValue: (value: string | number | boolean | number[]) => void;
}) {
  const ed = useEditor();
  const layer = ed.project.timeline.find((l) => l.id === layerId);
  const property = `effect.${effectId}.${param.key}`;

  if (param.type === 'number') {
    const raw = layer ? effectParamValueAt(layer, effectId, param.key, time, baseValue) : baseValue;
    let value = typeof raw === 'number' && Number.isFinite(raw) ? raw : Number(param.defaultValue);
    const min = param.min ?? -100000;
    const max = param.max ?? 100000;
    value = clamp(value, min, max);
    return (
      <PropRow
        layerId={layerId}
        property={property}
        label={param.label}
        value={value}
        min={min}
        max={max}
        step={param.step ?? 0.01}
        unit={param.unit}
        sliderMin={min}
        sliderMax={max}
        onChange={(v) => onValue(param.integer ? Math.round(v) : v)}
        keyframable={param.keyframable}
        disabled={disabled}
        hint={param.hint}
      />
    );
  }

  if (param.type === 'select') {
    return (
      <SelectRow
        label={param.label}
        value={String(baseValue)}
        options={param.options ?? []}
        onChange={(v) => onValue(v)}
        disabled={disabled}
        hint={param.hint}
      />
    );
  }

  return (
    <ColorRow
      label={param.label}
      value={typeof baseValue === 'string' ? baseValue : String(param.defaultValue)}
      onChange={(v) => onValue(v)}
      disabled={disabled}
      hint={param.hint}
    />
  );
}

