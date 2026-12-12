import type { VercelRequest, VercelResponse } from "../_lib/vercel.js";
import { createSession, setSessionCookie, verifyCredentials, type UserRole } from "../_lib/auth.js";

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
): Promise<void> {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    response.status(405).json({ error: "Method not allowed" });
    return;
  }

  let body: unknown;
  try {
    body = typeof request.body === "string" ? JSON.parse(request.body) : request.body;
  } catch {
    response.status(400).json({ error: "Noto‘g‘ri so‘rov formati." });
    return;
  }
  if (!body || typeof body !== "object") {
    response.status(400).json({ error: "Login ma’lumotlari kiritilmadi." });
    return;
  }

  const input = body as { username?: unknown; password?: unknown; role?: unknown };
  const role = input.role;
  if (
    typeof input.username !== "string" ||
    typeof input.password !== "string" ||
    (role !== "admin" && role !== "student")
  ) {
    response.status(400).json({ error: "Login, parol va rolni tekshiring." });
    return;
  }

  if (!(await verifyCredentials(input.username, input.password, role as UserRole))) {
    response.status(401).json({ error: "Login yoki parol noto‘g‘ri." });
    return;
  }

  const token = createSession({ username: input.username, role });
  setSessionCookie(response, token);
  response.status(200).json({ user: { username: input.username, role } });
}
