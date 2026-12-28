'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Clapperboard,
  CopyPlus,
  Download,
  Film,
  FolderOpen,
  LoaderCircle,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createDemoProject } from '@/engine/demo';
import { createProject } from '@/engine/operations';
import type { Project } from '@/engine/schema';
import { aspectRatioLabel } from '@/engine/registry';
import { validateProject } from '@/engine/validate';
import { downloadText, relativeTime, sanitizeFilename, shortDuration } from '@/lib/client-utils';
import {
  deleteProjectRecord,
  duplicateProjectRecord,
  getProjectRecord,
  listProjectRecords,
  saveImportedProject,
  saveProjectRecord,
  type ProjectRecord,
} from '@/lib/db';

export function ProjectsHome() {
  const router = useRouter();
  const [records, setRecords] = useState<ProjectRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const startedRef = useRef(false);
  const busyRef = useRef(false);
  const importRef = useRef<HTMLInputElement>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const say = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await listProjectRecords();
      setRecords(list);
      setError(null);
      return list;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setRecords([]);
      return [];
    }
  }, []);

  // First load: seed the built-in demo when there are no saved projects yet.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        const list = await listProjectRecords();
        if (list.length === 0) {
          const saved = await saveProjectRecord(createDemoProject(), null);
          setRecords([saved]);
        } else {
          setRecords(list);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setRecords([]);
      }
    })();
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const guard = (label: string): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(label);
    return true;
  };

  const done = () => {
    busyRef.current = false;
    setBusy(null);
  };

  const handleNew = async () => {
    if (!guard('Making a new project…')) return;
    try {
      const project = createProject({ name: 'Untitled edit', duration: 15 });
      const record = await saveProjectRecord(project, null);
      router.push(`/editor?id=${encodeURIComponent(record.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      done();
    }
  };

  const handleDemo = async () => {
    if (!guard('Loading the demo…')) return;
    try {
      const record = await saveImportedProject(createDemoProject(), null);
      router.push(`/editor?id=${encodeURIComponent(record.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      done();
    }
  };

  const handleDuplicate = async (id: string) => {
    if (!guard('Copying the project…')) return;
    try {
      await duplicateProjectRecord(id);
      await refresh();
      say('Project copied.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      done();
    }
  };

  const handleDelete = async (id: string) => {
    if (!guard('Deleting the project…')) return;
    try {
      await deleteProjectRecord(id);
      setConfirmDelete(null);
      await refresh();
      say('Project deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      done();
    }
  };

  const handleExportJson = async (id: string) => {
    try {
      const record = await getProjectRecord(id);
      if (!record) throw new Error('Project was not found.');
      downloadText(JSON.stringify(record.project, null, 2), `${sanitizeFilename(record.project.name, 'kine-edit')}.kine.json`, 'application/json');
      say('JSON saved. Media files are not inside it.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportJson = async (file: File) => {
    if (!guard('Importing project…')) return;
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
      const record = await saveImportedProject(check.project, null);
      router.push(`/editor?id=${encodeURIComponent(record.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      done();
    }
  };

  const countLayers = (project: Project) => project.timeline.length;
  const countEffects = (project: Project) => project.timeline.reduce((n, l) => n + l.effects.length, 0);

  return (
    <div className="home-shell">
      <header className="home-head">
        <div>
          <span className="brand-mark">Kine</span>
          <p className="home-tagline">Motion edits on your phone. Free.</p>
        </div>
        <span className="chip chip-lime">
          <Sparkles size={12} /> All layouts
        </span>
      </header>

      <section className="home-hero" aria-label="Start">
        <div className="home-hero-text">
          <h1>Make an edit in one minute.</h1>
          <p>Add a clip, text and effects. Add keyframes on any value. Render MP4 or WebM on your phone. Ask Claude to build edits for you over MCP.</p>
        </div>
        <div className="home-hero-actions">
          <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void handleNew()}>
            <Plus size={18} /> New edit
          </button>
          <button type="button" className="btn btn-soft" disabled={Boolean(busy)} onClick={() => void handleDemo()}>
            <Play size={17} /> Open demo
          </button>
        </div>
      </section>

      {error ? (
        <div className="error-card" role="alert">
          <div>
            <strong>Something went wrong</strong>
            <p>{error}</p>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div className="toast toast-ok home-toast" role="status" aria-live="polite">
          {notice}
        </div>
      ) : null}

      {busy ? (
        <div className="busy-line" role="status">
          <LoaderCircle size={16} className="spin" /> {busy}
        </div>
      ) : null}

      <div className="section-head spaced">
        <h3>Your projects</h3>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => importRef.current?.click()}>
          <Upload size={14} /> Import JSON
        </button>
      </div>
      <input
        ref={importRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleImportJson(file);
        }}
      />

      {records === null ? (
        <div className="home-loading" role="status">
          <LoaderCircle size={18} className="spin" /> Loading projects…
        </div>
      ) : records.length === 0 ? (
        <div className="panel-empty">
          <div className="panel-empty-icon">
            <FolderOpen size={22} />
          </div>
          <h3>No projects yet</h3>
          <p>Tap New edit to start, or open the demo to see what Kine can do.</p>
        </div>
      ) : (
        <ul className="project-list">
          {records.map((record) => {
            const p = record.project;
            const needsMedia = p.timeline.some((l) => (l.type === 'video' || l.type === 'image' || l.type === 'audio') && !l.src);
            return (
              <li key={record.id} className="project-card">
                <Link href={`/editor?id=${encodeURIComponent(record.id)}`} className="project-thumb" aria-label={`Open ${p.name}`}>
                  {record.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={record.thumbnail} alt="" />
                  ) : (
                    <span className="project-thumb-empty">
                      <Clapperboard size={24} />
                    </span>
                  )}
                  <span className="project-thumb-time">{shortDuration(p.canvas.duration)}</span>
                </Link>
                <div className="project-main">
                  <div className="project-title-row">
                    <strong className="project-name">{p.name}</strong>
                    <span className="project-time">{relativeTime(record.updatedAt)}</span>
                  </div>
                  <div className="project-meta">
                    <span>
                      <Film size={12} /> {countLayers(p)} layer{countLayers(p) === 1 ? '' : 's'}
                    </span>
                    <span>{countEffects(p)} effects</span>
                    <span>{p.canvas.fps} fps</span>
                    <span>{aspectRatioLabel(p.canvas.width, p.canvas.height)}</span>
                    {needsMedia ? <span className="chip chip-warn">Needs phone file</span> : null}
                  </div>
                  <div className="project-actions">
                    <Link href={`/editor?id=${encodeURIComponent(record.id)}`} className="btn btn-primary btn-small">
                      <Play size={14} /> Open
                    </Link>
                    <button type="button" className="btn btn-soft btn-small" disabled={Boolean(busy)} onClick={() => void handleDuplicate(record.id)}>
                      <CopyPlus size={14} /> Copy
                    </button>
                    <button type="button" className="btn btn-soft btn-small" onClick={() => void handleExportJson(record.id)}>
                      <Download size={14} /> JSON
                    </button>
                    {confirmDelete === record.id ? (
                      <span className="confirm-inline">
                        <button type="button" className="btn btn-danger btn-small" disabled={Boolean(busy)} onClick={() => void handleDelete(record.id)}>
                          Yes, delete
                        </button>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmDelete(null)}>
                          No
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="btn btn-ghost btn-small danger-text" onClick={() => setConfirmDelete(record.id)} aria-label={`Delete ${p.name}`}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="limits-note home-foot">
        Projects and media files stay in this browser only. Nothing is uploaded. Use Export → Save JSON or Copy for Claude to move a project to another device.
      </p>

      <nav className="tabbar" aria-label="Home sections">
        <button type="button" className="tab-btn is-active" aria-current="page" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <FolderOpen size={19} />
          <span>Projects</span>
        </button>
        <button type="button" className="tab-btn" disabled={Boolean(busy)} onClick={() => void handleDemo()}>
          <Play size={19} />
          <span>Demo</span>
        </button>
        <button type="button" className="tab-btn" disabled={Boolean(busy)} onClick={() => void handleNew()}>
          <Plus size={19} />
          <span>New</span>
        </button>
      </nav>
    </div>
  );
}
