/** Public origin of this deployment, used for open links and OAuth metadata. */
export function getOrigin(req: Request): string {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env && env.trim()) return env.trim().replace(/\/+$/, '');
  const headers = req.headers;
  const forwardedHost = headers.get('x-forwarded-host');
  const host = (forwardedHost ?? headers.get('host') ?? '').split(',')[0].trim();
  const forwardedProto = headers.get('x-forwarded-proto');
  const proto = (forwardedProto ?? '').split(',')[0].trim() || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  if (!host) return 'http://localhost:3000';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

export const OAUTH_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};

export function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
