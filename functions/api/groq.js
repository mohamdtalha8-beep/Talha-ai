const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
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
  if (!env.GROQ_API_KEY) {
    return jsonError('GROQ_API_KEY is not configured in Cloudflare Pages.', 500);
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonError('Request body too large.', 413);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return jsonError('Request body too large.', 413);
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError('Invalid JSON body.', 400);
  }

  try {
    const upstream = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
      },
      body: JSON.stringify(body),
    });

    const headers = new Headers(upstream.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  } catch {
    return jsonError('Failed to reach Groq API.', 502);
  }
}
