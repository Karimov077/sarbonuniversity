import { readFile, rename, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import https from "node:https";

const root = process.cwd();

const token =
  "9035076747:AAEJH_GKDe1m9ZJKPQucNy7R0E6EjymVw-o";
const adminIds = new Set(
  "8334559089".split(",").map((id) => id.trim()),
);

const api = `https://api.telegram.org/bot${token}`;
const dataFile = join(root, "data", "university.json");

async function readDatabase() {
  try {
    const database = JSON.parse(await readFile(dataFile, "utf8"));
    database.records ??= { schedules: [], attendance: [], grades: [], payments: [] };
    database.students ??= [];
    return database;
  } catch (error) {
    if (error.code === "ENOENT") {
      return {
        sequence: 0,
        records: { schedules: [], attendance: [], grades: [], payments: [] },
        students: [],
      };
    }
    throw error;
  }
}

async function writeDatabase(database) {
  await mkdir(dirname(dataFile), { recursive: true });
  const temp = `${dataFile}.local-bot.tmp`;
  await writeFile(temp, JSON.stringify(database, null, 2), "utf8");
  await rename(temp, dataFile);
}

async function telegram(method, body) {
  const result = await new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const request = https.request(`${api}/${method}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(payload),
      },
    }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { text += chunk; });
      response.on("end", () => {
        try {
          resolve(JSON.parse(text));
        } catch (error) {
          reject(error);
        }
      });
    });
    request.on("error", reject);
    request.end(payload);
  });
  if (!result.ok) throw new Error(result.description || `${method} failed`);
  return result.result;
}

async function reply(chatId, text) {
  await telegram("sendMessage", { chat_id: chatId, text });
}

function parts(text) {
  const index = text.indexOf(" ");
  return index === -1 ? [] : text.slice(index + 1).split("|").map((part) => part.trim());
}

async function handle(message) {
  const chatId = message.chat?.id;
  const userId = String(message.from?.id ?? "");
  const text = String(message.text ?? "").trim();
  if (!chatId || !text) return;

  const command = text.split(/\s+/, 1)[0];
  const isAdmin = adminIds.has(userId);
  const database = await readDatabase();
  const account = database.students.find((student) => student.telegramId === userId);
  const studentId = account?.username;

  if (command === "/start" || command === "/help") {
    let output =
      "Sarbon University\n/schedule — dars jadvali\n/grades — baholar\n/attendance — davomat\n/payments — kontrakt to‘lovlari";
    if (isAdmin) {
      output +=
        "\n\nAdmin buyruqlari:\n/addstudent login | parol | telegramId\n/addlesson sana | vaqt | fan | xona | guruh | o‘qituvchi\n/grade studentId | fan | ball\n/attendance_add studentId | sana | fan | holat\n/payment studentId | summa | holat | izoh";
    }
    await reply(chatId, output);
    return;
  }

  const views = {
    "/schedule": "schedules",
    "/grades": "grades",
    "/attendance": "attendance",
    "/payments": "payments",
  };
  if (views[command]) {
    const collection = views[command];
    const records =
      isAdmin || collection === "schedules"
        ? database.records[collection]
        : database.records[collection].filter((record) => record.studentId === studentId);
    const output = records.slice(0, 15).map((record) =>
      Object.entries(record)
        .filter(([key]) => key !== "id" && key !== "createdAt")
        .map(([key, value]) => `${key}: ${String(value)}`)
        .join(" | "),
    );
    await reply(chatId, output.length ? output.join("\n") : "Hozircha ma’lumot yo‘q.");
    return;
  }

  if (!isAdmin) {
    await reply(chatId, "Bu buyruq faqat administratorlar uchun.");
    return;
  }

  const fields = parts(text);
  if (command === "/addstudent") {
    if (fields.length < 2 || fields.length > 3 || fields.some((field) => !field)) {
      await reply(chatId, "Format: /addstudent login | parol | telegramId");
      return;
    }
    if (database.students.some((student) => student.username === fields[0])) {
      await reply(chatId, "Bu talaba logini allaqachon mavjud.");
      return;
    }
    database.students.push({
      username: fields[0],
      password: fields[1],
      telegramId: fields[2] || undefined,
      createdAt: new Date().toISOString(),
    });
    await writeDatabase(database);
    await reply(chatId, "Talaba akkaunti ochildi.");
    return;
  }

  const actions = {
    "/addlesson": ["schedules", ["date", "time", "subject", "room", "group", "teacher"]],
    "/grade": ["grades", ["studentId", "subject", "score"]],
    "/attendance_add": ["attendance", ["studentId", "date", "subject", "status"]],
    "/payment": ["payments", ["studentId", "amount", "status", "note"]],
  };
  const action = actions[command];
  if (!action) {
    await reply(chatId, "Buyruq topilmadi. /help ni yuboring.");
    return;
  }
  const [collection, names] = action;
  if (fields.length !== names.length || fields.some((field) => !field)) {
    await reply(chatId, `Format: ${command} ${names.join(" | ")}`);
    return;
  }
  database.records[collection].push({
    ...Object.fromEntries(names.map((name, index) => [name, fields[index]])),
    id: String(++database.sequence),
    createdAt: new Date().toISOString(),
  });
  await writeDatabase(database);
  await reply(chatId, "Saqlandi.");
}

await telegram("deleteWebhook", { drop_pending_updates: true });
console.log("Sarbon Telegram bot polling boshlandi.");

let offset = 0;
while (true) {
  try {
    const updates = await telegram("getUpdates", {
      offset,
      timeout: 30,
      allowed_updates: ["message"],
    });
    for (const update of updates) {
      offset = update.update_id + 1;
      if (update.message) await handle(update.message);
    }
  } catch (error) {
    console.error(error.message);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
