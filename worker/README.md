# Cloudflare Worker Proxy لـ Talha-ai

هذا الـ Worker يحفظ مفاتيح **Groq** و **Gemini** كمتغيرات بيئة سرية على السيرفر بدل وضعها في `index.html` أو المتصفح.

## المسارات المدعومة
- `GET /health` — فحص حالة الـ Worker.
- `POST /api/groq` — يمرّر طلبات Groq (مع دعم البث `stream: true`) باستخدام `GROQ_API_KEY`.
- `POST /api/gemini` — يمرّر طلبات Gemini (`gemini-2.5-flash` أو `gemini-2.0-flash`) باستخدام `GEMINI_API_KEY`.

## خطوات النشر
من داخل مجلد `worker`:

```bash
# 1. تسجيل الدخول إلى حساب Cloudflare
npx wrangler login

# 2. إضافة المفاتيح الجديدة كأسرار (لا تنحفظ في Git)
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY

# 3. نشر الـ Worker
npx wrangler deploy
```

## ربط الـ Worker مع `index.html`
بعد النشر بيعطيك Cloudflare رابط مثل:
`https://talha-ai-proxy.<your-subdomain>.workers.dev`

ضع هذا الرابط داخل `PROXY_URL` في [index.html](../index.html) (بدون `/` في النهاية):
```js
const PROXY_URL = "https://talha-ai-proxy.<your-subdomain>.workers.dev";
```

> ملاحظة: عدّل `ALLOWED_ORIGINS` في `wrangler.toml` إذا كنت تنشر التطبيق على نطاق آخر غير `https://mohamdtalha8-beep.github.io`.
