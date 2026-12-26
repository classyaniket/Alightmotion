import { getPassphrase, issueTokens, refreshTokens, verifyAuthCode, verifyPkce } from '@/lib/oauth';
import { jsonResponse, OAUTH_CORS_HEADERS } from '@/lib/origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function oauthError(error: string, description: string, status = 400): Response {
  return jsonResponse({ error, error_description: description }, status, OAUTH_CORS_HEADERS);
}

async function readParams(request: Request): Promise<Record<string, string>> {
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  const out: Record<string, string> = {};
  if (type.includes('application/json')) {
    const raw = (await request.json()) as unknown;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof value === 'string') out[key] = value;
      }
    }
    return out;
  }
  const form = await request.formData();
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

export async function POST(request: Request): Promise<Response> {
  const passphrase = getPassphrase();
  if (!passphrase) return oauthError('server_error', 'MCP_PASSPHRASE is not set on the server.', 503);

  let params: Record<string, string>;
  try {
    params = await readParams(request);
  } catch {
    return oauthError('invalid_request', 'Could not read the token request body.');
  }
  const grantType = params.grant_type;

  if (grantType === 'authorization_code') {
    if (!params.code) return oauthError('invalid_request', 'Missing code.');
    if (!params.redirect_uri) return oauthError('invalid_request', 'Missing redirect_uri.');
    const payload = verifyAuthCode(params.code, passphrase);
    if (!payload) return oauthError('invalid_grant', 'The authorization code is invalid or expired. Start sign-in again.');
    if (params.client_id && params.client_id !== payload.cid) return oauthError('invalid_grant', 'client_id does not match this code.');
    if (params.redirect_uri !== payload.ruri) return oauthError('invalid_grant', 'redirect_uri does not match the authorization request.');
    if (!verifyPkce(params.code_verifier, payload.cc, payload.ccm)) {
      return oauthError('invalid_grant', 'PKCE code_verifier does not match code_challenge.');
    }
    return jsonResponse(issueTokens(payload.cid, passphrase), 200, OAUTH_CORS_HEADERS);
  }

  if (grantType === 'refresh_token') {
    if (!params.refresh_token) return oauthError('invalid_request', 'Missing refresh_token.');
    const tokens = refreshTokens(params.refresh_token, params.client_id || undefined, passphrase);
    if (!tokens) return oauthError('invalid_grant', 'The refresh token is invalid or expired. Connect again.');
    return jsonResponse(tokens, 200, OAUTH_CORS_HEADERS);
  }

  return oauthError('unsupported_grant_type', 'Use grant_type=authorization_code or refresh_token.');
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: OAUTH_CORS_HEADERS });
}
