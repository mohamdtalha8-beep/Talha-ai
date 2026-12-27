export const APP_NAME = 'Talha AI';

// Optional Cloudflare Worker proxy URL (leave empty to auto-detect Cloudflare Pages /api/* or use localStorage keys).
export const DEFAULT_PROXY_URL = '';

export const GEMINI_MODEL = 'gemini-2.5-flash';
export const GEMINI_VISION_MODEL = 'gemini-2.0-flash';
export const GROQ_TEXT_MODEL = 'openai/gpt-oss-120b';
export const GROQ_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'qwen/qwen2.5-vl-72b-instruct',
];

export const PROVIDERS = {
  auto: 'تلقائي (Gemini / Groq)',
  gemini: 'Gemini 2.5 Flash',
  groq: 'Groq GPT-OSS 120B',
};

export const TTS_ENGINES = {
  browser: 'المتصفح',
  edge: 'صوت طبيعي',
};

export const SYSTEM_PROMPT =
  'أنت مساعد ذكي اسمه Talha AI. أجب بنفس لغة المستخدم بوضوح وإيجاز ودقة. استخدم تنسيق Markdown عندما يساعد ذلك.';
