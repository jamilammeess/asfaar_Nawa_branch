# ASFAAR NAWA API

هذا المجلد خاص بفرع نوى فقط.

## النشر من PowerShell 5.1

1. افتح PowerShell:
   `cd C:\Users\VICTUS\Desktop\asfar_management_employyes\backend`

2. تحقق من إعداد Wrangler:
   `npx wrangler whoami`

3. تحقق من قاعدة البيانات والربط:
   `npx wrangler d1 list`
   `npx wrangler deploy --dry-run --config .\wrangler.jsonc`

4. طبّق migration على قاعدة نوى فقط:
   `npx wrangler d1 migrations apply asfaar-nawa-db --remote --config .\wrangler.jsonc`

5. افحص الجداول:
   `npx wrangler d1 execute asfaar-nawa-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"`

6. انشر Worker نوى:
   `npx wrangler deploy --config .\wrangler.jsonc`

7. اختبر:
   `https://asfaar-nawa-api.<YOUR_SUBDOMAIN>.workers.dev/`
   `https://asfaar-nawa-api.<YOUR_SUBDOMAIN>.workers.dev/health/db`
   `https://asfaar-nawa-api.<YOUR_SUBDOMAIN>.workers.dev/api/pricing`
   `https://asfaar-nawa-api.<YOUR_SUBDOMAIN>.workers.dev/api/profit-shares`

لا تستبدل YOUR_SUBDOMAIN تخميناً؛ استخدم النطاق الذي يعرضه Cloudflare بعد النشر.

## ملاحظة أمنية
لا يوجد تسجيل دخول أو صلاحيات وفق طلب المشروع. لذلك أي شخص يعرف عنوان الـ API يستطيع استدعاء مسارات الكتابة، ومنها تعديل الأسعار والنسب والرحلات. فصل admin.html بعنوان مختلف ليس حماية أمنية للـ API. لا تضع بيانات سرية في الواجهة.

لا تعدّل API_BASE_URL في الواجهة إلا بعد نجاح الاختبارات.
