import {
  DEFAULT_PROXY_URL,
  GEMINI_MODEL,
  GEMINI_VISION_MODEL,
  GROQ_TEXT_MODEL,
  OPENAI_MODEL,
  OPENAI_API_KEY,
  GROQ_VISION_MODELS,
  SYSTEM_PROMPT,
} from './config.js';

const GROQ_DIRECT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const OPENAI_DIRECT_URL = 'https://api.openai.com/v1/chat/completions';
const GEMINI_DIRECT_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

export function resolveProxyBase(settings, pagesBackend) {
  const configured = normalizeBaseUrl(settings.proxyUrl || DEFAULT_PROXY_URL);
  if (configured) return configured;
  if (pagesBackend?.ok) return '';
  return null;
}

export async function detectPagesBackend() {
  if (!location.protocol.startsWith('http')) {
    return { ok: false, providers: { groq: false, gemini: false, openai: false } };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch('./api/health', { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, providers: { groq: false, gemini: false, openai: false } };
    const data = await res.json().catch(() => null);
    if (data && data.ok === true) {
      return {
        ok: true,
        providers: {
          groq: Boolean(data.providers?.groq),
          gemini: Boolean(data.providers?.gemini),
          openai: Boolean(data.providers?.openai),
        },
      };
    }
  } catch {}
  return { ok: false, providers: { groq: false, gemini: false, openai: false } };
}

export function hasAnyProvider(settings, pagesBackend) {
  if (normalizeBaseUrl(settings.proxyUrl || DEFAULT_PROXY_URL)) return true;
  if (pagesBackend?.ok && (pagesBackend.providers.groq || pagesBackend.providers.gemini || pagesBackend.providers.openai)) return true;
  return Boolean(settings.geminiKey || settings.groqKey || settings.openaiKey || OPENAI_API_KEY);
}

async function readErrorMessage(response) {
  const data = await response.json().catch(() => null);
  return data?.error?.message || `HTTP ${response.status}`;
}

function buildSystemPrompt(memory) {
  const name = memory?.name ? `\nاسم المستخدم: ${memory.name}` : '';
  return SYSTEM_PROMPT + name;
}

export async function streamGemini({ history, prompt, memory, settings, pagesBackend, signal, onChunk }) {
  const proxyBase = resolveProxyBase(settings, pagesBackend);
  const usingProxy = proxyBase !== null;
  let url;
  if (usingProxy) {
    url = `${proxyBase}/api/gemini?model=${encodeURIComponent(GEMINI_MODEL)}&stream=1`;
  } else {
    const key = (settings.geminiKey || '').trim();
    if (!key) throw new Error('لم يتم إدخال مفتاح Gemini.');
    url = `${GEMINI_DIRECT_BASE}/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
  }
  const contents = [
    ...history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: prompt }] },
  ];
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      system_instruction: { parts: [{ text: buildSystemPrompt(memory) }] },
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
    }),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const contentType = res.headers.get('content-type') || '';
  if (!res.body || contentType.includes('application/json')) {
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    if (!text) throw new Error('لم يرجّع Gemini نصاً.');
    onChunk(text);
    return text;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload);
        const piece = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
        if (piece) { full += piece; onChunk(full); }
      } catch {}
    }
  }
  if (!full.trim()) throw new Error('لم يرجّع Gemini نصاً.');
  return full;
}

export async function callGroq(body, { settings, pagesBackend, stream = false, signal } = {}) {
  const proxyBase = resolveProxyBase(settings, pagesBackend);
  const usingProxy = proxyBase !== null;
  const headers = { 'Content-Type': 'application/json' };
  let url = GROQ_DIRECT_URL;
  if (usingProxy) {
    url = `${proxyBase}/api/groq`;
  } else {
    const key = (settings.groqKey || '').trim();
    if (!key) throw new Error('لم يتم إدخال مفتاح Groq.');
    headers.Authorization = `Bearer ${key}`;
  }
  const res = await fetch(url, { method: 'POST', headers, signal, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  return stream ? res : res.json();
}

export async function streamGroq({ history, prompt, memory, settings, pagesBackend, signal, onChunk }) {
  const res = await callGroq({
    model: GROQ_TEXT_MODEL,
    messages: [
      { role: 'system', content: buildSystemPrompt(memory) },
      ...history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: prompt },
    ],
    temperature: 0.7,
    max_tokens: 2048,
    stream: true,
  }, { settings, pagesBackend, stream: true, signal });

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') continue;
      try {
        const delta = JSON.parse(dataStr).choices?.[0]?.delta?.content || '';
        if (delta) { full += delta; onChunk(full); }
      } catch {}
    }
  }
  if (!full.trim()) throw new Error('لم يرجّع Groq نصاً.');
  return full;
}

export async function streamOpenAI({ history, prompt, memory, settings, pagesBackend, signal, onChunk }) {
  const proxyBase = resolveProxyBase(settings, pagesBackend);
  const usingProxy = proxyBase !== null;
  const headers = { 'Content-Type': 'application/json' };
  let url = OPENAI_DIRECT_URL;
  if (usingProxy) {
    url = `${proxyBase}/api/gpt`;
  } else {
    const key = (settings.openaiKey || OPENAI_API_KEY || '').trim();
    if (!key) throw new Error('لم يتم إدخال مفتاح OpenAI.');
    headers.Authorization = `Bearer ${key}`;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages: [
        { role: 'system', content: buildSystemPrompt(memory) },
        ...history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: prompt },
      ],
      temperature: 0.7,
      max_tokens: 2048,
      stream: true,
    }),
  });
  if (!res.ok) throw new Error(await readErrorMessage(res));
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') continue;
      try {
        const delta = JSON.parse(dataStr).choices?.[0]?.delta?.content || '';
        if (delta) { full += delta; onChunk(full); }
      } catch {}
    }
  }
  if (!full.trim()) throw new Error('لم يرجّع GPT نصاً.');
  return full;
}

export async function generateReply(opts) {
  const { settings, pagesBackend, onProvider } = opts;
  const mode = settings.provider || 'auto';

  if (mode === 'gemini') {
    onProvider?.('Gemini 2.5 Flash');
    return { text: await streamGemini(opts), modelLabel: 'Gemini 2.5 Flash' };
  }
  if (mode === 'groq') {
    onProvider?.('Groq GPT-OSS 120B');
    return { text: await streamGroq(opts), modelLabel: 'Groq GPT-OSS 120B' };
  }
  if (mode === 'gpt') {
    onProvider?.('GPT-4o mini');
    return { text: await streamOpenAI(opts), modelLabel: 'GPT-4o mini' };
  }

  if (!hasAnyProvider(settings, pagesBackend)) {
    throw new Error('لا يوجد مفتاح API أو رابط Proxy مضبوط. افتح الإعدادات لإضافة مفتاح Gemini أو Groq أو GPT أو رابط Cloudflare Worker.');
  }

  const errors = [];
  try {
    onProvider?.('GPT-4o mini');
    const text = await streamOpenAI(opts);
    return { text, modelLabel: 'GPT-4o mini' };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    errors.push(`GPT: ${err.message}`);
  }
  try {
    onProvider?.('Gemini 2.5 Flash');
    const text = await streamGemini(opts);
    return { text, modelLabel: 'Gemini 2.5 Flash' };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    errors.push(`Gemini: ${err.message}`);
  }
  try {
    onProvider?.('Groq GPT-OSS 120B');
    const text = await streamGroq(opts);
    return { text, modelLabel: 'Groq GPT-OSS 120B' };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    errors.push(`Groq: ${err.message}`);
  }
  throw new Error(errors.join(' | '));
}

export function compressImage(dataUrl, maxSize = 1024) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        if (width > height) { height = Math.round((height * maxSize) / width); width = maxSize; }
        else { width = Math.round((width * maxSize) / height); height = maxSize; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function analyzeImage({ imgDataUrl, prompt, memory, settings, pagesBackend, signal }) {
  const sys = buildSystemPrompt(memory);
  const errors = [];
  for (const model of GROQ_VISION_MODELS) {
    try {
      const json = await callGroq({
        model,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: imgDataUrl } }] },
        ],
        temperature: 0.7,
        max_tokens: 1500,
      }, { settings, pagesBackend, signal });
      const text = json.choices?.[0]?.message?.content || '';
      if (text.trim()) return { text, modelLabel: model.split('/').pop() };
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      errors.push(`Groq: ${err.message}`);
    }
  }
  try {
    const proxyBase = resolveProxyBase(settings, pagesBackend);
    const usingProxy = proxyBase !== null;
    let url;
    if (usingProxy) url = `${proxyBase}/api/gemini?model=${encodeURIComponent(GEMINI_VISION_MODEL)}`;
    else {
      const key = (settings.geminiKey || '').trim();
      if (!key) throw new Error('لم يتم إدخال مفتاح Gemini.');
      url = `${GEMINI_DIRECT_BASE}/${GEMINI_VISION_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
    }
    const base64 = imgDataUrl.split(',')[1];
    const mime = (imgDataUrl.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: base64 } }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 1500 },
      }),
    });
    if (res.ok) {
      const json = await res.json();
      const text = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      if (text) return { text, modelLabel: 'Gemini Vision' };
    } else errors.push(`Gemini: ${await readErrorMessage(res)}`);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    errors.push(`Gemini: ${err.message}`);
  }
  try {
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: 'openai',
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: imgDataUrl } }] },
        ],
        max_tokens: 1500,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      const text = json.choices?.[0]?.message?.content || '';
      if (text.trim()) return { text, modelLabel: 'Pollinations Vision' };
    }
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    errors.push(`Pollinations: ${err.message}`);
  }
  throw new Error(`تعذر تحليل الصورة. ${errors.slice(0, 3).join(' | ')}`);
}

export async function translateText(text, targetLang = 'ar') {
  try {
    const pair = targetLang === 'ar' ? 'en|ar' : 'ar|en';
    const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${pair}`);
    const json = await res.json();
    return json.responseData?.translatedText || null;
  } catch { return null; }
}

export async function generateImage(prompt, { settings, pagesBackend }) {
  let enPrompt = prompt;
  try {
    const tr = await callGroq({
      model: GROQ_TEXT_MODEL,
      messages: [
        { role: 'system', content: 'Translate the Arabic image description to English accurately, keeping all visual details. Return ONLY the English prompt.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
      max_tokens: 200,
    }, { settings, pagesBackend });
    const text = (tr.choices?.[0]?.message?.content || '').trim();
    if (text && text.length > 2 && /^[a-zA-Z]/.test(text)) enPrompt = text;
  } catch {}
  if (enPrompt === prompt) {
    const tr = await translateText(prompt, 'en');
    if (tr && tr.length > 2 && /^[a-zA-Z]/.test(tr)) enPrompt = tr;
  }
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(`${enPrompt}, realistic style, high quality, detailed`)}?width=768&height=768&nologo=true&model=flux`;
  await new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);
    img.crossOrigin = 'anonymous';
    img.onload = () => { clearTimeout(timer); resolve(); };
    img.onerror = () => { clearTimeout(timer); reject(new Error('image_load_failed')); };
    img.src = url;
  });
  return url;
}

let tesseractPromise = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractPromise) return tesseractPromise;
  tesseractPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => { tesseractPromise = null; reject(new Error('تعذر تحميل محرك OCR.')); };
    document.head.appendChild(s);
  });
  return tesseractPromise;
}

export async function runOCR(imgDataUrl) {
  const Tesseract = await loadTesseract();
  const { data } = await Tesseract.recognize(imgDataUrl, 'ara+eng', { logger: () => {} });
  return (data?.text || '').trim();
}
