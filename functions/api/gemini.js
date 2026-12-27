const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const ALLOWED_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.0-flash']);
const MAX_BODY_BYTES = 8 * 1024 * 1024;

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.GEMINI_API_KEY) {
    return jsonError('GEMINI_API_KEY is not configured in Cloudflare Pages.', 500);
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonError('Request body too large.', 413);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return jsonError('Request body too large.', 413);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return jsonError('Invalid JSON body.', 400);
  }

  const url = new URL(request.url);
  const payload = parsed && typeof parsed === 'object' ? { ...parsed } : {};
  const model = (url.searchParams.get('model') || payload.model || 'gemini-2.5-flash').trim();
  const isStream = url.searchParams.get('stream') === '1' || payload.stream === true;
  delete payload.model;
  delete payload.stream;

  if (!ALLOWED_MODELS.has(model)) {
    return jsonError('Unsupported Gemini model.', 400);
  }

  const action = isStream ? 'streamGenerateContent?alt=sse&key=' : 'generateContent?key=';
  const endpoint = `${GEMINI_BASE}/${encodeURIComponent(model)}:${action}${encodeURIComponent(env.GEMINI_API_KEY)}`;

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const headers = new Headers(upstream.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  } catch {
    return jsonError('Failed to reach Gemini API.', 502);
  }
}
