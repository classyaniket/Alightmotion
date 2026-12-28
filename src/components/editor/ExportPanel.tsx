'use client';

import { AlertTriangle, Check, Copy, Download, Film, LoaderCircle, Share2, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  detectExportSupport,
  exportProject,
  type ExportContext,
  type ExportFormat,
  type ExportResult,
  type ExportSupport,
} from '@/engine/exporter';
import { aspectRatioLabel } from '@/engine/registry';
import { formatNumber } from './Fields';
import { useEditor } from './EditorContext';
import { downloadBlob, downloadText, formatBytes, sanitizeFilename, shortDuration } from '@/lib/client-utils';

interface UiResult extends ExportResult {
  url: string;
  filename: string;
}

export function ExportPanel() {
  const ed = useEditor();
  const { project, media, busy } = ed;
  const [fps, setFps] = useState<30 | 60>(30);
  const [format, setFormat] = useState<ExportFormat>('auto');
  const [support, setSupport] = useState<ExportSupport | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState({ progress: 0, message: '' });
  const [result, setResult] = useState<UiResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const missingMedia = useMemo(
    () => project.timeline.filter((l) => (l.type === 'video' || l.type === 'image') && !l.src),
    [project.timeline],
  );
  const audioCount = project.timeline.filter((l) => l.type === 'audio').length;

  useEffect(() => {
    let alive = true;
    setSupport(null);
    detectExportSupport(project, fps)
      .then((next) => {
        if (alive) setSupport(next);
      })
      .catch(() => {
        if (alive) setSupport(null);
      });
    return () => {
      alive = false;
    };
  }, [project, fps]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [result]);

  const supportMessage = (() => {
    if (!support) return 'Checking what this browser can export…';
    if (format === 'mp4') {
      if (!support.mp4) return 'MP4 (WebCodecs H.264) is not supported on this browser. Pick Auto or WebM.';
      const sound = support.usesAudio ? (support.aac ? ' AAC sound is available.' : ' Sound is not supported inside MP4 here. Auto or WebM keeps music.') : '';
      return `MP4 is ready (${support.mp4Codec}).${sound}`;
    }
    if (format === 'webm') {
      if (!support.webm) return 'WebM recording (MediaRecorder) is not supported on this browser.';
      return 'WebM records in real time with the browser recorder. Keep this tab open.';
    }
    return support.message;
  })();

  const formatUnsupported =
    support !== null && ((format === 'auto' && support.recommended === 'none') || (format === 'mp4' && !support.mp4) || (format === 'webm' && !support.webm));
  const canRender = !exporting && !busy && !formatUnsupported;

  const handleRender = async () => {
    if (exporting) return;
    setError(null);
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setResult(null);
    setProgress({ progress: 0.01, message: 'Starting…' });
    // Stop preview playback and preview canvas drawing so export owns the media elements.
    ed.onSetPlaying(false);
    ed.onSetExporting(true);
    setExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const context: ExportContext = {
      createRenderer: (canvas, width, height) => media.createExportRenderer(canvas, width, height),
      prepare: (p) => media.prepare(p),
      getAudioBuffer: (layer) => media.getAudioBuffer(layer),
    };
    try {
      const res = await exportProject(
        project,
        {
          fps,
          format,
          width: project.canvas.width,
          height: project.canvas.height,
          signal: controller.signal,
          onProgress: (p) => setProgress({ progress: p.progress, message: p.message }),
        },
        context,
      );
      const url = URL.createObjectURL(res.blob);
      resultUrlRef.current = url;
      const filename = `${sanitizeFilename(project.name, 'kine-edit')}-${fps}fps.${res.extension}`;
      setResult({ ...res, url, filename });
      setProgress({ progress: 1, message: 'Done.' });
      ed.showToast(`${res.extension.toUpperCase()} is ready to save or share.`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') setError('Export cancelled.');
      else setError(err instanceof Error ? err.message : String(err));
      setProgress({ progress: 0, message: '' });
    } finally {
      ed.onSetExporting(false);
      setExporting(false);
      abortRef.current = null;
    }
  };

  const handleShare = async () => {
    if (!result) return;
    try {
      const file = new File([result.blob], result.filename, { type: result.mimeType || result.blob.type || 'video/mp4' });
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      if (typeof navigator.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: project.name, text: 'Made with Kine' });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
    downloadBlob(result.blob, result.filename);
    ed.showToast('File sharing is not offered here, so the video was downloaded.');
  };

  const handleDownload = () => {
    if (!result) return;
    downloadBlob(result.blob, result.filename);
    ed.showToast('Video saved to your Downloads.');
  };

  const handleDownloadJson = () => {
    downloadText(JSON.stringify(project, null, 2), `${sanitizeFilename(project.name, 'kine-edit')}.kine.json`, 'application/json');
    ed.showToast('Project JSON downloaded. Media files are not inside it.');
  };

  return (
    <div className="panel-stack export-panel">
      <div className="export-summary">
        <div>
          <span className="eyebrow">Render video</span>
          <h3>
            {project.canvas.width} × {project.canvas.height} · {aspectRatioLabel(project.canvas.width, project.canvas.height)}
          </h3>
          <p>
            {shortDuration(project.canvas.duration)} · {project.timeline.length} layer{project.timeline.length === 1 ? '' : 's'} ·{' '}
            {project.timeline.reduce((n, l) => n + l.effects.length, 0)} effects
          </p>
        </div>
        <span className="export-badge">
          <Film size={15} /> On phone
        </span>
      </div>

      {missingMedia.length > 0 ? (
        <div className="warn-card">
          <AlertTriangle size={17} />
          <div>
            <strong>{missingMedia.length} layer{missingMedia.length === 1 ? '' : 's'} need{missingMedia.length === 1 ? 's' : ''} a phone file</strong>
            <p>They show as dashed placeholders in the export until you pick a clip or image.</p>
            <button type="button" className="btn btn-soft btn-small" onClick={() => ed.setTab('media')}>
              Open Media
            </button>
          </div>
        </div>
      ) : null}

      <div className="export-setting">
        <span className="setting-label">Frame rate</span>
        <div className="seg" role="group" aria-label="Frame rate">
          {([30, 60] as const).map((value) => (
            <button key={value} type="button" className={`seg-btn ${fps === value ? 'is-active' : ''}`} aria-pressed={fps === value} disabled={exporting} onClick={() => setFps(value)}>
              {value} fps
            </button>
          ))}
        </div>
      </div>

      <div className="export-setting">
        <span className="setting-label">Format</span>
        <div className="seg seg-3" role="group" aria-label="Format">
          {(['auto', 'mp4', 'webm'] as const).map((value) => (
            <button key={value} type="button" className={`seg-btn ${format === value ? 'is-active' : ''}`} aria-pressed={format === value} disabled={exporting} onClick={() => setFormat(value)}>
              {value === 'auto' ? 'Auto' : value.toUpperCase()}
            </button>
          ))}
        </div>
        <p className="field-note">
          Auto picks MP4 with sound when the phone supports it, WebM with sound when it does not. MP4 uses WebCodecs; WebM uses the browser recorder.
        </p>
      </div>

      <div className={`support-line ${support?.recommended === 'none' ? 'is-bad' : ''}`}>
        {support ? support.recommended === 'none' ? <AlertTriangle size={15} /> : <Check size={15} /> : <LoaderCircle size={15} className="spin" />}
        <span>{supportMessage}</span>
      </div>

      {!exporting ? (
        <button type="button" className="btn btn-primary btn-render" disabled={!canRender} onClick={handleRender}>
          <Film size={18} />
          Render video
        </button>
      ) : (
        <div className="progress-card" role="status" aria-live="polite">
          <div className="progress-top">
            <span>{progress.message || 'Rendering…'}</span>
            <strong>{Math.round(progress.progress * 100)}%</strong>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.max(2, Math.min(100, progress.progress * 100))}%` }} />
          </div>
          <p className="field-note">
            {fps === 60 ? '60 fps renders twice the frames of 30 fps. ' : ''}Keep Chrome open on this screen. Rendering happens on this phone; nothing is uploaded.
          </p>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => abortRef.current?.abort()}>
            <X size={14} /> Cancel
          </button>
        </div>
      )}

      {error ? (
        <div className="error-card" role="alert">
          <AlertTriangle size={17} />
          <div>
            <strong>Render did not finish</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : null}

      {result ? (
        <div className="result-card" ref={resultRef}>
          <div className="result-head">
            <div>
              <span className="eyebrow">Your video is ready</span>
              <h3>{result.filename}</h3>
              <p>
                {result.width}×{result.height} · {result.fps} fps · {formatNumber(result.duration, 1)}s · {formatBytes(result.blob.size)} ·{' '}
                {result.hasAudio ? 'with sound' : audioCount > 0 ? 'no sound' : 'no music'}
              </p>
            </div>
            <span className="chip chip-lime">{result.extension.toUpperCase()}</span>
          </div>
          <video className="export-video" src={result.url} controls playsInline preload="metadata" />
          <div className="result-actions">
            <button type="button" className="btn btn-primary btn-grow" onClick={handleShare}>
              <Share2 size={17} /> Share or save
            </button>
            <button type="button" className="btn btn-soft" onClick={handleDownload}>
              <Download size={17} /> Save file
            </button>
          </div>
          {result.notes.length > 0 ? (
            <ul className="result-notes">
              {result.notes.map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
          ) : null}
          {result.warnings.length > 0 ? (
            <ul className="result-notes warn">
              {result.warnings.map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
          ) : null}
          <p className="field-note">Share opens your phone share sheet when Chrome allows file sharing. Save file puts it in Downloads. The file stays available here until you reload or render again.</p>
        </div>
      ) : null}

      <div className="project-tools">
        <div className="section-head">
          <h3>Work with Claude</h3>
        </div>
        <p className="section-note">Copy the project JSON, paste it in Claude chat, ask for changes, then open the link Claude sends back. Media bytes are not in the JSON.</p>
        <div className="tool-grid">
          <button type="button" className="btn btn-soft" onClick={ed.onCopyForClaude}>
            <Copy size={16} /> Copy for Claude
          </button>
          <button type="button" className="btn btn-soft" onClick={handleDownloadJson}>
            <Download size={16} /> Save JSON
          </button>
          <button type="button" className="btn btn-soft" onClick={() => jsonInputRef.current?.click()}>
            <Upload size={16} /> Import JSON
          </button>
        </div>
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) ed.onImportProjectJson(file);
          }}
        />
        <p className="limits-note">
          Example prompt: “Make a 15 second anime style velocity edit from this clip with beat zoom and RGB glitch.” After Claude sends a link, open it in Chrome, pick your clip if asked, check the preview, then come back here and render.
        </p>
      </div>
    </div>
  );
}
