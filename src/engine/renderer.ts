import { fillRectWithCss, parseColor, resolveCanvasFill } from './color';
import {
  audioGainAt,
  effectiveSpeedAt,
  evaluateEffectsAt,
  fxNumber,
  fxString,
  layerDuration,
  mediaTimeAt,
  type EvaluatedEffect,
} from './evaluate';
import { layerAnchorAt, layerNumberAt } from './keyframes';
import {
  PIXEL_EFFECT_NAMES,
  chromaKey,
  glitch,
  mirror,
  pixelate,
  rgbSplit,
  ripple,
  vignette,
  type PixelCtx,
} from './pixels';
import { TYPE_DEFAULTS } from './registry';
import type { Layer, Project } from './schema';
import { clamp, lerp, smoothNoise, smoothstep } from './utils';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export interface RenderMedia {
  getVideo(layer: Layer): HTMLVideoElement | null;
  getImage(layer: Layer): HTMLImageElement | null;
  getAudio(layer: Layer): HTMLAudioElement | null;
}

export interface RendererOptions {
  width: number;
  height: number;
  media: RenderMedia;
  /** Called when a paused video finishes a seek, so the host can draw again. */
  onNeedsRender?: () => void;
}

interface EchoParams {
  count: number;
  delay: number;
  decay: number;
  offsetX: number;
  offsetY: number;
}

interface DrawState {
  time: number;
  localTime: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  rotation: number;
  opacity: number;
  anchor: [number, number];
  zoom: number;
  shakeX: number;
  shakeY: number;
  rotShake: number;
  mediaTime: number;
  effects: EvaluatedEffect[];
  echo: EchoParams[];
}

interface TextBox {
  font: string;
  fontSize: number;
  lineHeightPx: number;
  lines: string[];
  lineWidths: number[];
  baseW: number;
  baseH: number;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr <= 0.001) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function popInfo(state: DrawState): { skip: boolean; scale: number; alpha: number } {
  const fx = state.effects.find((e) => e.enabled && e.name === 'text_pop_in');
  if (!fx) return { skip: false, scale: 1, alpha: 1 };
  const elapsed = state.localTime - fxNumber(fx, 'delay', 0);
  if (elapsed <= 0) return { skip: true, scale: 0, alpha: 0 };
  const dur = Math.max(0.01, fxNumber(fx, 'duration', 0.45));
  const p = clamp(elapsed / dur, 0, 1);
  const c1 = fxNumber(fx, 'overshoot', 1.7);
  const c3 = c1 + 1;
  const eased = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  return { skip: false, scale: 0.25 + 0.75 * eased, alpha: clamp(p / 0.35, 0, 1) };
}

function waitForEvent(target: EventTarget, events: string[], timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const e of events) target.removeEventListener(e, onEvent);
      resolve(ok);
    };
    const onEvent = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    for (const e of events) target.addEventListener(e, onEvent, { once: true });
  });
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly media: RenderMedia;
  private mainCtx: CanvasRenderingContext2D;
  private layerCanvas: HTMLCanvasElement;
  private layerCtx: CanvasRenderingContext2D;
  private tmpCanvas: HTMLCanvasElement;
  private tmpCtx: CanvasRenderingContext2D;
  private glowCanvas: HTMLCanvasElement;
  private glowCtx: CanvasRenderingContext2D;
  private outW: number;
  private outH: number;
  private scale = 0.5;
  private onNeedsRender?: () => void;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions) {
    this.canvas = canvas;
    this.outW = Math.max(2, Math.round(options.width));
    this.outH = Math.max(2, Math.round(options.height));
    canvas.width = this.outW;
    canvas.height = this.outH;
    this.media = options.media;
    this.onNeedsRender = options.onNeedsRender;
    const main = canvas.getContext('2d', { alpha: false });
    if (!main) throw new Error('Canvas 2D is not available in this browser.');
    this.mainCtx = main;

    this.layerCanvas = document.createElement('canvas');
    this.layerCanvas.width = this.outW;
    this.layerCanvas.height = this.outH;
    this.layerCtx = this.makeCtx(this.layerCanvas, true);
    this.tmpCanvas = document.createElement('canvas');
    this.tmpCanvas.width = this.outW;
    this.tmpCanvas.height = this.outH;
    this.tmpCtx = this.makeCtx(this.tmpCanvas, true);
    this.glowCanvas = document.createElement('canvas');
    this.glowCanvas.width = this.outW;
    this.glowCanvas.height = this.outH;
    this.glowCtx = this.makeCtx(this.glowCanvas, true);
  }

  private makeCtx(canvas: HTMLCanvasElement, alpha: boolean): CanvasRenderingContext2D {
    const ctx = canvas.getContext('2d', { alpha, willReadFrequently: false });
    if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
    return ctx;
  }

  resize(width: number, height: number): void {
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    if (w === this.outW && h === this.outH) return;
    this.outW = w;
    this.outH = h;
    for (const c of [this.canvas, this.layerCanvas, this.tmpCanvas, this.glowCanvas]) {
      c.width = w;
      c.height = h;
    }
  }

  // ---------------------------------------------------------------- state ---

  private computeState(layer: Layer, time: number): DrawState {
    const effects = evaluateEffectsAt(layer, time);
    const scale = layerNumberAt(layer, 'scale', time, layer.scale ?? 1);
    const scaleX = layerNumberAt(layer, 'scaleX', time, layer.scaleX ?? 1);
    const scaleY = layerNumberAt(layer, 'scaleY', time, layer.scaleY ?? 1);
    let zoom = 1;
    let shakeX = 0;
    let shakeY = 0;
    let rotShake = 0;
    const echo: EchoParams[] = [];
    for (const fx of effects) {
      if (!fx.enabled) continue;
      if (fx.name === 'zoom') zoom *= fxNumber(fx, 'amount', 1);
      else if (fx.name === 'shake') {
        const intensity = fxNumber(fx, 'intensity', 0);
        const speed = fxNumber(fx, 'speed', 8);
        const seed = fxNumber(fx, 'seed', 1);
        shakeX += intensity * smoothNoise(time * speed, seed, 1);
        shakeY += intensity * smoothNoise(time * speed, seed, 2);
      } else if (fx.name === 'rotation_shake') {
        const angle = fxNumber(fx, 'angle', 0);
        const speed = fxNumber(fx, 'speed', 10);
        const seed = fxNumber(fx, 'seed', 2);
        rotShake += angle * smoothNoise(time * speed, seed, 3);
      } else if (fx.name === 'echo') {
        echo.push({
          count: Math.max(1, Math.round(fxNumber(fx, 'count', 3))),
          delay: fxNumber(fx, 'delay', 0.06),
          decay: clamp(fxNumber(fx, 'decay', 0.55), 0.05, 0.95),
          offsetX: fxNumber(fx, 'offsetX', 0),
          offsetY: fxNumber(fx, 'offsetY', 0),
        });
      }
    }
    return {
      time,
      localTime: time - layer.start,
      x: layerNumberAt(layer, 'x', time, layer.x ?? 0),
      y: layerNumberAt(layer, 'y', time, layer.y ?? 0),
      sx: clamp(scale * scaleX, 0.001, 400),
      sy: clamp(scale * scaleY, 0.001, 400),
      rotation: layerNumberAt(layer, 'rotation', time, layer.rotation ?? 0),
      opacity: clamp(layerNumberAt(layer, 'opacity', time, layer.opacity ?? 1), 0, 1),
      anchor: layerAnchorAt(layer, time),
      zoom: clamp(zoom, 0.05, 50),
      shakeX,
      shakeY,
      rotShake,
      mediaTime: mediaTimeAt(layer, time - layer.start),
      effects,
      echo,
    };
  }

  // ------------------------------------------------------------ main entry ---

  /**
   * Draw the project at a timeline time. For file export, call prepareFrame() first
   * and pass syncPlayback: false so media elements are not paused or seeked here.
   */
  render(project: Project, rawTime: number, options: { playing?: boolean; syncPlayback?: boolean } = {}): void {
    const duration = project.canvas.duration;
    const time = clamp(rawTime, 0, Math.max(0, duration - 0.0001));
    this.scale = this.outW / project.canvas.width;
    const sync = options.syncPlayback !== false;
    if (sync) this.syncPreviewMedia(project, time, Boolean(options.playing));

    const ctx = this.mainCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    if (!fillRectWithCss(ctx, project.canvas.background, 0, 0, this.outW, this.outH)) {
      ctx.fillStyle = '#07080d';
      ctx.fillRect(0, 0, this.outW, this.outH);
    }

    for (const layer of project.timeline) {
      if (layer.type === 'audio' || !layer.visible) continue;
      if (time < layer.start || time >= layer.end) continue;
      this.renderLayer(project, layer, time);
    }
  }

  private renderLayer(project: Project, layer: Layer, time: number): void {
    const state = this.computeState(layer, time);
    this.resetLayer();

    // Echo ghosts: farthest first, then the real layer on top.
    const ghosts: { state: DrawState; offsetX: number; offsetY: number; alpha: number }[] = [];
    for (const echo of state.echo) {
      for (let i = echo.count; i >= 1; i -= 1) {
        const ghostTime = time - i * echo.delay;
        if (ghostTime < layer.start - 1e-6) continue;
        const ghostState = this.computeState(layer, ghostTime);
        ghosts.push({
          state: ghostState,
          offsetX: echo.offsetX * i,
          offsetY: echo.offsetY * i,
          alpha: clamp(Math.pow(echo.decay, i), 0, 1) * ghostState.opacity,
        });
      }
    }
    for (const ghost of ghosts) {
      this.drawContent(project, layer, ghost.state, ghost.offsetX, ghost.offsetY, ghost.alpha);
    }
    this.drawContent(project, layer, state, 0, 0, 1);

    this.applyPostEffects(project, state, time);
    // Post effects may have swapped the active layer canvas.
    const active = this.layerCtx;
    active.setTransform(1, 0, 0, 1, 0, 0);
    active.filter = 'none';
    active.globalAlpha = 1;
    active.globalCompositeOperation = 'source-over';

    this.mainCtx.save();
    this.mainCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.mainCtx.globalAlpha = state.opacity;
    this.mainCtx.globalCompositeOperation = 'source-over';
    this.mainCtx.filter = 'none';
    this.mainCtx.drawImage(this.layerCanvas, 0, 0);
    this.mainCtx.restore();
  }

  private resetLayer(): void {
    const ctx = this.layerCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.clearRect(0, 0, this.outW, this.outH);
  }

  // ------------------------------------------------------------- content ----

  private measureText(ctx: CanvasRenderingContext2D, layer: Layer, time: number): TextBox {
    const text = layer.text ?? '';
    const lines = text.split('\n');
    const fontSize = Math.max(4, layerNumberAt(layer, 'fontSize', time, TYPE_DEFAULTS.text.fontSize));
    const weight = layer.fontWeight ?? 800;
    const italic = layer.italic ? 'italic ' : '';
    const family = layer.fontFamily ?? TYPE_DEFAULTS.text.fontFamily;
    const font = `${italic}${weight} ${fontSize}px ${family}`;
    const lineHeightPx = fontSize * (layer.lineHeight ?? TYPE_DEFAULTS.text.lineHeight);
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const lineWidths = lines.map((line) => ctx.measureText(line).width);
    ctx.restore();
    const baseW = Math.max(1, ...lineWidths);
    const baseH = Math.max(1, lines.length * lineHeightPx);
    return { font, fontSize, lineHeightPx, lines, lineWidths, baseW, baseH };
  }

  private mediaSize(project: Project, layer: Layer): { w: number; h: number; loaded: boolean } {
    const W = project.canvas.width;
    const H = project.canvas.height;
    const fit = layer.fit ?? 'cover';
    let nw = 0;
    let nh = 0;
    if (layer.type === 'video') {
      const el = this.media.getVideo(layer);
      if (el && el.videoWidth > 0) {
        nw = el.videoWidth;
        nh = el.videoHeight;
      }
    } else if (layer.type === 'image') {
      const el = this.media.getImage(layer);
      if (el && el.naturalWidth > 0) {
        nw = el.naturalWidth;
        nh = el.naturalHeight;
      }
    }
    if (!nw || !nh) return { w: W, h: H, loaded: false };
    if (fit === 'stretch') return { w: W, h: H, loaded: true };
    const f = fit === 'cover' ? Math.max(W / nw, H / nh) : Math.min(W / nw, H / nh);
    return { w: nw * f, h: nh * f, loaded: true };
  }

  private contentSize(project: Project, layer: Layer, state: DrawState, textBox?: TextBox): { w: number; h: number } {
    if (layer.type === 'solid') return { w: project.canvas.width, h: project.canvas.height };
    if (layer.type === 'shape') {
      return {
        w: layerNumberAt(layer, 'width', state.time, TYPE_DEFAULTS.shape.width),
        h: layerNumberAt(layer, 'height', state.time, TYPE_DEFAULTS.shape.height),
      };
    }
    if (layer.type === 'text') return { w: textBox?.baseW ?? 1, h: textBox?.baseH ?? 1 };
    const media = this.mediaSize(project, layer);
    return { w: media.w, h: media.h };
  }

  private beginTransform(
    ctx: CanvasRenderingContext2D,
    state: DrawState,
    baseW: number,
    baseH: number,
    offsetX: number,
    offsetY: number,
    extraScale: number,
  ): void {
    const S = this.scale;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(
      this.outW / 2 + (state.x + offsetX + state.shakeX) * S,
      this.outH / 2 + (state.y + offsetY + state.shakeY) * S,
    );
    ctx.rotate((state.rotation + state.rotShake) * DEG);
    ctx.scale(state.sx * state.zoom * extraScale * S, state.sy * state.zoom * extraScale * S);
    ctx.translate(-state.anchor[0] * baseW, -state.anchor[1] * baseH);
  }

  private drawContent(project: Project, layer: Layer, state: DrawState, offsetX: number, offsetY: number, alpha: number): void {
    if (layer.type === 'audio') return;
    const ctx = this.layerCtx;
    const textBox = layer.type === 'text' ? this.measureText(ctx, layer, state.time) : undefined;
    const size = this.contentSize(project, layer, state, textBox);
    let extraScale = 1;
    let alphaMul = 1;
    if (layer.type === 'text') {
      const pop = popInfo(state);
      if (pop.skip) return;
      extraScale = pop.scale;
      alphaMul = pop.alpha;
    }
    this.beginTransform(ctx, state, size.w, size.h, offsetX, offsetY, extraScale);
    ctx.globalAlpha = clamp(alpha * alphaMul, 0, 1);

    if (layer.type === 'solid') {
      const fill = layer.fill ?? TYPE_DEFAULTS.solid.fill;
      if (!fillRectWithCss(ctx, fill, 0, 0, size.w, size.h)) {
        ctx.fillStyle = '#ff4f8b';
        ctx.fillRect(0, 0, size.w, size.h);
      }
    } else if (layer.type === 'shape') {
      this.drawShape(ctx, layer, state, size.w, size.h);
    } else if (layer.type === 'text' && textBox) {
      this.drawText(ctx, layer, state, textBox);
    } else if (layer.type === 'video' || layer.type === 'image') {
      this.drawMedia(ctx, project, layer, size.w, size.h);
    }
    ctx.restore();
  }

  private drawPlaceholder(ctx: CanvasRenderingContext2D, w: number, h: number, label: string): void {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.strokeStyle = 'rgba(255,255,255,0.30)';
    ctx.lineWidth = 4;
    ctx.setLineDash([20, 16]);
    roundRectPath(ctx, 3, 3, Math.max(1, w - 6), Math.max(1, h - 6), 36);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 46px system-ui, sans-serif';
    ctx.fillText(label, w / 2, h / 2);
    ctx.restore();
  }

  private drawMedia(ctx: CanvasRenderingContext2D, project: Project, layer: Layer, baseW: number, baseH: number): void {
    const loaded = this.mediaSize(project, layer).loaded;
    const noun = layer.type === 'video' ? 'video' : 'image';
    if (!loaded) {
      const label = !layer.src ? `Pick a ${noun}` : layer.src.startsWith('asset:') ? `Pick a ${noun} again` : `Loading ${noun}…`;
      this.drawPlaceholder(ctx, baseW, baseH, label);
      return;
    }
    if (layer.type === 'video') {
      const el = this.media.getVideo(layer);
      if (el && el.readyState >= 2) ctx.drawImage(el, 0, 0, baseW, baseH);
      else this.drawPlaceholder(ctx, baseW, baseH, 'Loading video…');
    } else {
      const el = this.media.getImage(layer);
      if (el && el.naturalWidth > 0) ctx.drawImage(el, 0, 0, baseW, baseH);
      else this.drawPlaceholder(ctx, baseW, baseH, 'Loading image…');
    }
  }

  private drawShape(ctx: CanvasRenderingContext2D, layer: Layer, state: DrawState, w: number, h: number): void {
    const kind = layer.shape ?? 'rect';
    const fillCss = layer.fill ?? TYPE_DEFAULTS.shape.fill;
    const fill = resolveCanvasFill(ctx, fillCss, 0, 0, w, h) ?? fillCss;
    const strokeCss = layer.stroke ?? TYPE_DEFAULTS.shape.stroke;
    const lineWidth = layerNumberAt(layer, 'strokeWidth', state.time, 0);
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = strokeCss;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (kind === 'line') {
      roundRectPath(ctx, 0, 0, w, h, Math.min(w, h) / 2);
      ctx.fill();
      if (lineWidth > 0) ctx.stroke();
    } else if (kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, TAU);
      ctx.fill();
      if (lineWidth > 0) ctx.stroke();
    } else if (kind === 'triangle') {
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      if (lineWidth > 0) ctx.stroke();
    } else if (kind === 'star') {
      const cx = w / 2;
      const cy = h / 2;
      const outerX = w / 2;
      const outerY = h / 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i += 1) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const f = i % 2 === 0 ? 1 : 0.45;
        const px = cx + Math.cos(angle) * outerX * f;
        const py = cy + Math.sin(angle) * outerY * f;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      if (lineWidth > 0) ctx.stroke();
    } else {
      const radius = layerNumberAt(layer, 'radius', state.time, TYPE_DEFAULTS.shape.radius);
      roundRectPath(ctx, 0, 0, w, h, radius);
      ctx.fill();
      if (lineWidth > 0) ctx.stroke();
    }
    ctx.restore();
  }

  private drawText(ctx: CanvasRenderingContext2D, layer: Layer, state: DrawState, box: TextBox): void {
    const text = layer.text ?? '';
    if (!text) return;
    const baseAlpha = ctx.globalAlpha;
    const effects = state.effects.filter((fx) => fx.enabled);
    const typeFx = effects.find((fx) => fx.name === 'text_typewriter');
    const waveFx = effects.find((fx) => fx.name === 'text_wave');
    const bounceFx = effects.find((fx) => fx.name === 'text_bounce');
    const shakeFx = effects.find((fx) => fx.name === 'text_shake');
    const neonFx = effects.find((fx) => fx.name === 'text_neon');

    const fontSize = box.fontSize;
    const lineHeightPx = box.lineHeightPx;
    const align = layer.align ?? 'center';
    const strokeWidth = layerNumberAt(layer, 'strokeWidth', state.time, 0);
    const fillCss = layer.color ?? TYPE_DEFAULTS.text.color;
    const fillStyle = resolveCanvasFill(ctx, fillCss, 0, 0, box.baseW, box.baseH) ?? fillCss;
    const avgScale = Math.abs(((state.sx + state.sy) / 2) * state.zoom) * this.scale;

    ctx.save();
    ctx.font = box.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    let shadowColor = layer.shadowColor ?? TYPE_DEFAULTS.text.shadowColor;
    let shadowBlur = (layer.shadowBlur ?? 0) * avgScale;
    let shadowOffsetX = (layer.shadowX ?? 0) * avgScale;
    let shadowOffsetY = (layer.shadowY ?? 0) * avgScale;
    if (neonFx) {
      const pulse = 0.82 + 0.18 * Math.sin(state.localTime * fxNumber(neonFx, 'speed', 1.5) * TAU);
      shadowColor = fxString(neonFx, 'color', '#65f7ff');
      shadowBlur = fxNumber(neonFx, 'radius', 22) * fxNumber(neonFx, 'intensity', 1.2) * pulse * avgScale * 1.6;
      shadowOffsetX = 0;
      shadowOffsetY = 0;
    }

    const perChar = Boolean(typeFx || waveFx || bounceFx || shakeFx);
    const totalChars = text.length;
    let visibleCount = Infinity;
    if (typeFx) {
      const elapsed = state.localTime - fxNumber(typeFx, 'delay', 0);
      visibleCount = elapsed <= 0 ? 0 : Math.floor(elapsed * fxNumber(typeFx, 'charsPerSecond', 18) + 1e-6);
    }
    const cursorOn = Boolean(typeFx) && fxString(typeFx, 'cursor', 'off') === 'on';
    const passes = neonFx ? [1, 0.42] : [1];

    for (const passAlpha of passes) {
      ctx.save();
      ctx.globalAlpha = baseAlpha * passAlpha;
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = shadowBlur;
      ctx.shadowOffsetX = shadowOffsetX;
      ctx.shadowOffsetY = shadowOffsetY;
      if (strokeWidth > 0) {
        ctx.lineWidth = strokeWidth;
        ctx.strokeStyle = layer.strokeColor ?? TYPE_DEFAULTS.text.strokeColor;
      }
      ctx.fillStyle = fillStyle;

      let remaining = visibleCount;
      let charCounter = 0;
      let cursorX = 0;
      let cursorY = 0;
      let firstVisibleLineSeen = false;

      const drawString = (value: string, x: number, y: number) => {
        if (strokeWidth > 0) ctx.strokeText(value, x, y);
        ctx.fillText(value, x, y);
      };

      for (let li = 0; li < box.lines.length; li += 1) {
        const line = box.lines[li];
        const lineWidth = box.lineWidths[li] ?? 0;
        const startX = align === 'left' ? 0 : align === 'right' ? box.baseW - lineWidth : (box.baseW - lineWidth) / 2;
        const y0 = li * lineHeightPx;
        if (Number.isFinite(remaining) && remaining <= 0) break;

        if (!perChar) {
          drawString(line, startX, y0);
          if (!firstVisibleLineSeen) {
            cursorX = startX;
            cursorY = y0;
            firstVisibleLineSeen = true;
          }
          cursorX = startX + lineWidth;
          cursorY = y0;
          if (Number.isFinite(remaining)) remaining -= line.length + 1;
          continue;
        }

        let x = startX;
        if (!firstVisibleLineSeen) {
          cursorX = startX;
          cursorY = y0;
          firstVisibleLineSeen = true;
        }
        for (let ci = 0; ci < line.length; ci += 1) {
          if (Number.isFinite(remaining) && remaining <= 0) break;
          const ch = line[ci];
          const cw = ctx.measureText(ch).width;
          let dx = 0;
          let dy = 0;
          if (waveFx) {
            dy += Math.sin(state.localTime * fxNumber(waveFx, 'speed', 1.2) * TAU + charCounter * fxNumber(waveFx, 'frequency', 0.55)) * fxNumber(waveFx, 'amplitude', 14);
          }
          if (bounceFx) {
            dy -= Math.abs(Math.sin(state.localTime * fxNumber(bounceFx, 'speed', 1.6) * Math.PI + charCounter * fxNumber(bounceFx, 'stagger', 0.6))) * fxNumber(bounceFx, 'amplitude', 14);
          }
          if (shakeFx) {
            const inten = fxNumber(shakeFx, 'intensity', 6);
            const sp = fxNumber(shakeFx, 'speed', 10);
            const st = fxNumber(shakeFx, 'stagger', 0.8);
            dx += inten * Math.sin(state.localTime * sp * 2.3 + charCounter * st * 4.1);
            dy += inten * Math.cos(state.localTime * sp * 1.9 + charCounter * st * 3.7);
          }
          if (ch !== ' ') drawString(ch, x + dx, y0 + dy);
          x += cw;
          cursorX = x;
          cursorY = y0;
          charCounter += 1;
          if (Number.isFinite(remaining)) remaining -= 1;
        }
        if (Number.isFinite(remaining)) remaining -= 1;
        if (Number.isFinite(visibleCount) && visibleCount >= totalChars && passAlpha === passes[0]) {
          cursorX = x;
          cursorY = y0;
        }
      }

      if (cursorOn && passAlpha === 1 && Math.floor(state.localTime * 2.4) % 2 === 0) {
        ctx.save();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.globalAlpha = baseAlpha;
        ctx.fillStyle = fillStyle;
        const cw = Math.max(4, fontSize * 0.085);
        ctx.fillRect(cursorX + cw * 0.18, cursorY + fontSize * 0.1, cw, fontSize * 0.86);
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // -------------------------------------------------------- post effects ----

  private applyPostEffects(project: Project, state: DrawState, time: number): void {
    const pixelCtx: PixelCtx = { width: this.outW, height: this.outH, scale: this.scale, time };
    let image: ImageData | null = null;

    const flushImage = () => {
      if (image) {
        this.layerCtx.putImageData(image, 0, 0);
        image = null;
      }
    };

    for (const fx of state.effects) {
      if (!fx.enabled) continue;
      const name = fx.name;

      if (PIXEL_EFFECT_NAMES.has(name)) {
        if (!image) image = this.layerCtx.getImageData(0, 0, this.outW, this.outH);
        if (name === 'rgb_split') {
          rgbSplit(image.data, pixelCtx, { amount: fxNumber(fx, 'amount', 10), angle: fxNumber(fx, 'angle', 0) });
        } else if (name === 'glitch') {
          glitch(image.data, pixelCtx, {
            intensity: fxNumber(fx, 'intensity', 0.45),
            blockSize: fxNumber(fx, 'blockSize', 24),
            rgbShift: fxNumber(fx, 'rgbShift', 6),
            speed: fxNumber(fx, 'speed', 7),
            seed: fxNumber(fx, 'seed', 3),
          });
        } else if (name === 'vignette') {
          vignette(image.data, pixelCtx, {
            amount: fxNumber(fx, 'amount', 0.55),
            softness: fxNumber(fx, 'softness', 0.65),
            color: parseColor(fxString(fx, 'color', '#000000')) ?? { r: 0, g: 0, b: 0, a: 1 },
          });
        } else if (name === 'mirror') {
          mirror(image.data, pixelCtx, { mode: fxString(fx, 'mode', 'kaleido_h'), center: fxNumber(fx, 'center', 0.5) });
        } else if (name === 'ripple') {
          ripple(image.data, pixelCtx, {
            amplitude: fxNumber(fx, 'amplitude', 16),
            frequency: fxNumber(fx, 'frequency', 0.008),
            speed: fxNumber(fx, 'speed', 4),
          });
        } else if (name === 'pixelate') {
          pixelate(image.data, pixelCtx, { size: fxNumber(fx, 'size', 16) });
        } else if (name === 'chroma_key') {
          chromaKey(image.data, pixelCtx, {
            color: parseColor(fxString(fx, 'color', '#00ff00')) ?? { r: 0, g: 255, b: 0, a: 1 },
            tolerance: fxNumber(fx, 'tolerance', 0.28),
            softness: fxNumber(fx, 'softness', 0.12),
          });
        }
        continue;
      }

      flushImage();
      if (name === 'blur') {
        const r = fxNumber(fx, 'radius', 10) * this.scale;
        if (r > 0.01) this.applyCanvasFilter(`blur(${r.toFixed(2)}px)`);
      } else if (name === 'brightness') {
        const a = fxNumber(fx, 'amount', 1);
        if (Math.abs(a - 1) > 0.001) this.applyCanvasFilter(`brightness(${a.toFixed(3)})`);
      } else if (name === 'contrast') {
        const a = fxNumber(fx, 'amount', 1);
        if (Math.abs(a - 1) > 0.001) this.applyCanvasFilter(`contrast(${a.toFixed(3)})`);
      } else if (name === 'saturation') {
        const a = fxNumber(fx, 'amount', 1);
        if (Math.abs(a - 1) > 0.001) this.applyCanvasFilter(`saturate(${a.toFixed(3)})`);
      } else if (name === 'hue_shift') {
        const d = fxNumber(fx, 'degrees', 30);
        if (Math.abs(d) > 0.01) this.applyCanvasFilter(`hue-rotate(${d.toFixed(2)}deg)`);
      } else if (name === 'glow') {
        this.applyGlow(fx);
      } else if (name === 'flash') {
        const amount = clamp(fxNumber(fx, 'amount', 0), 0, 1);
        if (amount > 0.001) {
          const ctx = this.layerCtx;
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = 'source-atop';
          ctx.globalAlpha = amount;
          ctx.fillStyle = fxString(fx, 'color', '#ffffff');
          ctx.fillRect(0, 0, this.outW, this.outH);
          ctx.restore();
        }
      }
    }
    flushImage();
  }

  private applyCanvasFilter(filter: string): void {
    const tmp = this.tmpCtx;
    tmp.setTransform(1, 0, 0, 1, 0, 0);
    tmp.globalAlpha = 1;
    tmp.globalCompositeOperation = 'source-over';
    tmp.shadowColor = 'transparent';
    tmp.shadowBlur = 0;
    tmp.filter = 'none';
    tmp.clearRect(0, 0, this.outW, this.outH);
    tmp.filter = filter;
    tmp.drawImage(this.layerCanvas, 0, 0);
    tmp.filter = 'none';
    // Swap the filtered canvas into the active layer slot.
    const oldCanvas = this.layerCanvas;
    this.layerCanvas = this.tmpCanvas;
    this.tmpCanvas = oldCanvas;
    const oldCtx = this.layerCtx;
    this.layerCtx = this.tmpCtx;
    this.tmpCtx = oldCtx;
  }

  private applyGlow(fx: EvaluatedEffect): void {
    const threshold = clamp(fxNumber(fx, 'threshold', 0.55), 0, 1);
    const radius = Math.max(0, fxNumber(fx, 'radius', 18)) * this.scale;
    const intensity = clamp(fxNumber(fx, 'intensity', 1), 0, 4);
    if (intensity <= 0.001) return;
    const tint = parseColor(fxString(fx, 'color', '#ffffff')) ?? { r: 255, g: 255, b: 255, a: 1 };
    const w = this.outW;
    const h = this.outH;

    const tmp = this.tmpCtx;
    tmp.setTransform(1, 0, 0, 1, 0, 0);
    tmp.globalAlpha = 1;
    tmp.globalCompositeOperation = 'source-over';
    tmp.filter = 'none';
    tmp.shadowColor = 'transparent';
    tmp.shadowBlur = 0;
    tmp.clearRect(0, 0, w, h);
    tmp.drawImage(this.layerCanvas, 0, 0);
    const image = tmp.getImageData(0, 0, w, h);
    const data = image.data;
    const upper = Math.min(1, threshold + 0.28);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      const k = smoothstep(threshold, upper, lum);
      if (k <= 0.001) {
        data[i + 3] = 0;
        continue;
      }
      data[i + 3] = Math.round(data[i + 3] * k);
      data[i] = lerp(data[i], tint.r, 0.62);
      data[i + 1] = lerp(data[i + 1], tint.g, 0.62);
      data[i + 2] = lerp(data[i + 2], tint.b, 0.62);
    }
    tmp.putImageData(image, 0, 0);

    const glow = this.glowCtx;
    glow.setTransform(1, 0, 0, 1, 0, 0);
    glow.globalAlpha = 1;
    glow.globalCompositeOperation = 'source-over';
    glow.clearRect(0, 0, w, h);
    glow.filter = radius > 0.01 ? `blur(${radius.toFixed(2)}px)` : 'none';
    glow.drawImage(this.tmpCanvas, 0, 0);
    glow.filter = 'none';

    const layer = this.layerCtx;
    layer.save();
    layer.setTransform(1, 0, 0, 1, 0, 0);
    layer.globalCompositeOperation = 'lighter';
    const passes = Math.ceil(intensity);
    for (let i = 0; i < passes; i += 1) {
      layer.globalAlpha = clamp(intensity - i, 0, 1);
      layer.drawImage(this.glowCanvas, 0, 0);
    }
    layer.restore();
  }

  // ------------------------------------------------------ preview sync -----

  private syncPreviewMedia(project: Project, time: number, playing: boolean): void {
    for (const layer of project.timeline) {
      const active = time >= layer.start && time < layer.end && layer.visible;
      if (layer.type === 'audio' && active) {
        const audio = this.media.getAudio(layer);
        if (!audio) continue;
        const local = time - layer.start;
        const target = mediaTimeAt(layer, local);
        audio.volume = clamp(audioGainAt(layer, local), 0, 1);
        audio.playbackRate = clamp(effectiveSpeedAt(layer, local, layerDuration(layer)), 0.25, 4);
        if (playing) {
          if (Math.abs(audio.currentTime - target) > 0.3) this.safeSeek(audio, target);
          if (audio.paused) void audio.play().catch(() => undefined);
        } else {
          if (!audio.paused) audio.pause();
          if (Math.abs(audio.currentTime - target) > 0.04) this.safeSeek(audio, target);
        }
      } else if (layer.type === 'audio') {
        const audio = this.media.getAudio(layer);
        if (audio && !audio.paused) audio.pause();
      }

      if (layer.type === 'video') {
        const video = this.media.getVideo(layer);
        if (!video) continue;
        if (!active) {
          if (!video.paused) video.pause();
          continue;
        }
        const local = time - layer.start;
        const target = mediaTimeAt(layer, local);
        const frozen = this.isFrozen(layer, local);
        if (!playing || frozen) {
          if (!video.paused) video.pause();
          if (Math.abs(video.currentTime - target) > 0.035) {
            const notify = this.onNeedsRender;
            if (notify) video.addEventListener('seeked', () => notify(), { once: true });
            this.safeSeek(video, target);
          }
        } else {
          video.playbackRate = clamp(effectiveSpeedAt(layer, local, layerDuration(layer)), 0.25, 4);
          if (Math.abs(video.currentTime - target) > 0.24) this.safeSeek(video, target);
          if (video.paused) {
            if (Math.abs(video.currentTime - target) > 0.06) this.safeSeek(video, target);
            void video.play().catch(() => undefined);
          }
        }
      }
    }
  }

  private isFrozen(layer: Layer, local: number): boolean {
    const fx = layer.effects.find((e) => e.enabled && e.name === 'freeze_frame');
    if (!fx) return false;
    const at = typeof fx.params.at === 'number' ? fx.params.at : 1;
    const hold = typeof fx.params.duration === 'number' ? fx.params.duration : 1;
    return local >= at && local < at + hold;
  }

  private safeSeek(el: HTMLMediaElement, target: number): void {
    if (!Number.isFinite(target) || el.readyState < 1) return;
    try {
      el.currentTime = Math.max(0, target);
    } catch {
      // Ignore seeks before metadata is ready.
    }
  }

  // ---------------------------------------------------- export helpers ------

  /** Wait for a video to be seeked to its frame for the given timeline time. */
  async prepareFrame(project: Project, rawTime: number): Promise<void> {
    const duration = project.canvas.duration;
    const time = clamp(rawTime, 0, Math.max(0, duration - 0.0001));
    this.scale = this.outW / project.canvas.width;
    const jobs: Promise<void>[] = [];
    for (const layer of project.timeline) {
      if (layer.type !== 'video' || !layer.visible) continue;
      if (time < layer.start || time >= layer.end) continue;
      const video = this.media.getVideo(layer);
      if (!video) continue;
      const target = mediaTimeAt(layer, time - layer.start);
      jobs.push(this.prepareVideo(video, target));
    }
    await Promise.all(jobs);
  }

  private async prepareVideo(video: HTMLVideoElement, target: number): Promise<void> {
    if (!video.paused) video.pause();
    if (video.readyState < 2) {
      if (video.readyState < 1) await waitForEvent(video, ['loadedmetadata', 'loadeddata', 'canplay'], 8000);
      if (video.readyState < 2) await waitForEvent(video, ['loadeddata', 'canplay'], 8000);
    }
    if (video.readyState < 1) return;
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Number.POSITIVE_INFINITY;
    const wanted = clamp(target, 0, Math.max(0, dur - 0.001));
    if (Math.abs(video.currentTime - wanted) <= 0.0008 && video.readyState >= 2) return;
    const seeked = waitForEvent(video, ['seeked'], 4000);
    try {
      video.currentTime = wanted;
    } catch {
      return;
    }
    const ok = await seeked;
    if (!ok) return;
    if (video.readyState < 2) await waitForEvent(video, ['loadeddata', 'canplay'], 1500);
  }
}
