import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export const ACCESS_TOKEN_TTL = 60 * 60 * 24 * 30; // 30 days
export const REFRESH_TOKEN_TTL = 60 * 60 * 24 * 90; // 90 days
export const AUTH_CODE_TTL = 300; // 5 minutes

export function getPassphrase(): string | null {
  const value = process.env.MCP_PASSPHRASE;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function safeTextEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

function signingKey(passphrase: string): Buffer {
  return createHmac('sha256', 'kine-mcp-token-v1').update(passphrase).digest();
}

function signToken(payload: Record<string, unknown>, passphrase: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', signingKey(passphrase)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySigned<T extends Record<string, unknown>>(token: string | undefined, passphrase: string): T | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const body = token.slice(0, dot);
  const sigText = token.slice(dot + 1);
  const expected = createHmac('sha256', signingKey(passphrase)).update(body).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sigText, 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

// ------------------------------------------------------------- clients -----

export interface OAuthClientPayload extends Record<string, unknown> {
  typ: 'client';
  name: string;
  redirect_uris: string[];
  iat: number;
}

export function createClientId(name: string, redirectUris: string[], passphrase: string): string {
  const payload: OAuthClientPayload = {
    typ: 'client',
    name: name.slice(0, 80),
    redirect_uris: redirectUris.slice(0, 8),
    iat: nowSeconds(),
  };
  return `kc_${signToken(payload, passphrase)}`;
}

export function verifyClientId(clientId: string, passphrase: string): OAuthClientPayload | null {
  if (!clientId.startsWith('kc_')) return null;
  const payload = verifySigned<OAuthClientPayload>(clientId.slice(3), passphrase);
  if (!payload || payload.typ !== 'client' || !Array.isArray(payload.redirect_uris)) return null;
  return payload;
}

// ---------------------------------------------------------- auth codes -----

export interface AuthCodePayload extends Record<string, unknown> {
  typ: 'code';
  cid: string;
  ruri: string;
  cc?: string;
  ccm?: 'S256' | 'plain';
  scope: string;
  exp: number;
  jti: string;
}

export interface CreateCodeParams {
  clientId: string;
  redirectUri: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  scope?: string;
}

export function createAuthCode(params: CreateCodeParams, passphrase: string): string {
  const payload: AuthCodePayload = {
    typ: 'code',
    cid: params.clientId,
    ruri: params.redirectUri,
    scope: params.scope || 'mcp',
    exp: nowSeconds() + AUTH_CODE_TTL,
    jti: randomUUID(),
  };
  if (params.codeChallenge) {
    payload.cc = params.codeChallenge;
    payload.ccm = params.codeChallengeMethod === 'plain' ? 'plain' : 'S256';
  }
  return signToken(payload, passphrase);
}

export function verifyAuthCode(code: string, passphrase: string): AuthCodePayload | null {
  const payload = verifySigned<AuthCodePayload>(code, passphrase);
  if (!payload || payload.typ !== 'code') return null;
  if (typeof payload.exp !== 'number' || payload.exp < nowSeconds()) return null;
  if (typeof payload.cid !== 'string' || typeof payload.ruri !== 'string') return null;
  return payload;
}

export function verifyPkce(verifier: string | undefined, challenge: string | undefined, method: string | undefined): boolean {
  if (!challenge) return true; // Public passphrase flow still works without PKCE for manual clients.
  if (!verifier) return false;
  if (method === 'plain') return safeTextEqual(verifier, challenge);
  const hashed = createHash('sha256').update(verifier).digest('base64url');
  return safeTextEqual(hashed, challenge);
}

// -------------------------------------------------------------- tokens -----

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export function issueTokens(clientId: string, passphrase: string): TokenResponse {
  const now = nowSeconds();
  const access = signToken({ typ: 'access', sub: 'owner', cid: clientId, exp: now + ACCESS_TOKEN_TTL, jti: randomUUID() }, passphrase);
  const refresh = signToken({ typ: 'refresh', sub: 'owner', cid: clientId, exp: now + REFRESH_TOKEN_TTL, jti: randomUUID() }, passphrase);
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL,
    refresh_token: refresh,
    scope: 'mcp',
  };
}

export function refreshTokens(refreshToken: string, clientId: string | undefined, passphrase: string): TokenResponse | null {
  const payload = verifySigned<Record<string, unknown>>(refreshToken, passphrase);
  if (!payload || payload.typ !== 'refresh' || payload.sub !== 'owner') return null;
  if (typeof payload.exp !== 'number' || payload.exp < nowSeconds()) return null;
  if (clientId && payload.cid !== clientId) return null;
  return issueTokens(typeof payload.cid === 'string' ? payload.cid : 'unknown', passphrase);
}

export function verifyAccessToken(token: string, passphrase: string): { sub: string; exp: number; cid?: string } | null {
  const payload = verifySigned<Record<string, unknown>>(token, passphrase);
  if (!payload || payload.typ !== 'access' || payload.sub !== 'owner') return null;
  if (typeof payload.exp !== 'number' || payload.exp < nowSeconds()) return null;
  return { sub: 'owner', exp: payload.exp, cid: typeof payload.cid === 'string' ? payload.cid : undefined };
}

/** Check an Authorization header. Accepts the raw passphrase or a valid OAuth access token. */
export function isAuthorizedHeader(header: string | null, passphrase: string): boolean {
  if (!header) return false;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const token = match[1].trim();
  if (!token) return false;
  if (safeTextEqual(token, passphrase)) return true;
  return verifyAccessToken(token, passphrase) !== null;
}
