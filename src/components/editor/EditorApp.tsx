'use client';

import Link from 'next/link';
import { ArrowLeft, Clapperboard, FolderOpen, LoaderCircle, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addBeatMarkers,
  addEffect,
  addKeyframe,
  addLayer,
  commitProject,
  createProject,
  duplicateLayer,
  mutateLayer,
  removeEffect,
  removeKeyframe,
  removeLayer,
  reorderLayer,
  setCanvasAspect,
  setEasing,
  setEffectParam,
  setLayerPropAt,
  splitLayerAt,
  updateLayer,
} from '@/engine/operations';
import {
  effectParamValueAt,
  findKeyframeAt,
  layerAnchorAt,
  layerNumberAt,
  parseEffectKey,
  snapToNearestBeat,
} from '@/engine/keyframes';
import { applyPreset, PRESET_MAP } from '@/engine/presets';
import { EFFECT_MAP, LIMITS, TYPE_DEFAULTS, aspectRatioLabel, previewDimensions } from '@/engine/registry';
import { Renderer } from '@/engine/renderer';
import {
  MIN_LAYER_DURATION,
  type Easing,
  type Keyframe,
  type KeyframeValue,
  type Layer,
  type Project,
} from '@/engine/schema';
import { clamp, uid } from '@/engine/utils';
import { describeKeyframeTarget, validateProject } from '@/engine/validate';
import { getProjectRecord, saveAssetBlob, saveProjectRecord } from '@/lib/db';
import { AssetManager } from '@/lib/media';
import { EditorContext, type EditorContextValue, type EditorTab, type LayerAction } from './EditorContext';
import { EditPanel } from './EditPanel';
import { ExportPanel } from './ExportPanel';
import { FxPanel } from './FxPanel';
import { MediaPanel } from './MediaPanel';
import { PREVIEW_HEIGHT, PREVIEW_WIDTH, PreviewStage } from './PreviewStage';
import { Timeline } from './Timeline';

type ToastTone = 'info' | 'ok' | 'error';
interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}
type SaveState = 'saved' | 'saving' | 'error';

const MIN = MIN_LAYER_DURATION;

function r3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function topLayerId(project: Project): string | null {
  for (let i = project.timeline.length - 1; i >= 0; i -= 1) {
    if (project.timeline[i].type !== 'audio') return project.timeline[i].id;
  }
  return project.timeline.length > 0 ? project.timeline[project.timeline.length - 1].id : null;
}

function valueAtTarget(layer: Layer, property: string, time: number): KeyframeValue {
  const eff = parseEffectKey(property);
  if (eff) {
    const fx = layer.effects.find((e) => e.id === eff.effectId);
    const def = fx ? EFFECT_MAP[fx.name] : undefined;
    const param = def?.params.find((p) => p.key === eff.param);
    if (!fx || !param) throw new Error(`Effect param "${property}" was not found.`);
    const base = fx.params[param.key] ?? param.defaultValue;
    const raw = effectParamValueAt(layer, fx.id, param.key, time, base);
    if (typeof raw === 'number') {
      let v = raw;
      if (param.min !== undefined) v = Math.max(param.min, v);
      if (param.max !== undefined) v = Math.min(param.max, v);
      return v;
    }
    return raw;
  }
  if (property === 'anchor') return layerAnchorAt(layer, time);
  const fallbacks: Record<string, number> = {
    x: 0,
    y: 0,
    scale: 1,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    fontSize: TYPE_DEFAULTS.text.fontSize,
    strokeWidth: 0,
    shadowBlur: 0,
    shadowX: 0,
    shadowY: 0,
    width: TYPE_DEFAULTS.shape.width,
    height: TYPE_DEFAULTS.shape.height,
    radius: TYPE_DEFAULTS.shape.radius,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  };
  return layerNumberAt(layer, property, time, fallbacks[property] ?? 0);
}

function probeDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    el.preload = 'metadata';
    let done = false;
    const finish = (value: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.onloadedmetadata = null;
      el.onerror = null;
      el.removeAttribute('src');
      try {
        el.load();
      } catch {
        // Ignore cleanup errors.
      }
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(0), 7000);
    el.onloadedmetadata = () => {
      const d = el.duration;
      finish(Number.isFinite(d) && d > 0 ? d : 0);
    };
    el.onerror = () => finish(0);
    el.src = url;
  });
}

function copyWithTextarea(text: string): boolean {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Outer shell: loads the project and the media manager, then mounts the editor.
// ---------------------------------------------------------------------------

export function EditorApp() {
  const [initialProject, setInitialProject] = useState<Project | null>(null);
  const [autoSaveOnStart, setAutoSaveOnStart] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [media, setMedia] = useState<AssetManager | null>(null);
  const bootStartedRef = useRef(false);

  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;
    void (async () => {
      try {
        const id = new URLSearchParams(window.location.search).get('id');
        if (id) {
          const record = await getProjectRecord(id);
          if (!record) {
            throw new Error('This project was not found in this browser. Go to Projects and pick one, or start a new edit.');
          }
          const check = validateProject(record.project);
          if (!check.valid || !check.project) {
            throw new Error(check.errors[0]?.message ?? 'The saved project data is not valid.');
          }
          setInitialProject(check.project);
          setAutoSaveOnStart(false);
        } else {
          setInitialProject(createProject({ name: 'Untitled edit', duration: 15 }));
          setAutoSaveOnStart(true);
        }
      } catch (err) {
        setBootError(errorText(err));
      }
    })();
  }, []);

  useEffect(() => {
    const manager = new AssetManager();
    setMedia(manager);
    return () => {
      manager.dispose();
      setMedia((cur) => (cur === manager ? null : cur));
    };
  }, []);

  if (bootError) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <span className="brand-mark">Kine</span>
          <h1>Could not open this edit</h1>
          <p role="alert">{bootError}</p>
          <Link href="/" className="btn btn-primary">
            <ArrowLeft size={16} /> Back to Projects
          </Link>
        </div>
      </div>
    );
  }

  if (!initialProject || !media) {
    return (
      <div className="boot-screen" role="status">
        <LoaderCircle size={26} className="spin" />
        <p>Opening editor…</p>
      </div>
    );
  }

  return <EditorWorkspace initialProject={initialProject} media={media} autoSaveOnStart={autoSaveOnStart} />;
}

// ---------------------------------------------------------------------------
// Inner workspace: all editor state and handlers live here.
// ---------------------------------------------------------------------------

function EditorWorkspace({
  initialProject,
  media,
  autoSaveOnStart,
}: {
  initialProject: Project;
  media: AssetManager;
  autoSaveOnStart: boolean;
}) {
  const [project, setProjectState] = useState<Project>(initialProject);
  const projectRef = useRef(initialProject);

  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(() => topLayerId(initialProject));
  const selectedRef = useRef<string | null>(selectedLayerId);

  const [currentTime, setCurrentTime] = useState(0);
  const timeRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);

  const [loop, setLoop] = useState(true);
  const loopRef = useRef(true);

  const [snapBeats, setSnapBeats] = useState(true);
  const snapBeatsRef = useRef(true);

  const [tab, setTabState] = useState<EditorTab>('edit');
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(false);

  const [activeKeyProperty, setActiveKeyProperty] = useState<string | null>(null);
  const [keyClipboard, setKeyClipboard] = useState<{ label: string; keys: Keyframe[] } | null>(null);
  const keyClipboardRef = useRef<{ label: string; keys: Keyframe[] } | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const [exporting, setExportingState] = useState(false);
  const exportingRef = useRef(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

  const [saveState, setSaveState] = useState<SaveState>(autoSaveOnStart ? 'saving' : 'saved');
  const dirtyRef = useRef(autoSaveOnStart);
  const pendingSaveRef = useRef<Project | null>(autoSaveOnStart ? initialProject : null);
  const saveTimerRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const lastThumbRef = useRef<string | undefined>(undefined);

  const [mediaTick, setMediaTick] = useState(0);
  const [renderTick, setRenderTick] = useState(0);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewShellRef = useRef<HTMLDivElement | null>(null);

  const [nameDraft, setNameDraft] = useState(initialProject.name);
  const [nameFocused, setNameFocused] = useState(false);

  const selectedLayer = useMemo(
    () => project.timeline.find((l) => l.id === selectedLayerId) ?? null,
    [project.timeline, selectedLayerId],
  );
  const keyTime = snapBeats ? snapToNearestBeat(currentTime, project.beats, 0.12) : currentTime;
  const keyTimeRef = useRef(keyTime);
  keyTimeRef.current = keyTime;

  // ------------------------------------------------------------- helpers ---

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToast({ id, message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast((cur) => (cur && cur.id === id ? null : cur));
      },
      tone === 'error' ? 4500 : 2600,
    );
  }, []);

  const applyProject = useCallback((next: Project) => {
    projectRef.current = next;
    dirtyRef.current = true;
    pendingSaveRef.current = next;
    setProjectState(next);
  }, []);

  const run = useCallback(
    (fn: (curr: Project) => Project, okMessage?: string): Project | null => {
      try {
        const next = fn(projectRef.current);
        applyProject(next);
        if (okMessage) notify(okMessage, 'ok');
        return next;
      } catch (err) {
        notify(errorText(err), 'error');
        return null;
      }
    },
    [applyProject, notify],
  );

  const setBusyBoth = useCallback((label: string | null) => {
    busyRef.current = label;
    setBusy(label);
  }, []);

  const setSelected = useCallback((id: string | null) => {
    selectedRef.current = id;
    setSelectedLayerId(id);
  }, []);

  const setTab = useCallback((next: EditorTab) => {
    setTabState(next);
    if (next === 'export') {
      playingRef.current = false;
      setPlaying(false);
    }
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // Ignore scroll errors.
    }
  }, []);

  const showToast = useCallback((message: string) => notify(message, 'info'), [notify]);

  // ------------------------------------------------------------- effects ---

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!nameFocused) setNameDraft(project.name);
  }, [project.name, nameFocused]);

  // Media element ownership follows the timeline.
  useEffect(() => {
    media.syncProject(project);
  }, [media, project]);

  useEffect(() => {
    const handler = () => setMediaTick((t) => t + 1);
    media.onChange = handler;
    return () => {
      if (media.onChange === handler) media.onChange = undefined;
    };
  }, [media]);

  // Preview renderer on the 540x960 preview canvas.
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const instance = new Renderer(canvas, {
      width: PREVIEW_WIDTH,
      height: PREVIEW_HEIGHT,
      media,
      onNeedsRender: () => setRenderTick((t) => t + 1),
    });
    setRenderer(instance);
    return () => {
      setRenderer((cur) => (cur === instance ? null : cur));
    };
  }, [media]);

  // Keep the preview renderer output dimensions matching the project aspect ratio.
  useEffect(() => {
    if (!renderer) return;
    const { width, height } = previewDimensions(project.canvas.width, project.canvas.height);
    renderer.resize(width, height);
  }, [renderer, project.canvas.width, project.canvas.height]);

  // Draw the current frame. Skip while export uses the same media elements.
  useEffect(() => {
    if (!renderer || exporting) return;
    try {
      renderer.render(project, currentTime, { playing });
      setPreviewError((prev) => (prev ? null : prev));
    } catch (err) {
      setPreviewError(errorText(err));
    }
  }, [renderer, project, currentTime, playing, mediaTick, renderTick, exporting]);

  // Playback clock.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (!playingRef.current) return;
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const dur = projectRef.current.canvas.duration;
      let next = timeRef.current + dt;
      if (next >= dur) {
        if (loopRef.current) {
          next = dur > 0 ? next % dur : 0;
        } else {
          timeRef.current = dur;
          setCurrentTime(dur);
          playingRef.current = false;
          setPlaying(false);
          return;
        }
      }
      timeRef.current = next;
      setCurrentTime(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Fullscreen preview shell.
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && fullscreenRef.current) {
        fullscreenRef.current = false;
        setFullscreen(false);
        document.body.classList.remove('kine-fullscreen-open');
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.body.classList.remove('kine-fullscreen-open');
      if (fullscreenRef.current) {
        fullscreenRef.current = false;
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  // ------------------------------------------------------------ autosave ---

  const captureThumb = useCallback((): string | undefined => {
    const canvas = previewCanvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return undefined;
    try {
      const off = document.createElement('canvas');
      off.width = 180;
      off.height = 320;
      const ctx = off.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(canvas, 0, 0, off.width, off.height);
      const data = off.toDataURL('image/jpeg', 0.72);
      return data.length > 100 ? data : undefined;
    } catch {
      // A cross-origin clip can taint the canvas. Keep the old thumbnail.
      return undefined;
    }
  }, []);

  const flushSave = useCallback(async () => {
    const target = pendingSaveRef.current;
    if (!target) return;
    pendingSaveRef.current = null;
    const seq = saveSeqRef.current + 1;
    saveSeqRef.current = seq;
    if (mountedRef.current) setSaveState('saving');
    const thumb = captureThumb();
    try {
      await saveProjectRecord(target, thumb ?? lastThumbRef.current ?? undefined);
      if (thumb) lastThumbRef.current = thumb;
      if (seq === saveSeqRef.current && !pendingSaveRef.current) {
        dirtyRef.current = false;
        if (mountedRef.current) setSaveState('saved');
      }
    } catch {
      if (!pendingSaveRef.current) pendingSaveRef.current = target;
      if (mountedRef.current) setSaveState('error');
    }
  }, [captureThumb]);

  useEffect(() => {
    if (!dirtyRef.current) return;
    pendingSaveRef.current = project;
    setSaveState('saving');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void flushSave();
    }, 900);
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [project, flushSave]);

  useEffect(() => {
    const onPageHide = () => {
      if (pendingSaveRef.current) void flushSave();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && pendingSaveRef.current) void flushSave();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      if (pendingSaveRef.current) void flushSave();
    };
  }, [flushSave]);

  // ------------------------------------------------------------ transport ---

  const onSeek = useCallback((time: number) => {
    const dur = projectRef.current.canvas.duration;
    const next = clamp(time, 0, dur);
    timeRef.current = next;
    playingRef.current = false;
    setPlaying(false);
    setCurrentTime(next);
  }, []);

  const onTogglePlay = useCallback(() => {
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      return;
    }
    if (exportingRef.current || busyRef.current) return;
    const dur = projectRef.current.canvas.duration;
    if (timeRef.current >= dur - 0.02) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    playingRef.current = true;
    setPlaying(true);
  }, []);

  const onSetPlaying = useCallback((next: boolean) => {
    if (next && (exportingRef.current || busyRef.current)) return;
    playingRef.current = next;
    setPlaying(next);
  }, []);

  const onToggleLoop = useCallback(() => {
    const next = !loopRef.current;
    loopRef.current = next;
    setLoop(next);
  }, []);

  const onToggleSnap = useCallback(() => {
    const next = !snapBeatsRef.current;
    snapBeatsRef.current = next;
    setSnapBeats(next);
  }, []);

  const onSetActiveKeyProperty = useCallback((property: string | null) => {
    setActiveKeyProperty(property);
  }, []);

  const onSetExporting = useCallback((next: boolean) => {
    exportingRef.current = next;
    setExportingState(next);
    if (next) {
      playingRef.current = false;
      setPlaying(false);
    }
  }, []);

  const onToggleFullscreen = useCallback(() => {
    const shell = previewShellRef.current;
    if (fullscreenRef.current) {
      fullscreenRef.current = false;
      setFullscreen(false);
      document.body.classList.remove('kine-fullscreen-open');
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (!shell) return;
    fullscreenRef.current = true;
    setFullscreen(true);
    document.body.classList.add('kine-fullscreen-open');
    try {
      const result = shell.requestFullscreen?.();
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    } catch {
      // CSS still shows the full-screen overlay.
    }
  }, []);

  // ------------------------------------------------------------ layer edits ---

  const requireUnlocked = useCallback((layerId: string): Layer => {
    const layer = projectRef.current.timeline.find((l) => l.id === layerId);
    if (!layer) throw new Error('Layer was not found.');
    if (layer.locked) throw new Error('Layer is locked. Open Edit and unlock it first.');
    return layer;
  }, []);

  const onSelectLayer = useCallback((id: string | null) => {
    setSelected(id);
    if (id) {
      const layer = projectRef.current.timeline.find((l) => l.id === id);
      if (!layer) setActiveKeyProperty(null);
    } else {
      setActiveKeyProperty(null);
    }
  }, [setSelected]);

  const onSetField = useCallback(
    (layerId: string, property: string, value: KeyframeValue) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer) {
        notify('Layer was not found.', 'error');
        return;
      }
      const free = property === 'locked' || property === 'visible' || property === 'name';
      if (layer.locked && !free) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      if (property === 'locked' || property === 'visible') {
        if (typeof value !== 'boolean') return;
        run((curr) => updateLayer(curr, layerId, { [property]: value }));
        return;
      }
      if (property === 'name') {
        const name = String(value).trim().slice(0, 80);
        if (!name) return;
        run((curr) => updateLayer(curr, layerId, { name }));
        return;
      }
      if (property === 'start' || property === 'end') {
        if (typeof value !== 'number' || !Number.isFinite(value)) return;
        const dur = projectRef.current.canvas.duration;
        const start = property === 'start' ? clamp(value, 0, Math.max(0, dur - MIN)) : layer.start;
        const end = property === 'end' ? clamp(value, Math.min(dur, layer.start + MIN), dur) : layer.end;
        run((curr) => updateLayer(curr, layerId, { start: r3(start), end: r3(end) }));
        return;
      }
      run((curr) => setLayerPropAt(curr, layerId, property, value, keyTimeRef.current));
    },
    [notify, run],
  );

  const onToggleKey = useCallback(
    (layerId: string, property: string) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer) return;
      if (layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      if (!describeKeyframeTarget(layer, property)) {
        notify('This value cannot be keyed.', 'error');
        return;
      }
      const time = keyTimeRef.current;
      const existing = findKeyframeAt(layer.keyframes[property], time, 0.035);
      if (existing) {
        run(
          (curr) => removeKeyframe(curr, { layerId, property, time: existing.time }).project,
          `Removed key at ${existing.time.toFixed(2)}s.`,
        );
        return;
      }
      try {
        const value = valueAtTarget(layer, property, time);
        const next = addKeyframe(projectRef.current, { layerId, property, time, value, easing: 'easeInOut' }).project;
        applyProject(next);
        setActiveKeyProperty(property);
        notify(`Added key at ${time.toFixed(2)}s.`, 'ok');
      } catch (err) {
        notify(errorText(err), 'error');
      }
    },
    [applyProject, notify, run],
  );

  const onSetEasing = useCallback(
    (layerId: string, property: string, time: number, easing: Easing) => {
      run((curr) => setEasing(curr, { layerId, property, time, easing }));
    },
    [run],
  );

  const onCopyKeys = useCallback(
    (layerId: string, property: string) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      const list = layer?.keyframes[property];
      if (!layer || !list || list.length === 0) {
        notify('No keyframes to copy.', 'info');
        return;
      }
      const label = describeKeyframeTarget(layer, property)?.label ?? property;
      const clip = { label, keys: list.map((kf) => ({ ...kf, ...(kf.easing ? { easing: kf.easing } : {}) })) };
      keyClipboardRef.current = clip;
      setKeyClipboard(clip);
      notify(`Copied ${clip.keys.length} key${clip.keys.length === 1 ? '' : 's'} from ${label}.`, 'ok');
    },
    [notify],
  );

  const onPasteKeys = useCallback(
    (layerId: string, property: string) => {
      const clip = keyClipboardRef.current;
      if (!clip) {
        notify('Copy keyframes first.', 'info');
        return;
      }
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer) return;
      if (layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      if (!describeKeyframeTarget(layer, property)) {
        notify('This value cannot be keyed.', 'error');
        return;
      }
      const dur = projectRef.current.canvas.duration;
      const offset = keyTimeRef.current - clip.keys[0].time;
      let next = projectRef.current;
      let added = 0;
      for (const kf of clip.keys) {
        const time = r3(clamp(kf.time + offset, 0, dur));
        try {
          next = addKeyframe(next, {
            layerId,
            property,
            time,
            value: kf.value,
            ...(kf.easing ? { easing: kf.easing } : {}),
          }).project;
          added += 1;
        } catch {
          // Skip a key that does not fit this property.
        }
      }
      if (added === 0) {
        notify('These keyframes do not fit this property.', 'error');
        return;
      }
      applyProject(next);
      setActiveKeyProperty(property);
      notify(`Pasted ${added} key${added === 1 ? '' : 's'}.`, 'ok');
    },
    [applyProject, notify],
  );

  const onSetEffectParam = useCallback(
    (layerId: string, effectId: string, param: string, value: KeyframeValue) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer) return;
      if (layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      const fx = layer.effects.find((e) => e.id === effectId);
      const def = fx ? EFFECT_MAP[fx.name] : undefined;
      const pdef = def?.params.find((p) => p.key === param);
      const canKey = Boolean(pdef?.keyframable);
      const result = run((curr) =>
        setEffectParam(curr, {
          layerId,
          effectId,
          param,
          value,
          ...(canKey ? { time: keyTimeRef.current } : {}),
        }),
      );
      if (result && canKey) setActiveKeyProperty(`effect.${effectId}.${param}`);
    },
    [notify, run],
  );

  const onAddEffect = useCallback(
    (layerId: string, effectName: string) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (layer?.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      const result = run(
        (curr) => addEffect(curr, { layerId, effect: effectName }).project,
        `Added ${EFFECT_MAP[effectName]?.label ?? effectName}.`,
      );
      if (result) setActiveKeyProperty(null);
    },
    [notify, run],
  );

  const onRemoveEffect = useCallback(
    (layerId: string, effectId: string) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (layer?.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      const result = run((curr) => removeEffect(curr, { layerId, effectId }), 'Effect removed.');
      if (result) {
        setActiveKeyProperty((cur) => (cur && cur.startsWith(`effect.${effectId}.`) ? null : cur));
      }
    },
    [notify, run],
  );

  const onToggleEffectEnabled = useCallback(
    (layerId: string, effectId: string) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (layer?.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      run((curr) =>
        mutateLayer(curr, layerId, (l) => ({
          ...l,
          effects: l.effects.map((fx) => (fx.id === effectId ? { ...fx, enabled: !fx.enabled } : fx)),
        })),
      );
    },
    [notify, run],
  );

  const onApplyPreset = useCallback(
    (presetId: string) => {
      const info = PRESET_MAP[presetId];
      if (!info) {
        notify(`Unknown preset "${presetId}".`, 'error');
        return;
      }
      const curr = projectRef.current;
      const selected = selectedRef.current ? curr.timeline.find((l) => l.id === selectedRef.current) ?? null : null;
      let layerId: string | undefined;
      if (info.kind !== 'overlay' && selected && (!info.layerTypes || info.layerTypes.includes(selected.type))) {
        layerId = selected.id;
      }
      const start = info.kind === 'overlay' ? timeRef.current : undefined;
      try {
        const result = applyPreset({ project: curr, preset: presetId, layerId, start });
        applyProject(result.project);
        if (result.layerId) {
          if (result.layerId !== selectedRef.current) setActiveKeyProperty(null);
          setSelected(result.layerId);
        }
        notify(`Applied ${info.name}.`, 'ok');
      } catch (err) {
        notify(errorText(err), 'error');
      }
    },
    [applyProject, notify, setSelected],
  );

  const onLayerAction = useCallback(
    (action: LayerAction) => {
      const curr = projectRef.current;
      const id = selectedRef.current;
      if (!id) return;
      const layer = curr.timeline.find((l) => l.id === id);
      if (!layer) return;
      const lockedBlocked = action !== 'duplicate' && action !== 'up' && action !== 'down';
      if (lockedBlocked && layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      try {
        if (action === 'duplicate') {
          const result = duplicateLayer(curr, id);
          applyProject(result.project);
          setSelected(result.layer.id);
          setActiveKeyProperty(null);
          notify(`Copied ${layer.name}.`, 'ok');
          return;
        }
        if (action === 'delete') {
          const next = removeLayer(curr, id);
          applyProject(next);
          setSelected(topLayerId(next));
          setActiveKeyProperty(null);
          notify(`Deleted ${layer.name}.`, 'ok');
          return;
        }
        if (action === 'split') {
          const result = splitLayerAt(curr, id, timeRef.current);
          applyProject(result.project);
          setSelected(result.right.id);
          setActiveKeyProperty(null);
          notify(`Split ${layer.name} at ${r3(timeRef.current).toFixed(2)}s.`, 'ok');
          return;
        }
        if (action === 'up' || action === 'down') {
          applyProject(reorderLayer(curr, id, action));
          return;
        }
      } catch (err) {
        notify(errorText(err), 'error');
      }
    },
    [applyProject, notify, setSelected],
  );

  const onTimingChange = useCallback(
    (layerId: string, start: number, end: number) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer) return;
      if (layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      const dur = projectRef.current.canvas.duration;
      const nextStart = clamp(start, 0, Math.max(0, dur - MIN));
      const nextEnd = clamp(end, nextStart + MIN, dur);
      run((curr) => updateLayer(curr, layerId, { start: r3(nextStart), end: r3(nextEnd) }));
    },
    [notify, run],
  );

  const onTrimLayer = useCallback(
    (layerId: string, patch: { start?: number; end?: number; trimStart?: number }) => {
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer) return;
      if (layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      const dur = projectRef.current.canvas.duration;
      const nextStart = clamp(patch.start ?? layer.start, 0, Math.max(0, dur - MIN));
      const nextEnd = clamp(patch.end ?? layer.end, nextStart + MIN, dur);
      const nextTrim = clamp(patch.trimStart ?? layer.trimStart ?? 0, 0, 7200);
      run((curr) => updateLayer(curr, layerId, { start: r3(nextStart), end: r3(nextEnd), trimStart: r3(nextTrim) }));
    },
    [notify, run],
  );

  const onAddLayer = useCallback(
    (type: 'text' | 'shape' | 'solid' | 'audio') => {
      if (busyRef.current) return;
      const curr = projectRef.current;
      const dur = curr.canvas.duration;
      const start = r3(clamp(timeRef.current, 0, Math.max(0, dur - 0.5)));
      try {
        const result = addLayer(curr, { type, start });
        applyProject(result.project);
        setSelected(result.layer.id);
        setActiveKeyProperty(null);
        notify(`Added ${result.layer.name}.`, 'ok');
        if (type !== 'audio') setTab('edit');
      } catch (err) {
        notify(errorText(err), 'error');
      }
    },
    [applyProject, notify, setSelected, setTab],
  );

  const onSetCanvasAspect = useCallback(
    (presetId: string) => {
      run((curr) => setCanvasAspect(curr, presetId), `Switched to ${presetId} layout.`);
    },
    [run],
  );

  const onImportFile = useCallback(
    async (file: File, kind: 'video' | 'image' | 'audio', replaceLayerId?: string) => {
      if (busyRef.current) return;
      const limitMb = kind === 'video' ? LIMITS.maxVideoMb : kind === 'image' ? LIMITS.maxImageMb : LIMITS.maxAudioMb;
      if (file.size > limitMb * 1024 * 1024) {
        notify(`This file is too big. The limit is ${limitMb} MB for ${kind}.`, 'error');
        return;
      }
      if (file.type && !file.type.startsWith(`${kind}/`)) {
        const what = kind === 'video' ? 'a video file' : kind === 'image' ? 'an image file' : 'an audio file';
        notify(`Pick ${what}. "${file.name}" is ${file.type}.`, 'error');
        return;
      }
      const label = kind === 'video' ? 'Saving video…' : kind === 'image' ? 'Saving image…' : 'Saving music…';
      setBusyBoth(label);
      try {
        const record = await saveAssetBlob(file, file.name, file.type || `${kind}/*`, file.size);
        const src = `asset:${record.id}`;
        const probed = kind === 'image' ? 0 : await probeDuration(file);

        const curr = projectRef.current;
        const duration = curr.canvas.duration;
        let next: Project;
        let touchedId: string | null = null;
        let summary = '';

        if (replaceLayerId) {
          const target = curr.timeline.find((l) => l.id === replaceLayerId);
          if (!target) throw new Error('The layer to replace was not found.');
          if (target.type !== kind) throw new Error(`This layer needs ${kind}, not ${target.type}.`);
          next = updateLayer(curr, target.id, { src, trimStart: 0 });
          touchedId = target.id;
          summary = `Replaced the file for ${target.name}.`;
        } else {
          const empties = curr.timeline.filter((l) => l.type === kind && !l.src && !l.locked);
          if (empties.length > 0) {
            next = curr;
            for (const layer of empties) {
              next = updateLayer(next, layer.id, { src, trimStart: 0 });
            }
            const wanted = selectedRef.current;
            touchedId = wanted && empties.some((l) => l.id === wanted) ? wanted : empties[empties.length - 1].id;
            summary = `Filled ${empties.length} empty ${kind} layer${empties.length === 1 ? '' : 's'} with ${file.name}.`;
          } else {
            const start = clamp(timeRef.current, 0, Math.max(0, duration - MIN));
            let length: number;
            if (kind === 'image') {
              length = clamp(3, MIN, Math.max(MIN, duration - start));
            } else {
              const wanted = probed > 0 ? probed : duration - start;
              length = clamp(wanted, MIN, Math.max(MIN, duration - start));
            }
            const end = r3(Math.min(duration, start + length));
            const name = kind === 'video' ? 'Video clip' : kind === 'image' ? 'Image' : 'Music';
            const result = addLayer(curr, { type: kind, name, start: r3(start), end, src, trimStart: 0 });
            next = result.project;
            touchedId = result.layer.id;
            summary = `Added ${result.layer.name} from ${file.name}.`;
          }
        }

        applyProject(next);
        if (touchedId) setSelected(touchedId);
        setActiveKeyProperty(null);
        notify(summary, 'ok');

        if (kind === 'audio' && next.beats.length === 0 && touchedId) {
          const audioLayer = next.timeline.find((l) => l.id === touchedId);
          if (audioLayer) {
            const detection = await media.analyzeBeats(audioLayer).catch(() => null);
            if (detection && detection.beats.length > 0) {
              const dur = projectRef.current.canvas.duration;
              const beats = detection.beats.filter((t) => t >= 0 && t <= dur).map((t) => r3(t));
              if (beats.length > 0) {
                run(
                  (latest) => addBeatMarkers(latest, { times: beats, replace: false }),
                  detection.fallback
                    ? `Placed ${beats.length} simple beat markers. Tap Snap keys in the timeline.`
                    : `Found ${beats.length} beats. Tap Snap keys in the timeline.`,
                );
              }
            }
          }
        }
      } catch (err) {
        notify(errorText(err), 'error');
      } finally {
        setBusyBoth(null);
      }
    },
    [applyProject, media, notify, run, setBusyBoth, setSelected],
  );

  const onFindBeats = useCallback(
    async (layerId: string) => {
      if (busyRef.current) return;
      const layer = projectRef.current.timeline.find((l) => l.id === layerId);
      if (!layer || layer.type !== 'audio') {
        notify('Pick an audio layer first.', 'error');
        return;
      }
      if (layer.locked) {
        notify('Layer is locked. Open Edit and unlock it first.', 'error');
        return;
      }
      if (!layer.src) {
        notify('Pick a music file first.', 'error');
        return;
      }
      setBusyBoth('Listening for beats…');
      try {
        const detection = await media.analyzeBeats(layer);
        if (!detection) throw new Error('Could not read this audio file in the browser.');
        const dur = projectRef.current.canvas.duration;
        const beats = detection.beats.filter((t) => t >= 0 && t <= dur).map((t) => r3(t));
        if (beats.length === 0) throw new Error('No beats were found in this audio file.');
        const next = addBeatMarkers(projectRef.current, { times: beats, replace: true });
        applyProject(next);
        notify(
          detection.fallback
            ? `Placed ${beats.length} simple beat markers (about ${Math.round(detection.bpm)} BPM).`
            : `Found ${beats.length} beats (about ${Math.round(detection.bpm)} BPM).`,
          'ok',
        );
      } catch (err) {
        notify(errorText(err), 'error');
      } finally {
        setBusyBoth(null);
      }
    },
    [applyProject, media, notify, setBusyBoth],
  );

  const onCopyForClaude = useCallback(async () => {
    const text = JSON.stringify(projectRef.current);
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = copyWithTextarea(text);
    if (ok) {
      notify(`Copied project JSON (${Math.max(1, Math.ceil(text.length / 1024))} KB). Paste it in Claude chat.`, 'ok');
    } else {
      notify('Copy failed. Use Export → Save JSON instead.', 'error');
    }
  }, [notify]);

  const onImportProjectJson = useCallback(
    async (file: File) => {
      if (busyRef.current) return;
      setBusyBoth('Reading project…');
      try {
        if (file.size > 8 * 1024 * 1024) throw new Error('This JSON file is too big (over 8 MB).');
        const text = await file.text();
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          throw new Error('This file is not JSON. Pick a saved .kine.json project file.');
        }
        const check = validateProject(raw);
        if (!check.valid || !check.project) {
          const first = check.errors[0];
          throw new Error(first ? `${first.path}: ${first.message}` : 'This project file is not valid.');
        }
        let incoming = check.project;
        if (incoming.id !== projectRef.current.id) {
          const existing = await getProjectRecord(incoming.id).catch(() => undefined);
          if (existing) incoming = { ...incoming, id: uid('prj') };
        }
        applyProject(incoming);
        setSelected(topLayerId(incoming));
        setActiveKeyProperty(null);
        timeRef.current = 0;
        setCurrentTime(0);
        playingRef.current = false;
        setPlaying(false);
        keyClipboardRef.current = null;
        setKeyClipboard(null);
        setTabState('edit');
        const missing = incoming.timeline.filter((l) => l.src?.startsWith('asset:')).length;
        notify(
          missing > 0
            ? `Loaded "${incoming.name}". ${missing} phone media file${missing === 1 ? ' is' : 's are'} not in the JSON: pick ${missing === 1 ? 'it' : 'them'} again in Media.`
            : `Loaded "${incoming.name}".`,
          'ok',
        );
      } catch (err) {
        notify(errorText(err), 'error');
      } finally {
        setBusyBoth(null);
      }
    },
    [applyProject, notify, setBusyBoth, setSelected],
  );

  const onGestureTransform = useCallback(
    (updates: { x?: number; y?: number; scale?: number; rotation?: number }) => {
      const curr = projectRef.current;
      const id = selectedRef.current;
      if (!id) return;
      const layer = curr.timeline.find((l) => l.id === id);
      if (!layer || layer.locked || !layer.visible) return;
      const time = keyTimeRef.current;
      let next = curr;
      try {
        for (const key of ['x', 'y', 'scale', 'rotation'] as const) {
          const value = updates[key];
          if (value === undefined || !Number.isFinite(value)) continue;
          next = setLayerPropAt(next, id, key, r3(value), time);
        }
        if (next !== curr) applyProject(next);
      } catch (err) {
        notify(errorText(err), 'error');
      }
    },
    [applyProject, notify],
  );

  const commitName = useCallback(() => {
    setNameFocused(false);
    const next = nameDraft.trim().slice(0, 80);
    if (!next) {
      setNameDraft(projectRef.current.name);
      return;
    }
    if (next !== projectRef.current.name) {
      run((curr) => commitProject({ ...curr, name: next }));
    }
  }, [nameDraft, run]);

  // --------------------------------------------------------------- context ---

  const contextValue: EditorContextValue = {
    project,
    selectedLayer,
    selectedLayerId,
    currentTime,
    keyTime,
    playing,
    loop,
    snapBeats,
    fullscreen,
    activeKeyProperty,
    keyClipboardLabel: keyClipboard?.label ?? null,
    busy,
    exporting,
    media,
    previewCanvasRef,
    previewShellRef,
    setTab,
    showToast,
    onSeek,
    onTogglePlay,
    onSetPlaying,
    onToggleLoop,
    onToggleSnap,
    onToggleFullscreen,
    onSetExporting,
    onSetActiveKeyProperty,
    onSelectLayer,
    onSetField,
    onToggleKey,
    onSetEasing,
    onCopyKeys,
    onPasteKeys,
    onSetEffectParam,
    onAddEffect,
    onRemoveEffect,
    onToggleEffectEnabled,
    onApplyPreset,
    onLayerAction,
    onTimingChange,
    onTrimLayer,
    onAddLayer: (type) => {
      void onAddLayer(type);
    },
    onSetCanvasAspect: (presetId) => {
      void onSetCanvasAspect(presetId);
    },
    onImportFile: (file, kind, replaceLayerId) => {
      void onImportFile(file, kind, replaceLayerId);
    },
    onFindBeats: (layerId) => {
      void onFindBeats(layerId);
    },
    onCopyForClaude: () => {
      void onCopyForClaude();
    },
    onImportProjectJson: (file) => {
      void onImportProjectJson(file);
    },
    onGestureTransform,
  };

  const saveLabel = saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Not saved';
  const tabs: { id: EditorTab; label: string; icon: React.ReactNode }[] = [
    { id: 'edit', label: 'Edit', icon: <SlidersHorizontal size={19} /> },
    { id: 'media', label: 'Media', icon: <FolderOpen size={19} /> },
    { id: 'fx', label: 'FX', icon: <Sparkles size={19} /> },
    { id: 'export', label: 'Export', icon: <Clapperboard size={19} /> },
  ];

  return (
    <EditorContext.Provider value={contextValue}>
      <div className="editor-shell">
        <header className="topbar">
          <Link href="/" className="icon-btn topbar-back" aria-label="Back to projects" title="Back to projects">
            <ArrowLeft size={19} />
          </Link>
          <div className="topbar-title">
            <span className="brand-mini">Kine</span>
            <input
              className="project-name-input"
              type="text"
              value={nameDraft}
              maxLength={80}
              aria-label="Project name"
              onFocus={() => setNameFocused(true)}
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  setNameDraft(project.name);
                  setNameFocused(false);
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
          <div className="topbar-meta">
            <span className={`save-pill save-${saveState}`} role="status" aria-live="polite">
              {saveState === 'saving' ? <LoaderCircle size={11} className="spin" /> : null}
              {saveLabel}
            </span>
            <span className="chip chip-ratio">
              {aspectRatioLabel(project.canvas.width, project.canvas.height)} · {project.canvas.width}×{project.canvas.height}
            </span>
          </div>
        </header>

        <main className="editor-main">
          {previewError ? (
            <div className="error-card preview-error" role="alert">
              <div>
                <strong>Preview problem</strong>
                <p>{previewError}</p>
              </div>
            </div>
          ) : null}

          <PreviewStage />
          <Timeline />

          <div className="panel-stack">
            <div hidden={tab !== 'edit'}>
              <EditPanel />
            </div>
            <div hidden={tab !== 'media'}>
              <MediaPanel />
            </div>
            <div hidden={tab !== 'fx'}>
              <FxPanel />
            </div>
            <div hidden={tab !== 'export'}>
              <ExportPanel />
            </div>
          </div>
        </main>

        <nav className="tabbar" aria-label="Editor sections">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`tab-btn ${tab === item.id ? 'is-active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {toast ? (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
            {toast.message}
          </div>
        ) : null}
      </div>
    </EditorContext.Provider>
  );
}
