import type { VercelRequest, VercelResponse } from "../_lib/vercel.js";
import { setSessionCookie } from "../_lib/auth.js";

export default function handler(request: VercelRequest, response: VercelResponse): void {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    response.status(405).json({ error: "Method not allowed" });
    return;
  }
  setSessionCookie(response, null);
  response.status(200).json({ ok: true });
}
