// Cloudflare Pages Function: same-origin proxy for every `/api/*` request.
//
// The SPA calls `/api/v1/...` on its own origin, and the backend session/CSRF
// cookies are SameSite=Lax. Proxying through Pages keeps the browser on a
// single origin while the Express API stays on its own host (for example
// Render). Set BACKEND_ORIGIN to the backend origin, without a trailing path.

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function jsonError(status, code, message) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: JSON_HEADERS,
  });
}

function resolveBackendOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;

  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch (_error) {
    return null;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (parsed.username || parsed.password) return null;

  return parsed.origin;
}

function buildForwardHeaders(request, incomingUrl) {
  const headers = new Headers(request.headers);

  // Let the platform set Host for the backend origin. Hop-by-hop headers are
  // not valid across the proxy boundary.
  headers.delete('host');
  headers.delete('connection');
  headers.delete('keep-alive');
  headers.delete('proxy-connection');
  headers.delete('transfer-encoding');
  headers.delete('upgrade');

  headers.set('x-forwarded-host', incomingUrl.host);
  headers.set('x-forwarded-proto', incomingUrl.protocol.slice(0, -1));

  // Cloudflare supplies the real client address. Overwrite any client-provided
  // X-Forwarded-For so a caller cannot spoof its address to the backend.
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) {
    headers.set('x-forwarded-for', clientIp);
  }

  return headers;
}

export async function onRequest(context) {
  const { request, env } = context;
  const backendOrigin = resolveBackendOrigin(env?.BACKEND_ORIGIN);

  if (!backendOrigin) {
    return jsonError(
      503,
      'PROXY_NOT_CONFIGURED',
      'Proxy backend belum dikonfigurasi.',
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(
    `${incomingUrl.pathname}${incomingUrl.search}`,
    backendOrigin,
  );

  try {
    const baseRequest = new Request(targetUrl.toString(), request);
    const upstreamRequest = new Request(baseRequest, {
      headers: buildForwardHeaders(request, incomingUrl),
      redirect: 'manual',
    });
    return await fetch(upstreamRequest);
  } catch (_error) {
    console.error('[api-proxy] Backend request failed.');
    return jsonError(
      502,
      'UPSTREAM_UNAVAILABLE',
      'Layanan backend tidak dapat dihubungi.',
    );
  }
}
