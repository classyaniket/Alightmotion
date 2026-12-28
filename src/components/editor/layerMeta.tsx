'use client';

import { Film, Image as ImageIcon, Music, Shapes, Square, Type } from 'lucide-react';
import type { LayerType } from '@/engine/schema';

export const LAYER_TYPE_LABEL: Record<LayerType, string> = {
  video: 'Video',
  image: 'Image',
  text: 'Text',
  shape: 'Shape',
  solid: 'Solid',
  audio: 'Audio',
  adjustment: 'Adjustment',
};

export const LAYER_TYPE_COLOR: Record<LayerType, string> = {
  video: 'var(--cyan)',
  image: 'var(--violet)',
  text: 'var(--lime)',
  shape: 'var(--pink)',
  solid: 'var(--amber)',
  audio: 'var(--mint)',
  adjustment: 'var(--blue)',
};

export function LayerTypeIcon({ type, size = 16 }: { type: LayerType; size?: number }) {
  if (type === 'video') return <Film size={size} aria-hidden />;
  if (type === 'image') return <ImageIcon size={size} aria-hidden />;
  if (type === 'text') return <Type size={size} aria-hidden />;
  if (type === 'shape') return <Shapes size={size} aria-hidden />;
  if (type === 'solid') return <Square size={size} aria-hidden />;
  if (type === 'adjustment') return <Square size={size} aria-hidden />;
  return <Music size={size} aria-hidden />;
}

export function isVisualType(type: LayerType): boolean {
  return type !== 'audio';
}

export function describeSrc(src: string | undefined): string {
  if (!src) return 'No file yet';
  if (src.startsWith('asset:')) return 'Phone file, kept on this device';
  if (/^https?:\/\//i.test(src)) {
    try {
      return new URL(src).host;
    } catch {
      return 'Remote URL';
    }
  }
  return 'App file';
}
