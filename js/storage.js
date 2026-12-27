const KEYS = {
  convs: 'talha_convs',
  current: 'talha_current',
  memory: 'talha_memory',
  geminiKey: 'talha_gemini_key',
  groqKey: 'talha_groq_key',
  proxyUrl: 'talha_proxy_url',
  provider: 'talha_provider',
  tts: 'talha_tts',
  autoSpeak: 'talha_auto_speak',
  pin: 'talha_pin',
};

const LEGACY_MAP = [
  ['zaeem_convs', KEYS.convs],
  ['zaeem_current', KEYS.current],
  ['zaeem_memory', KEYS.memory],
  ['zaeem_gemini_key', KEYS.geminiKey],
  ['zaeem_groq_key', KEYS.groqKey],
  ['zaeem_tts', KEYS.tts],
  ['zaeem_pin', KEYS.pin],
];

function safeGet(key, fallback = '') {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    if (value === null || value === undefined || value === '') {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function safeJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function migrateLegacyStorage() {
  for (const [oldKey, newKey] of LEGACY_MAP) {
    try {
      const oldVal = localStorage.getItem(oldKey);
      if (oldVal !== null && localStorage.getItem(newKey) === null) {
        localStorage.setItem(newKey, oldVal);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export function loadConversations() {
  const list = safeJson(KEYS.convs, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
    .map((c) => ({
      id: c.id,
      title: typeof c.title === 'string' ? c.title : '',
      messages: c.messages,
      ts: typeof c.ts === 'number' ? c.ts : Date.now(),
    }))
    .sort((a, b) => b.ts - a.ts);
}

export function saveConversations(convs, currentId) {
  safeSet(KEYS.convs, JSON.stringify(convs));
  safeSet(KEYS.current, currentId);
}

export function clearConversations() {
  safeSet(KEYS.convs, '');
  safeSet(KEYS.current, '');
}

export function loadCurrentId() {
  return safeGet(KEYS.current, '');
}

export function loadMemory() {
  const mem = safeJson(KEYS.memory, {});
  return mem && typeof mem === 'object' ? mem : {};
}

export function saveMemory(memory) {
  safeSet(KEYS.memory, JSON.stringify(memory));
}

export function loadSettings() {
  return {
    geminiKey: safeGet(KEYS.geminiKey, '').trim(),
    groqKey: safeGet(KEYS.groqKey, '').trim(),
    proxyUrl: safeGet(KEYS.proxyUrl, '').trim(),
    provider: safeGet(KEYS.provider, 'auto'),
    tts: safeGet(KEYS.tts, 'browser'),
    autoSpeak: safeGet(KEYS.autoSpeak, '0') === '1',
    pin: safeGet(KEYS.pin, ''),
  };
}

export function saveSetting(name, value) {
  const key = KEYS[name];
  if (!key) return;
  if (typeof value === 'boolean') {
    safeSet(key, value ? '1' : '0');
  } else {
    safeSet(key, value);
  }
}
