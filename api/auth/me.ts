import type { VercelRequest, VercelResponse } from "../_lib/vercel.js";
import { getSessionUser } from "../_lib/auth.js";

export default function handler(request: VercelRequest, response: VercelResponse): void {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    response.status(405).json({ error: "Method not allowed" });
    return;
  }
  const user = getSessionUser(request);
  if (!user) {
    response.status(401).json({ error: "Tizimga kiring." });
    return;
  }
  response.status(200).json({ user: { username: user.username, role: user.role } });
}
