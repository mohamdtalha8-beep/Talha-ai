# Talha AI (v2)

مساعد ذكاء اصطناعي عربي سريع بتصميم PWA للجوال والكمبيوتر، يعمل بدون خطوة build ويدعم **Gemini** و **Groq** مع بث مباشر (Streaming) وحفظ المحادثات محلياً.

## المميزات
- واجهة عربية RTL متجاوبة (شريط جانبي على الكمبيوتر + قائمة منزلقة على الجوال).
- **إدارة المحادثات:** بحث، محادثة جديدة، تبديل، إعادة تسمية، حذف، وتصدير JSON.
- **بث مباشر حقيقي (Streaming)** لكل من Gemini 2.5 Flash و Groq GPT-OSS 120B مع زر **إيقاف** و **إعادة التوليد**.
- **تنسيق Markdown آمن** مع كتل كود وزر **نسخ** سريع لكل كود.
- **وسائط وأوامر:** تحليل الصور (معرض/كاميرا)، إرفاق ملفات نصية، توليد الصور (`ارسم ...`)، ترجمة (`ترجم ...`)، واستخراج النص OCR (`استخرج النص`).
- **الخصوصية والصوت:** محادثة خاصة، قفل PIN بـ 4 أرقام، إدخال صوتي ونطق للردود.
- **مرونة المفاتيح:** يعمل تلقائياً مع Cloudflare Pages Functions، أو Cloudflare Worker، أو مفاتيح محفوظة محلياً في المتصفح (`localStorage`).

## هيكلة المشروع
```text
├── index.html              # الواجهة الأساسية
├── manifest.json           # إعدادات PWA
├── icon.svg                # الشعار
├── sw.js                   # Service Worker للتخزين المؤقت الآمن
├── css/style.css           # نظام التصميم
├── js/                     # وحدات التطبيق (config, storage, markdown, voice, api, app)
├── functions/api/          # Cloudflare Pages Functions (health, groq, gemini)
└── worker/                 # Cloudflare Worker بديل عند النشر على GitHub Pages
```

## طرق التشغيل والنشر

### 1. Cloudflare Pages (موصى به — استضافة + حماية المفاتيح في مكان واحد)
1. اربط المستودع مع **Cloudflare Pages** (بدون أمر Build، ومجلد الخرج `/`).
2. من إعدادات المشروع ← **Settings → Environment variables** أضف:
   - `GEMINI_API_KEY`
   - `GROQ_API_KEY`
3. أعد النشر. سيكتشف التطبيق `/api` تلقائياً ولن يحتاج الزوار لإدخال أي مفتاح.

### 2. GitHub Pages + Cloudflare Worker
- انشر مجلد `worker/` باتباع الخطوات في [worker/README.md](worker/README.md).
- افتح إعدادات التطبيق ← ضع رابط الـ Worker في خانة **رابط Cloudflare Worker**.

### 3. الاستخدام السريع بدون Backend
- افتح التطبيق ← **الإعدادات والمفاتيح** ← أدخل مفتاح Gemini و/أو Groq. تُحفظ المفاتيح محلياً في متصفحك فقط ولا تُرفع إلى GitHub.