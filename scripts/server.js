import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";

const root = process.cwd();
const publicDir = join(root, "public");
const dataFile = join(root, "data", "university.json");

const ADMIN_USERNAME = "niginaad";
const ADMIN_PASSWORD = "nigina01042009";
const SESSION_SECRET =
  "sarbon-university-demo-session-secret-2026";

const collections = ["schedules", "attendance", "grades", "payments"];
const requiredFields = {
  schedules: ["date", "time", "subject", "room", "group", "teacher"],
  attendance: ["studentId", "date", "subject", "status"],
  grades: ["studentId", "subject", "score"],
  payments: ["studentId", "amount", "status", "note"],
};

function emptyDatabase() {
  return {
    sequence: 0,
    records: { schedules: [], attendance: [], grades: [], payments: [] },
    students: [],
  };
}

async function readDatabase() {
  try {
    const database = JSON.parse(await readFile(dataFile, "utf8"));
    database.records ??= emptyDatabase().records;
    database.students ??= [];
    return database;
  } catch (error) {
    if (error.code === "ENOENT") return emptyDatabase();
    throw error;
  }
}

async function writeDatabase(database) {
  await mkdir(dirname(dataFile), { recursive: true });
  const temp = `${dataFile}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(database, null, 2), "utf8");
  await rename(temp, dataFile);
}

function safeEqual(left, right) {
  const a = createHmac("sha256", "sarbon-login-check").update(left).digest();
  const b = createHmac("sha256", "sarbon-login-check").update(right).digest();
  return a.length === b.length && timingSafeEqual(a, b);
}

function sign(payload) {
  return createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
}

function createSession(username, role) {
  const payload = Buffer.from(JSON.stringify({
    username,
    role,
    expiresAt: Date.now() + 8 * 60 * 60 * 1000,
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function getSession(request) {
  const cookie = request.headers.cookie;
  if (!cookie) return null;
  const value = cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith("sarbon_session="));
  if (!value) return null;
  const token = value.slice("sarbon_session=".length);
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  const expected = Buffer.from(sign(payload), "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof user.username !== "string" || !["admin", "student"].includes(user.role)) return null;
    if (typeof user.expiresAt !== "number" || user.expiresAt <= Date.now()) return null;
    return user;
  } catch {
    return null;
  }
}

function setCookie(response, token) {
  response.setHeader("Set-Cookie", token
    ? `sarbon_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`
    : "sarbon_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
}

async function readJson(request) {
  if (!["POST", "PUT", "PATCH"].includes(request.method)) return null;
  let body = "";
  for await (const chunk of request) body += chunk;
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    return null;
  }
}

function send(response, status, body) {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(JSON.stringify(body));
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const path = url.pathname;

    if (path === "/api/auth/login" && request.method === "POST") {
      const input = await readJson(request);
      if (!input || typeof input.username !== "string" || typeof input.password !== "string") {
        send(response, 400, { error: "Login ma’lumotlari kiritilmadi." });
        return;
      }
      const database = await readDatabase();
      let valid = false;
      if (input.role === "admin") {
        valid =
          safeEqual(input.username, ADMIN_USERNAME) &&
          safeEqual(input.password, ADMIN_PASSWORD);
      } else if (input.role === "student") {
        const student = database.students.find((item) => item.username === input.username);
        valid = Boolean(student && safeEqual(input.password, student.password));
      }
      if (!valid) {
        send(response, 401, { error: "Login yoki parol noto‘g‘ri." });
        return;
      }
      setCookie(response, createSession(input.username, input.role));
      send(response, 200, { user: { username: input.username, role: input.role } });
      return;
    }

    if (path === "/api/auth/logout" && request.method === "POST") {
      setCookie(response, null);
      send(response, 200, { ok: true });
      return;
    }

    if (path === "/api/auth/me" && request.method === "GET") {
      const user = getSession(request);
      if (!user) {
        send(response, 401, { error: "Tizimga kiring." });
        return;
      }
      send(response, 200, { user: { username: user.username, role: user.role } });
      return;
    }

    if (path === "/api/auth/users") {
      const user = getSession(request);
      if (!user || user.role !== "admin") {
        send(response, 403, { error: "Bu amal faqat administrator uchun." });
        return;
      }
      const database = await readDatabase();
      if (request.method === "GET") {
        send(response, 200, {
          students: database.students.map(({ password, ...student }) => student),
        });
        return;
      }
      if (request.method === "POST") {
        const input = await readJson(request);
        if (!input || typeof input.username !== "string" || typeof input.password !== "string") {
          send(response, 400, { error: "Login va parol kiritilishi shart." });
          return;
        }
        const username = input.username.trim();
        const password = input.password;
        if (!username || !password) {
          send(response, 400, { error: "Login va parol bo‘sh bo‘lmasligi kerak." });
          return;
        }
        if (database.students.some((student) => student.username === username)) {
          send(response, 409, { error: "Bu talaba logini allaqachon mavjud." });
          return;
        }
        const student = {
          username,
          password,
          telegramId: typeof input.telegramId === "string" && input.telegramId.trim()
            ? input.telegramId.trim()
            : undefined,
          createdAt: new Date().toISOString(),
        };
        database.students.push(student);
        await writeDatabase(database);
        const { password: _password, ...safeStudent } = student;
        send(response, 201, { student: safeStudent });
        return;
      }
      if (request.method === "DELETE") {
        const username = url.searchParams.get("username");
        if (!username) {
          send(response, 400, { error: "Talaba logini noto‘g‘ri." });
          return;
        }
        database.students = database.students.filter((student) => student.username !== username);
        await writeDatabase(database);
        send(response, 200, { ok: true });
        return;
      }
    }

    const dataMatch = path.match(/^\/api\/data\/([^/]+)$/);
    if (dataMatch) {
      const collection = dataMatch[1];
      if (!collections.includes(collection)) {
        send(response, 404, { error: "Ma’lumot turi topilmadi." });
        return;
      }
      const user = getSession(request);
      if (!user) {
        send(response, 401, { error: "Tizimga kiring." });
        return;
      }
      const database = await readDatabase();
      if (request.method === "GET") {
        const records = user.role === "admin" || collection === "schedules"
          ? database.records[collection]
          : database.records[collection].filter((record) => record.studentId === user.username);
        send(response, 200, { records });
        return;
      }
      if (user.role !== "admin") {
        send(response, 403, { error: "Bu amal faqat administrator uchun." });
        return;
      }
      if (request.method === "POST") {
        const input = await readJson(request);
        if (!input || typeof input !== "object") {
          send(response, 400, { error: "Ma’lumotlar kiritilmadi." });
          return;
        }
        const fields = {};
        for (const [key, value] of Object.entries(input)) {
          if (typeof value !== "string") {
            send(response, 400, { error: "Barcha maydonlar matn bo‘lishi kerak." });
            return;
          }
          fields[key] = value.trim();
        }
        const missing = requiredFields[collection].filter((field) => !fields[field]);
        if (missing.length) {
          send(response, 400, { error: `To‘ldirilmagan maydonlar: ${missing.join(", ")}` });
          return;
        }
        const record = { ...fields, id: String(++database.sequence), createdAt: new Date().toISOString() };
        database.records[collection].push(record);
        await writeDatabase(database);
        send(response, 201, { record });
        return;
      }
      if (request.method === "DELETE") {
        const id = url.searchParams.get("id");
        if (!id || !/^\d+$/.test(id)) {
          send(response, 400, { error: "Yozuv ID noto‘g‘ri." });
          return;
        }
        database.records[collection] =
          database.records[collection].filter((record) => record.id !== id);
        await writeDatabase(database);
        send(response, 200, { ok: true });
        return;
      }
    }

    if (path.startsWith("/api/")) {
      send(response, 404, { error: "Endpoint topilmadi." });
      return;
    }

    let filePath;
    if (path === "/") filePath = join(publicDir, "index.html");
    else filePath = join(publicDir, normalize(path).replace(/^[/\\]+/, ""));
    if (!filePath.startsWith(publicDir)) {
      send(response, 403, { error: "Ruxsat yo‘q." });
      return;
    }
    const content = await readFile(filePath);
    response.setHeader("content-type", mimeTypes[extname(filePath)] ?? "application/octet-stream");
    response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      send(response, 404, { error: "Sahifa topilmadi." });
      return;
    }
    console.error(error);
    send(response, 500, { error: "Serverda xatolik yuz berdi." });
  }
});

server.listen(3000, "127.0.0.1", () => {
  console.log("Sarbon University: http://localhost:3000");
});
