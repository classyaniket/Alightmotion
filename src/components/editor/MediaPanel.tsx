'use client';

import { Check, Film, Image as ImageIcon, LoaderCircle, Music, Shapes, Square, Type, Upload } from 'lucide-react';
import { useRef } from 'react';
import { LIMITS } from '@/engine/registry';
import { formatNumber } from './Fields';
import { useEditor } from './EditorContext';
import { LayerTypeIcon, LAYER_TYPE_COLOR, LAYER_TYPE_LABEL, describeSrc } from './layerMeta';

export function MediaPanel() {
  const ed = useEditor();
  const { project, selectedLayerId, busy } = ed;
  const videoRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>, kind: 'video' | 'image' | 'audio') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) ed.onImportFile(file, kind);
  };

  const selected = project.timeline.find((l) => l.id === selectedLayerId) ?? null;
  const selectedKind: 'video' | 'image' | 'audio' | null =
    selected && (selected.type === 'video' || selected.type === 'image' || selected.type === 'audio') ? selected.type : null;

  const displayed = [...project.timeline].reverse();
  const emptyByKind = {
    video: project.timeline.filter((l) => l.type === 'video' && !l.src).length,
    image: project.timeline.filter((l) => l.type === 'image' && !l.src).length,
    audio: project.timeline.filter((l) => l.type === 'audio' && !l.src).length,
  };

  return (
    <div className="panel-stack">
      <div className="import-grid">
        <button type="button" className="import-btn" disabled={Boolean(busy)} onClick={() => videoRef.current?.click()}>
          <span className="import-icon" style={{ color: 'var(--cyan)' }}>
            <Film size={20} />
          </span>
          <span className="import-text">
            <strong>Video clip</strong>
            <small>{emptyByKind.video > 0 ? `Fill ${emptyByKind.video} empty clip layer${emptyByKind.video > 1 ? 's' : ''}` : `From phone · max ${LIMITS.maxVideoMb} MB`}</small>
          </span>
          <Upload size={15} className="import-arrow" />
        </button>
        <button type="button" className="import-btn" disabled={Boolean(busy)} onClick={() => imageRef.current?.click()}>
          <span className="import-icon" style={{ color: 'var(--violet)' }}>
            <ImageIcon size={20} />
          </span>
          <span className="import-text">
            <strong>Image or photo</strong>
            <small>{emptyByKind.image > 0 ? `Fill ${emptyByKind.image} empty image layer${emptyByKind.image > 1 ? 's' : ''}` : `From phone · max ${LIMITS.maxImageMb} MB`}</small>
          </span>
          <Upload size={15} className="import-arrow" />
        </button>
        <button type="button" className="import-btn" disabled={Boolean(busy)} onClick={() => audioRef.current?.click()}>
          <span className="import-icon" style={{ color: 'var(--mint)' }}>
            <Music size={20} />
          </span>
          <span className="import-text">
            <strong>Music</strong>
            <small>{emptyByKind.audio > 0 ? `Fill ${emptyByKind.audio} empty music layer${emptyByKind.audio > 1 ? 's' : ''}` : `From phone · max ${LIMITS.maxAudioMb} MB`}</small>
          </span>
          <Upload size={15} className="import-arrow" />
        </button>
        <button type="button" className="import-btn" disabled={Boolean(busy)} onClick={() => ed.onAddLayer('text')}>
          <span className="import-icon" style={{ color: 'var(--lime)' }}>
            <Type size={20} />
          </span>
          <span className="import-text">
            <strong>Text</strong>
            <small>Title, caption or lyric</small>
          </span>
        </button>
        <button type="button" className="import-btn" disabled={Boolean(busy)} onClick={() => ed.onAddLayer('shape')}>
          <span className="import-icon" style={{ color: 'var(--pink)' }}>
            <Shapes size={20} />
          </span>
          <span className="import-text">
            <strong>Shape</strong>
            <small>Box, circle, triangle, star</small>
          </span>
        </button>
        <button type="button" className="import-btn" disabled={Boolean(busy)} onClick={() => ed.onAddLayer('solid')}>
          <span className="import-icon" style={{ color: 'var(--amber)' }}>
            <Square size={20} />
          </span>
          <span className="import-text">
            <strong>Solid color</strong>
            <small>Full-frame color card</small>
          </span>
        </button>
      </div>

      {busy ? (
        <div className="busy-line">
          <LoaderCircle size={16} className="spin" />
          <span>{busy}</span>
        </div>
      ) : null}

      {selected && selectedKind ? (
        <div className="quick-pick-card">
          <div>
            <span className="quick-pick-label">Selected {LAYER_TYPE_LABEL[selected.type].toLowerCase()}</span>
            <strong>{selected.name}</strong>
            <small>{describeSrc(selected.src)}</small>
          </div>
          <button
            type="button"
            className="btn btn-soft btn-small"
            disabled={Boolean(busy) || selected.locked}
            onClick={() => {
              if (selectedKind === 'video') videoRef.current?.click();
              else if (selectedKind === 'image') imageRef.current?.click();
              else audioRef.current?.click();
            }}
          >
            <Upload size={14} />
            {selected.src ? 'Replace' : 'Pick file'}
          </button>
        </div>
      ) : null}

      <div className="section-head">
        <h3>Layers</h3>
        <span className="section-count">
          {project.timeline.length} / {LIMITS.maxLayers} · top layer first
        </span>
      </div>

      {displayed.length === 0 ? (
        <div className="panel-empty slim">
          <h3>Empty timeline</h3>
          <p>Add a video clip, text or a shape above. They start at the playhead.</p>
        </div>
      ) : (
        <div className="media-layer-list">
          {displayed.map((layer) => {
            const isSelected = layer.id === selectedLayerId;
            const emptyMedia = (layer.type === 'video' || layer.type === 'image' || layer.type === 'audio') && !layer.src;
            return (
              <button
                key={layer.id}
                type="button"
                className={`media-layer-row ${isSelected ? 'is-selected' : ''}`}
                onClick={() => ed.onSelectLayer(layer.id)}
              >
                <span className="media-row-icon" style={{ color: LAYER_TYPE_COLOR[layer.type] }}>
                  <LayerTypeIcon type={layer.type} size={17} />
                </span>
                <span className="media-row-main">
                  <strong>{layer.name}</strong>
                  <small>
                    {LAYER_TYPE_LABEL[layer.type]} · {formatNumber(layer.start, 2)}s – {formatNumber(layer.end, 2)}s
                    {layer.type === 'audio' ? ` · ${project.beats.length} beats` : ''}
                  </small>
                </span>
                <span className="media-row-state">
                  {layer.locked ? <span className="chip chip-warn">Locked</span> : null}
                  {!layer.visible ? <span className="chip">Hidden</span> : null}
                  {emptyMedia ? <span className="chip chip-warn">No file</span> : null}
                  {isSelected ? (
                    <span className="selected-check">
                      <Check size={15} />
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <p className="limits-note">
        Media stays in this browser. Use a clip under {LIMITS.maxVideoMb} MB. For a Claude plan, an empty clip layer gets your phone video in one tap; all empty clip layers share the same source file.
      </p>

      <input ref={videoRef} type="file" accept="video/*" className="sr-only" tabIndex={-1} onChange={(event) => handleFile(event, 'video')} />
      <input ref={imageRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => handleFile(event, 'image')} />
      <input ref={audioRef} type="file" accept="audio/*" className="sr-only" tabIndex={-1} onChange={(event) => handleFile(event, 'audio')} />
    </div>
  );
}
