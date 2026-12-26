import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';
import type { Project } from './schema';
import { validateProject } from './validate';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const left = bytes.length - i;
  if (left === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
  } else if (left === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63];
  }
  return out;
}

export function base64UrlToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9_-]/g, '');
  const lookup = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i += 1) lookup[B64.charCodeAt(i)] = i;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    const value = code < 128 ? lookup[code] : -1;
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** Compress a project JSON document into a URL-safe string. */
export function encodeProjectData(project: Project): string {
  const json = JSON.stringify(project);
  const zipped = zlibSync(strToU8(json), { level: 9 });
  return bytesToBase64Url(zipped);
}

/** Decode and validate `#p=<data>` (or raw data) back into a project. Throws a readable Error. */
export function decodeProjectData(input: string): Project {
  let data = input.trim();
  const hashIndex = data.indexOf('#');
  if (hashIndex >= 0) data = data.slice(hashIndex + 1);
  const match = data.match(/(?:^|&)p=([^&]*)/);
  if (match) data = match[1];
  if (!data) throw new Error('The link has no project data.');
  let json: unknown;
  try {
    const bytes = base64UrlToBytes(decodeURIComponent(data));
    json = JSON.parse(strFromU8(unzlibSync(bytes)));
  } catch {
    throw new Error('This project link is damaged or incomplete. Ask for a new link.');
  }
  const result = validateProject(json);
  if (!result.valid || !result.project) {
    const first = result.errors[0];
    throw new Error(`This project link is not valid: ${first ? `${first.path}: ${first.message}` : 'bad data'}`);
  }
  return result.project;
}

export function buildProjectLink(project: Project, baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}/open#p=${encodeProjectData(project)}`;
}

/** Return the raw `#p=` payload from a URL or hash, or null. */
export function extractLinkPayload(urlOrHash: string): string | null {
  const hashIndex = urlOrHash.indexOf('#');
  const hash = hashIndex >= 0 ? urlOrHash.slice(hashIndex + 1) : urlOrHash;
  const match = hash.match(/(?:^|&)p=([^&]+)/);
  return match ? match[1] : null;
}
