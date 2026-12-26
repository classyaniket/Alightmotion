import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createKineMcpServer } from '@/lib/mcp-server';
import { getPassphrase, isAuthorizedHeader } from '@/lib/oauth';
import { getOrigin } from '@/lib/origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function jsonError(message: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: status === 401 ? -32001 : -32000, message } }),
    {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...headers,
      },
    },
  );
}

async function handle(request: Request): Promise<Response> {
  const passphrase = getPassphrase();
  if (!passphrase) {
    return jsonError('Kine MCP is not configured. Set MCP_PASSPHRASE in the server environment (for example Vercel Project Settings > Environment Variables).', 503);
  }

  const origin = getOrigin(request);
  if (!isAuthorizedHeader(request.headers.get('authorization'), passphrase)) {
    return jsonError(
      'Unauthorized. Send Authorization: Bearer <MCP_PASSPHRASE>, or connect the Claude custom connector through OAuth and enter the passphrase when asked.',
      401,
      {
        'WWW-Authenticate': `Bearer realm="kine-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`,
      },
    );
  }

  const server = createKineMcpServer(origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 2 * 1024 * 1024,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    // Stateless: each request gets a fresh server and transport, so close them after the reply is built.
    void server.close().catch(() => undefined);
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID',
      'Access-Control-Max-Age': '86400',
    },
  });
}
