import { getOrigin, jsonResponse, OAUTH_CORS_HEADERS } from '@/lib/origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ kind: string }> }): Promise<Response> {
  const { kind } = await context.params;
  const origin = getOrigin(request);

  if (kind === 'authorization') {
    return jsonResponse(
      {
        issuer: origin,
        authorization_endpoint: `${origin}/api/oauth/authorize`,
        token_endpoint: `${origin}/api/oauth/token`,
        registration_endpoint: `${origin}/api/oauth/register`,
        scopes_supported: ['mcp'],
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none'],
        code_challenge_methods_supported: ['S256', 'plain'],
        service_documentation: `${origin}/`,
      },
      200,
      OAUTH_CORS_HEADERS,
    );
  }

  if (kind === 'protected-resource') {
    return jsonResponse(
      {
        resource: `${origin}/api/mcp`,
        resource_name: 'Kine MCP',
        authorization_servers: [origin],
        scopes_supported: ['mcp'],
        bearer_methods_supported: ['header'],
        resource_documentation: `${origin}/`,
      },
      200,
      OAUTH_CORS_HEADERS,
    );
  }

  return jsonResponse({ error: 'not_found', error_description: 'Unknown metadata document.' }, 404, OAUTH_CORS_HEADERS);
}
