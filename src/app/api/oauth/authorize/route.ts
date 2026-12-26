import { createAuthCode, getPassphrase, safeTextEqual, verifyClientId, type OAuthClientPayload } from '@/lib/oauth';
import { escapeHtml, getOrigin } from '@/lib/origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface AuthRequest {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
}

const PAGE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function validateRequest(params: URLSearchParams | FormData): { ok: true; request: AuthRequest; client: OAuthClientPayload } | { ok: false; message: string } {
  const get = (key: string): string => {
    const value = params instanceof FormData ? params.get(key) : params.get(key);
    return typeof value === 'string' ? value : '';
  };
  const clientId = get('client_id');
  const redirectUri = get('redirect_uri');
  const responseType = get('response_type') || 'code';
  const state = get('state');
  const codeChallenge = get('code_challenge');
  const rawMethod = get('code_challenge_method');
  const scope = get('scope') || 'mcp';

  if (!clientId || !redirectUri) return { ok: false, message: 'The sign-in request is missing client_id or redirect_uri. Remove the connector and add it again.' };
  if (responseType !== 'code') return { ok: false, message: 'Only response_type=code is supported.' };

  const passphrase = getPassphrase();
  if (!passphrase) return { ok: false, message: 'MCP_PASSPHRASE is not set on the server.' };
  const client = verifyClientId(clientId, passphrase);
  if (!client) return { ok: false, message: 'This client registration is not valid for this server. Remove the connector in Claude and add it again.' };
  if (!client.redirect_uris.includes(redirectUri)) return { ok: false, message: 'The redirect URI does not match this client registration.' };

  if (codeChallenge) {
    if (!/^[A-Za-z0-9._~-]{10,200}$/.test(codeChallenge)) return { ok: false, message: 'The PKCE code_challenge has a bad format.' };
    if (rawMethod && rawMethod !== 'S256' && rawMethod !== 'plain') return { ok: false, message: 'code_challenge_method must be S256 or plain.' };
  }
  const method = codeChallenge ? rawMethod || 'S256' : '';
  return {
    ok: true,
    client,
    request: { clientId, redirectUri, state, codeChallenge, codeChallengeMethod: method, scope },
  };
}

function errorPage(message: string, status: number): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kine access</title><style>${PAGE_CSS}</style></head><body><main class="card">
<div class="brand"><span class="mark">K</span><span>Kine MCP</span></div>
<h1>Could not continue</h1><p class="error">${escapeHtml(message)}</p>
<p class="muted">Go back to Claude, remove the Kine connector, and add it again. For local use, connect with the bearer passphrase instead.</p>
</main></body></html>`,
    { status, headers: PAGE_HEADERS },
  );
}

const PAGE_CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(1200px 600px at 50% -10%,#2a1a52 0%,#07080d 60%);color:#f2f4ff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.card{width:100%;max-width:420px;background:rgba(19,22,36,.92);border:1px solid rgba(255,255,255,.1);border-radius:24px;padding:26px 22px;box-shadow:0 24px 80px rgba(0,0,0,.5)}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;letter-spacing:.02em;color:#cfd5f5;margin-bottom:22px}
.mark{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;background:#d6ff4b;color:#0c1200;font-weight:900;font-size:19px}
h1{font-size:26px;line-height:1.1;margin:0 0 8px;letter-spacing:-.03em}
p{line-height:1.5;margin:0 0 16px;font-size:15px}
.muted{color:#9299b8;font-size:13px}
.error{color:#ff8fa9;background:rgba(255,79,139,.12);border:1px solid rgba(255,79,139,.3);padding:12px 14px;border-radius:14px}
label{display:block;font-size:13px;font-weight:700;color:#aeb6d8;margin:0 0 8px}
input[type=password]{width:100%;height:52px;border-radius:14px;border:1px solid rgba(255,255,255,.16);background:#0b0e19;color:#fff;padding:0 14px;font-size:17px;outline:none}
input[type=password]:focus{border-color:#d6ff4b;box-shadow:0 0 0 3px rgba(214,255,75,.18)}
button{width:100%;height:52px;margin-top:14px;border:0;border-radius:14px;background:#d6ff4b;color:#0c1200;font-weight:800;font-size:16px;cursor:pointer}
button:active{transform:scale(.99)}
.scope{margin:14px 0 18px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);font-size:13px;color:#b9c0de}
`;
void PAGE_CSS;

function consentPage(request: AuthRequest, client: OAuthClientPayload, origin: string, error?: string, status = 200): Response {
  const hidden: [string, string][] = [
    ['response_type', 'code'],
    ['client_id', request.clientId],
    ['redirect_uri', request.redirectUri],
    ['state', request.state],
    ['code_challenge', request.codeChallenge],
    ['code_challenge_method', request.codeChallengeMethod],
    ['scope', request.scope],
  ];
  const inputs = hidden
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
    .join('');
  const redirectHost = (() => {
    try {
      return new URL(request.redirectUri).host;
    } catch {
      return request.redirectUri;
    }
  })();
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Allow Kine access</title><style>${PAGE_CSS}</style></head><body><main class="card">
<div class="brand"><span class="mark">K</span><span>Kine MCP</span></div>
<h1>Allow access to Kine</h1>
<p><strong>${escapeHtml(client.name)}</strong> wants to edit motion graphics projects through this Kine server. After sign-in it returns to <strong>${escapeHtml(redirectHost)}</strong>.</p>
<div class="scope">Claude can read your project capabilities, build and edit project JSON, and make project links. The server stores nothing. Links are compressed JSON, not encrypted.</div>
${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}
<form method="post" action="/api/oauth/authorize">
${inputs}
<label for="passphrase">Kine passphrase</label>
<input id="passphrase" name="passphrase" type="password" autocomplete="current-password" required autofocus placeholder="MCP_PASSPHRASE">
<button type="submit">Allow access</button>
</form>
<p class="muted" style="margin-top:16px">Issued by ${escapeHtml(origin)}. If you did not start this from your own Claude connector, close this page.</p>
</main></body></html>`;
  return new Response(html, { status, headers: PAGE_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const passphrase = getPassphrase();
  if (!passphrase) return errorPage('MCP_PASSPHRASE is not set on the server. Add it in the hosting project settings, then redeploy.', 503);
  const url = new URL(request.url);
  const checked = validateRequest(url.searchParams);
  if (!checked.ok) return errorPage(checked.message, 400);
  return consentPage(checked.request, checked.client, getOrigin(request));
}

export async function POST(request: Request): Promise<Response> {
  const passphrase = getPassphrase();
  if (!passphrase) return errorPage('MCP_PASSPHRASE is not set on the server. Add it in the hosting project settings, then redeploy.', 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorPage('The sign-in form could not be read. Try again from Claude.', 400);
  }
  const checked = validateRequest(form);
  if (!checked.ok) return errorPage(checked.message, 400);

  const typed = form.get('passphrase');
  const candidate = typeof typed === 'string' ? typed.trim() : '';
  if (!candidate || !safeTextEqual(candidate, passphrase)) {
    return consentPage(checked.request, checked.client, getOrigin(request), 'That passphrase is not correct. Check MCP_PASSPHRASE and try again.', 401);
  }

  const code = createAuthCode(
    {
      clientId: checked.request.clientId,
      redirectUri: checked.request.redirectUri,
      codeChallenge: checked.request.codeChallenge || undefined,
      codeChallengeMethod: checked.request.codeChallengeMethod || undefined,
      scope: checked.request.scope,
    },
    passphrase,
  );
  let target: URL;
  try {
    target = new URL(checked.request.redirectUri);
  } catch {
    return errorPage('The redirect URI is not valid.', 400);
  }
  target.searchParams.set('code', code);
  if (checked.request.state) target.searchParams.set('state', checked.request.state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
