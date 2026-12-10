# Sarbor University demo

Sayt va Telegram bot uchun hozircha lokal JSON fayl (`data/university.json`) ishlatish mumkin. Ikkala API ham shu fayldan o‘qiydi va unga yozadi, shuning uchun lokal demo ichida ma’lumotlar sinxron bo‘ladi. Fayl birinchi yozuvda avtomatik yaratiladi va `.gitignore` sabab repozitoriyga qo‘shilmaydi.

**Muhim:** Vercel serverless fayl tizimi vaqtinchalik va instansiyalar o‘rtasida umumiy emas. Shu sababli Vercel’da JSON yoki `localStorage` orqali saqlangan ma’lumotlar ishonchli saqlanmaydi. Lokal JSON rejimi Vercel deployment’da ataylab bloklanadi; Vercel’da ishlatish uchun Upstash kabi doimiy tashqi saqlash xizmati kerak. Brauzer `localStorage`’i Telegram bot bilan ma’lumot almasha olmaydi.

## Lokal demo

`.env` fayli shart emas. Lokal ishga tushirishda shell environment variable’lariga `ADMIN_PASSWORD`, `STUDENT_USERNAME`, `STUDENT_PASSWORD`, 32+ belgili `SESSION_SECRET` ni kiriting. Botni lokal test qilishda `TELEGRAM_BOT_TOKEN` va `TELEGRAM_WEBHOOK_SECRET` ham kerak. JSON storage lokal rejimda avtomatik tanlanadi.

## Vercel sozlamalari

1. Upstash Console’da Redis database yarating va REST URL hamda tokenini oling. Vercel’da `STORAGE_DRIVER=redis` qilib sozlang.
2. Chatda yuborilgan bot tokeni oshkor bo‘lgan deb hisoblang: BotFather’da revoke qiling va yangisini oling.
3. Loyihani GitHub’ga joylang va Vercel’da import qiling. Framework preset: **Other**, Root Directory: `.`, Build Command: `npm run build`, Output Directory: `public`. `vercel.json` ham `public` papkasini belgilaydi.
4. Vercel Project → Settings → Environment Variables bo‘limida `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ADMIN_PASSWORD`, `STUDENT_USERNAME`, `STUDENT_PASSWORD`, `SESSION_SECRET` va `STORAGE_DRIVER=redis` ni sozlang. `SESSION_SECRET` kamida 32 belgili, parollar kuchli bo‘lsin. `ADMIN_USERNAME` belgilanmasa `nigninaad` ishlatiladi. Telegram admin ID standart holatda `8334559089`; qo‘shimcha adminlar uchun `TELEGRAM_ADMIN_IDS` ni sozlang.
5. Redeploy qiling. Sayt root domenida, API `/api` ostida xizmat qiladi.
6. Webhook’ni o‘rnating (token va URL’ni o‘z muhitida kiriting; maxfiy tokenni terminal tarixiga kiritmang):

   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<VERCEL-DOMEN>/api/telegram&secret_token=<TELEGRAM_WEBHOOK_SECRET>`

   Telegram webhook `secret_token` 1–256 belgidan iborat lotin harflari, raqamlar, `_` yoki `-` qabul qiladi. Sozlagach BotFather bergan botga `/start` yuboring.

`.env` faylisiz ishlash mumkin: Vercel Environment Variables alohida `.env` fayli emas. Bot tokeni va admin parolini source code’ga yozmang; yangi token va kuchli parolni Vercel sozlamalariga kiriting.

## Demo rollari va funksiyalar

- Sayt rollari faqat `admin` va `student`. Admin login/paroli faqat server muhit o‘zgaruvchilaridan tekshiriladi; talaba ham alohida login/parol bilan kiradi.
- Admin saytda dars jadvali, davomat, baho va kontrakt to‘lovlarini qo‘sha/o‘chira oladi.
- Talaba jadvalni, faqat o‘z loginiga tegishli davomat/baho/to‘lovlarni ko‘radi. Talaba loginini yozuvlarda `studentId` sifatida aynan kiriting.
- Talaba Telegram akkauntini ham o‘z yozuvlariga bog‘lash uchun `TELEGRAM_STUDENT_IDS` ni `student-login:telegram-user-id` shaklida sozlang (bir nechta juftlikni vergul bilan ajrating).
- Telegram: `/schedule`, `/grades`, `/attendance`, `/payments`.
- Admin Telegram buyruqlari (maydonlarni `|` bilan ajrating):
  - `/addlesson 2026-09-01 | 09:00 | Matematika | 201-xona | 101-guruh | Aliyev`
  - `/grade student1 | Matematika | 5`
  - `/attendance_add student1 | 2026-09-01 | Matematika | bor`
  - `/payment student1 | 12000000 | kutilmoqda | 1-semestr`

Bu demo versiyada to‘lovlar faqat qayd sifatida yuritiladi; haqiqiy to‘lov integratsiyasi, ishlab chiqarish darajasidagi audit va adminlar uchun alohida akkaunt boshqaruvi kiritilmagan.
