import { createClientId, getPassphrase } from '@/lib/oauth';
import { jsonResponse, OAUTH_CORS_HEADERS } from '@/lib/origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAllowedRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.hash) return false;
    if (url.protocol === 'https:') return true;
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')) return true;
    return false;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  const passphrase = getPassphrase();
  if (!passphrase) {
    return jsonResponse({ error: 'server_error', error_description: 'MCP_PASSPHRASE is not set on the server.' }, 503, OAUTH_CORS_HEADERS);
  }

  let body: Record<string, unknown>;
  try {
    const raw = (await request.json()) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Body must be a JSON object.');
    body = raw as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'invalid_client_metadata', error_description: 'Send a JSON body with redirect_uris.' }, 400, OAUTH_CORS_HEADERS);
  }

  const rawUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  const redirectUris: string[] = [];
  for (const item of rawUris) {
    if (typeof item !== 'string' || item.length > 600 || !isAllowedRedirect(item)) {
      return jsonResponse(
        { error: 'invalid_redirect_uri', error_description: 'Each redirect URI must be https, or http on localhost, with no #fragment.' },
        400,
        OAUTH_CORS_HEADERS,
      );
    }
    if (!redirectUris.includes(item)) redirectUris.push(item);
  }
  if (redirectUris.length === 0 || redirectUris.length > 8) {
    return jsonResponse({ error: 'invalid_redirect_uri', error_description: 'Provide 1 to 8 redirect_uris.' }, 400, OAUTH_CORS_HEADERS);
  }

  const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : 'Claude';
  const clientId = createClientId(name, redirectUris, passphrase);
  return jsonResponse(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: 'mcp',
    },
    201,
    OAUTH_CORS_HEADERS,
  );
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: OAUTH_CORS_HEADERS });
}
