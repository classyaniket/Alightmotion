'use client';

import { createContext, useContext } from 'react';
import type { Easing, KeyframeValue, Layer, Project } from '@/engine/schema';
import type { AssetManager } from '@/lib/media';

export type EditorTab = 'edit' | 'media' | 'fx' | 'export';
export type LayerAction = 'duplicate' | 'delete' | 'split' | 'up' | 'down';

export interface EditorContextValue {
  project: Project;
  selectedLayer: Layer | null;
  selectedLayerId: string | null;
  currentTime: number;
  /** Current playhead moved to the nearest beat when snap is on. Use this for new keyframes. */
  keyTime: number;
  playing: boolean;
  loop: boolean;
  snapBeats: boolean;
  fullscreen: boolean;
  activeKeyProperty: string | null;
  keyClipboardLabel: string | null;
  busy: string | null;
  exporting: boolean;
  media: AssetManager;
  previewCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  previewShellRef: React.RefObject<HTMLDivElement | null>;
  setTab: (tab: EditorTab) => void;
  showToast: (message: string) => void;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onSetPlaying: (playing: boolean) => void;
  onToggleLoop: () => void;
  onToggleSnap: () => void;
  onToggleFullscreen: () => void;
  onSetExporting: (exporting: boolean) => void;
  onSetActiveKeyProperty: (property: string | null) => void;
  onSelectLayer: (id: string | null) => void;
  onSetField: (layerId: string, property: string, value: KeyframeValue) => void;
  onToggleKey: (layerId: string, property: string) => void;
  onSetEasing: (layerId: string, property: string, time: number, easing: Easing) => void;
  onCopyKeys: (layerId: string, property: string) => void;
  onPasteKeys: (layerId: string, property: string) => void;
  onSetEffectParam: (layerId: string, effectId: string, param: string, value: KeyframeValue) => void;
  onAddEffect: (layerId: string, effectName: string) => void;
  onRemoveEffect: (layerId: string, effectId: string) => void;
  onToggleEffectEnabled: (layerId: string, effectId: string) => void;
  onApplyPreset: (presetId: string) => void;
  onLayerAction: (action: LayerAction) => void;
  onTimingChange: (layerId: string, start: number, end: number) => void;
  onTrimLayer: (layerId: string, patch: { start?: number; end?: number; trimStart?: number }) => void;
  onAddLayer: (type: 'text' | 'shape' | 'solid' | 'audio') => void;
  onSetCanvasAspect: (presetId: string) => void;
  onImportFile: (file: File, kind: 'video' | 'image' | 'audio', replaceLayerId?: string) => void;
  onFindBeats: (layerId: string) => void;
  onCopyForClaude: () => void;
  onImportProjectJson: (file: File) => void;
  onGestureTransform: (updates: { x?: number; y?: number; scale?: number; rotation?: number }) => void;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const value = useContext(EditorContext);
  if (!value) throw new Error('useEditor must be used inside EditorApp.');
  return value;
}
