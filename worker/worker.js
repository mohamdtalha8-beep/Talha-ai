const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
]);
const MAX_BODY_BYTES = 8 * 1024 * 1024;

function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedRaw = (env.ALLOWED_ORIGINS || '').trim();
  let allowOrigin = '*';
  if (allowedRaw) {
    const allowed = allowedRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.includes('*')) allowOrigin = '*';
    else if (origin && allowed.includes(origin)) allowOrigin = origin;
    else return null;
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function withCors(response, corsHeaders) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function readJsonBody(request, corsHeaders) {
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return { error: jsonResponse({ error: { message: 'Request body too large' } }, 413, corsHeaders) };
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return { error: jsonResponse({ error: { message: 'Request body too large' } }, 413, corsHeaders) };
  }
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { error: jsonResponse({ error: { message: 'Invalid JSON body' } }, 400, corsHeaders) };
  }
}

async function handleGroq(request, env, corsHeaders) {
  if (!env.GROQ_API_KEY) {
    return jsonResponse({ error: { message: 'GROQ_API_KEY is not configured on the Worker' } }, 500, corsHeaders);
  }
  const parsed = await readJsonBody(request, corsHeaders);
  if (parsed.error) return parsed.error;
  const upstream = await fetch(GROQ_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: JSON.stringify(parsed.body),
  });
  return withCors(upstream, corsHeaders);
}

async function handleOpenAI(request, env, corsHeaders) {
  if (!env.OPENAI_API_KEY) {
    return jsonResponse({ error: { message: 'OPENAI_API_KEY is not configured on the Worker' } }, 500, corsHeaders);
  }
  const parsed = await readJsonBody(request, corsHeaders);
  if (parsed.error) return parsed.error;
  const upstream = await fetch(OPENAI_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: JSON.stringify(parsed.body),
  });
  return withCors(upstream, corsHeaders);
}

async function handleGemini(request, env, url, corsHeaders) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ error: { message: 'GEMINI_API_KEY is not configured on the Worker' } }, 500, corsHeaders);
  }
  const parsed = await readJsonBody(request, corsHeaders);
  if (parsed.error) return parsed.error;
  const payload = parsed.body && typeof parsed.body === 'object' ? { ...parsed.body } : {};
  const requestedModel = (url.searchParams.get('model') || payload.model || 'gemini-2.5-flash').trim();
  const isStream = url.searchParams.get('stream') === '1' || payload.stream === true;
  delete payload.model;
  delete payload.stream;
  if (!ALLOWED_GEMINI_MODELS.has(requestedModel)) {
    return jsonResponse({ error: { message: 'Unsupported Gemini model' } }, 400, corsHeaders);
  }
  const action = isStream ? 'streamGenerateContent?alt=sse&key=' : 'generateContent?key=';
  const endpoint = `${GEMINI_BASE}/${encodeURIComponent(requestedModel)}:${action}${encodeURIComponent(env.GEMINI_API_KEY)}`;
  const upstream = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return withCors(upstream, corsHeaders);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = buildCorsHeaders(request, env);

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse({
        ok: true,
        providers: {
          groq: Boolean(env.GROQ_API_KEY),
          gemini: Boolean(env.GEMINI_API_KEY),
          openai: Boolean(env.OPENAI_API_KEY),
        },
      }, 200, corsHeaders || {});
    }

    if (!corsHeaders) {
      return new Response(JSON.stringify({ error: { message: 'Origin not allowed' } }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (request.method !== 'POST') return jsonResponse({ error: { message: 'Method not allowed' } }, 405, corsHeaders);

    try {
      if (url.pathname === '/api/groq') return await handleGroq(request, env, corsHeaders);
      if (url.pathname === '/api/gpt') return await handleOpenAI(request, env, corsHeaders);
      if (url.pathname === '/api/gemini') return await handleGemini(request, env, url, corsHeaders);
      return jsonResponse({ error: { message: 'Not found' } }, 404, corsHeaders);
    } catch {
      return jsonResponse({ error: { message: 'Upstream request failed' } }, 502, corsHeaders);
    }
  },
};
