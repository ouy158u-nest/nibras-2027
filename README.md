# نبراس — Cloudflare Pages port

نسخة من موقع نبراس العام (تالتة ثانوي 2027) مهيأة للنشر على Cloudflare Pages،
لأن Netlify مش واصل من شبكات المستخدم في مصر (الواي فاي والداتا بيعملوا timeout).
الكود هو نفسه مشروع Netlify بالظبط — اتنقل من `~/workspace/nibras-public/` من غير أي تعديل
في الواجهة أو في منطق السيرفر؛ الفرق الوحيد هو طبقة التكييف (adapter) بتاعة Cloudflare.

## بنية المشروع

```
nibras-cloudflare/
├── public/                 # نسخة طبق الأصل من public/ في مشروع Netlify (الواجهة)
│   ├── index.html
│   ├── app.js              # بيكلم /api/ask و /api/models و /api/official و /api/score
│   ├── questions.json
│   └── demo-photo.jpg
├── api/                    # نسخة طبق الأصل من api/ في مشروع Netlify (منطق السيرفر)
│   ├── _bank.js _key.js _providers.js _questions.js _registry.js
│   └── ask.js models.js official.js score.js   # Vercel-style handlers: (req, res)
└── functions/
    └── api/
        ├── _adapter.js     # محوّل مشترك: Vercel-style handler ←→ Cloudflare Pages Function
        ├── ask.js          # POST /api/ask
        ├── models.js       # POST /api/models
        ├── official.js     # POST /api/official
        └── score.js        # POST /api/score
```

- مفيش خطوة بناء (no build step) ولا `_redirects`: ملفات `functions/api/*.js`
  بتخدم `/api/*` تلقائيًا على Cloudflare Pages.
- ملف `_adapter.js` موديول استيراد بس (مش بيصدّر `onRequest` واسمه بيبدأ بـ `_`)
  فمش بيتحول لـ route.
- المفاتيح بتتقرا من `process.env` زي ما هي، والـ adapter بيحطها من `context.env`
  قبل كل طلب (`globalThis.process = { env: { ...context.env } }`) — لأن Workers
  معندهمش `process.env` أصلًا.

## النشر (من سطر الأوامر)

```bash
# أول مرة: تثبيت Wrangler وتسجيل الدخول (بيفتح المتصفح للتفويض)
npm install -g wrangler
wrangler login
```

> ملحوظة 2026-12-05: تفويض Wrangler من المتصفح السحابي مستحيل حاليًا — تحقق
> Cloudflare (Turnstile) بيرفض شبكة المتصفح السحابي في كل المحاولات
> (تسجيل دخول + OAuth، بمتصفحين وبالكوكيز). البديل: API token من الداشبورد
> على جهاز المستخدم (قالب «Edit Cloudflare Workers» — مبيحتاجش Zone).
> Account ID (من رابط الداشبورد): `9e65cfcd6362edeb0140e088972b0c49`

```bash
# النشر بالتوكن (من غير wrangler login)
export CLOUDFLARE_API_TOKEN="<token from secure vault>"
export CLOUDFLARE_ACCOUNT_ID=9e65cfcd6362edeb0140e088972b0c49
cd ~/workspace/nibras-cloudflare
npx wrangler pages deploy public --project-name nibras-2027

# المفاتيح كـ secrets (تتكتب مرة واحدة، ومش بتتخزن في الكود أبدًا)
echo -n "$GROQ_API_KEY" | npx wrangler pages secret put GROQ_API_KEY --project-name nibras-2027
echo -n "$GEMINI_API_KEY" | npx wrangler pages secret put GEMINI_API_KEY --project-name nibras-2027
# HF_TOKEN اختياري (نماذج Hugging Face محتاجة رصيد Inference مدفوع أصلًا)
# wrangler pages secret put HF_TOKEN --project-name nibras-2027
```

بعد النشر، اللينك الدائم: **https://nibras-2027.pages.dev**

## ملاحظات

- لو عدّلت حاجة في `public/` أو `api/` أو `functions/`، أعد النشر بنفس أمر
  `wrangler pages deploy` — الـ secrets بتفضل زي ما هي.
- حد Cloudflare Pages المجاني: 100,000 طلب/يوم للـ Functions — كافي جدًا للاستخدام ده.
- المشروع الأصلي على Netlify (`~/workspace/nibras-public/`) متلمسش ولسه شغال
  على https://nibras-2027.netlify.app — النسخة دي مراية إضافية مش بديل يمسح الأصل.
