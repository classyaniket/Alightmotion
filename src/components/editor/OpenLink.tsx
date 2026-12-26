'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { extractLinkPayload } from '@/engine/link';
import { decodeProjectData } from '@/engine/link';
import { saveImportedProject } from '@/lib/db';

export function OpenLink() {
  const router = useRouter();
  const [message, setMessage] = useState('Reading the project link…');
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        const hash = window.location.hash;
        const payload = extractLinkPayload(hash);
        if (!payload) {
          throw new Error('This link has no project data. Ask for a new link from Claude, or open Projects to pick a saved edit.');
        }
        setMessage('Decoding the project…');
        const project = decodeProjectData(payload);
        setMessage('Saving the project on this phone…');
        const record = await saveImportedProject(project, null);
        setMessage('Opening the editor…');
        router.replace(`/editor?id=${encodeURIComponent(record.id)}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [router]);

  return (
    <div className="boot-screen">
      <div className="boot-card">
        <span className="brand-mark">Kine</span>
        {error ? (
          <>
            <h1>This link did not open</h1>
            <p role="alert" className="boot-error">
              <AlertTriangle size={16} /> {error}
            </p>
            <Link href="/" className="btn btn-primary">
              <ArrowLeft size={16} /> Back to Projects
            </Link>
          </>
        ) : (
          <>
            <h1>Opening your edit</h1>
            <p role="status" className="boot-loading">
              <LoaderCircle size={16} className="spin" /> {message}
            </p>
            <p className="boot-small">
              A link is compressed project JSON. It is not encrypted, so do not share links with private text. Media files stay on the phone and are not in the link.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
