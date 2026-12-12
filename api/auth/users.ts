import type { VercelRequest, VercelResponse } from "../_lib/vercel.js";
import { getSessionUser } from "../_lib/auth.js";
import {
  createStudentAccount,
  deleteStudentAccount,
  listStudentAccounts,
} from "../_lib/storage.js";

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
): Promise<void> {
  const user = getSessionUser(request);
  if (!user || user.role !== "admin") {
    response.status(403).json({ error: "Bu amal faqat administrator uchun." });
    return;
  }

  if (request.method === "GET") {
    const students = await listStudentAccounts();
    response.status(200).json({
      students: students.map(({ password, ...student }) => student),
    });
    return;
  }

  if (request.method === "POST") {
    let body: unknown;
    try {
      body = typeof request.body === "string" ? JSON.parse(request.body) : request.body;
    } catch {
      response.status(400).json({ error: "Noto‘g‘ri so‘rov formati." });
      return;
    }
    if (!body || typeof body !== "object") {
      response.status(400).json({ error: "Akkaunt ma’lumotlari kiritilmadi." });
      return;
    }
    const input = body as { username?: unknown; password?: unknown; telegramId?: unknown };
    if (typeof input.username !== "string" || typeof input.password !== "string") {
      response.status(400).json({ error: "Login va parol kiritilishi shart." });
      return;
    }
    const username = input.username.trim();
    const password = input.password;
    const telegramId =
      typeof input.telegramId === "string" && input.telegramId.trim()
        ? input.telegramId.trim()
        : undefined;
    if (!username || !password) {
      response.status(400).json({ error: "Login va parol bo‘sh bo‘lmasligi kerak." });
      return;
    }
    const account = await createStudentAccount({ username, password, telegramId });
    const { password: _password, ...safeAccount } = account;
    response.status(201).json({ student: safeAccount });
    return;
  }

  if (request.method === "DELETE") {
    const username = request.query.username;
    if (typeof username !== "string" || !username) {
      response.status(400).json({ error: "Talaba logini noto‘g‘ri." });
      return;
    }
    await deleteStudentAccount(username);
    response.status(200).json({ ok: true });
    return;
  }

  response.setHeader("Allow", "GET, POST, DELETE");
  response.status(405).json({ error: "Method not allowed" });
}
