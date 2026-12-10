import type { VercelRequest, VercelResponse } from "./_lib/vercel.js";
import { createRecord, listRecords, type Collection } from "./_lib/storage.js";

interface TelegramMessage {
  message?: {
    chat?: { id?: number };
    from?: { id?: number };
    text?: string;
  };
}

function escapeText(value: string): string {
  return value.replace(/[<>&]/g, "");
}

async function reply(chatId: number, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");
  const result = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!result.ok) {
    throw new Error(`Telegram sendMessage failed with status ${result.status}.`);
  }
}

function parseFields(command: string): string[] {
  return command.slice(command.indexOf(" ") + 1).split("|").map((part) => part.trim());
}

async function handleCommand(
  chatId: number,
  telegramUserId: number,
  text: string,
): Promise<void> {
  const [command] = text.trim().split(/\s+/, 1);
  const adminIds = (process.env.TELEGRAM_ADMIN_IDS ?? "8334559089")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const isAdmin = adminIds.includes(String(telegramUserId));
  const studentId = (process.env.TELEGRAM_STUDENT_IDS ?? "")
    .split(",")
    .map((entry) => entry.trim().split(":"))
    .find(([, telegramId]) => telegramId === String(telegramUserId))?.[0];

  if (command === "/start" || command === "/help") {
    const common = "Sarbor University demo\n/schedule — dars jadvali\n/grades — baholar\n/attendance — davomat\n/payments — kontrakt to‘lovlari";
    const admin = "\n\nAdmin buyruqlari:\n/addlesson sana | vaqt | fan | xona | guruh | o‘qituvchi\n/grade studentId | fan | ball\n/attendance_add studentId | sana | fan | holat\n/payment studentId | summa | holat | izoh";
    await reply(chatId, `${common}${isAdmin ? admin : ""}`);
    return;
  }

  const views: Record<string, Collection> = {
    "/schedule": "schedules",
    "/grades": "grades",
    "/attendance": "attendance",
    "/payments": "payments",
  };
  if (views[command]) {
    const records = await listRecords(views[command]);
    const visible = isAdmin || views[command] === "schedules"
      ? records
      : records.filter((record) => studentId && record.studentId === studentId);
    const output = visible.slice(0, 15).map((record) =>
      Object.entries(record)
        .filter(([key]) => key !== "id" && key !== "createdAt")
        .map(([key, value]) => `${key}: ${escapeText(value)}`)
        .join(" | "),
    );
    await reply(chatId, output.length ? output.join("\n") : "Hozircha ma’lumot yo‘q.");
    return;
  }

  if (!isAdmin) {
    await reply(chatId, "Bu buyruq faqat administratorlar uchun.");
    return;
  }

  const fields = parseFields(text);
  const commands: Record<string, { collection: Collection; names: string[] }> = {
    "/addlesson": {
      collection: "schedules",
      names: ["date", "time", "subject", "room", "group", "teacher"],
    },
    "/grade": { collection: "grades", names: ["studentId", "subject", "score"] },
    "/attendance_add": {
      collection: "attendance",
      names: ["studentId", "date", "subject", "status"],
    },
    "/payment": {
      collection: "payments",
      names: ["studentId", "amount", "status", "note"],
    },
  };
  const action = commands[command];
  if (!action) {
    await reply(chatId, "Buyruq topilmadi. /help ni yuboring.");
    return;
  }
  if (fields.length !== action.names.length || fields.some((field) => !field)) {
    await reply(chatId, `Format: ${command} ${action.names.join(" | ")}`);
    return;
  }
  await createRecord(
    action.collection,
    Object.fromEntries(action.names.map((name, index) => [name, fields[index]])),
  );
  await reply(chatId, "Saqlandi. Saytdagi ma’lumotlar ham shu zahoti yangilanadi.");
}

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    response.status(405).json({ error: "Method not allowed" });
    return;
  }
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expectedSecret) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET is not configured.");
  }
  if (request.headers["x-telegram-bot-api-secret-token"] !== expectedSecret) {
    response.status(401).json({ error: "Webhook secret noto‘g‘ri." });
    return;
  }

  const update = request.body as TelegramMessage;
  const message = update?.message;
  const chatId = message?.chat?.id;
  const telegramUserId = message?.from?.id;
  const text = message?.text;
  if (typeof chatId !== "number" || typeof telegramUserId !== "number" || !text) {
    response.status(200).json({ ok: true });
    return;
  }
  await handleCommand(chatId, telegramUserId, text);
  response.status(200).json({ ok: true });
}
