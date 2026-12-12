import { createHmac, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "./vercel.js";
import { listStudentAccounts } from "./storage.js";

export type UserRole = "admin" | "student";
export interface SessionUser {
  username: string;
  role: UserRole;
  expiresAt: number;
}

const cookieName = "sarbon_session";
const sessionDurationSeconds = 8 * 60 * 60;

function sessionSecret(): string {
  return "sarbon-university-demo-session-secret-2026";
}

function digest(value: string): Buffer {
  return createHmac("sha256", sessionSecret()).update(value).digest();
}

function safeEqual(left: string, right: string): boolean {
  const leftDigest = createHmac("sha256", "sarbon-login-check").update(left).digest();
  const rightDigest = createHmac("sha256", "sarbon-login-check").update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

export async function verifyCredentials(
  username: string,
  password: string,
  role: UserRole,
): Promise<boolean> {
  let expectedUsername = role === "admin" ? "niginaad" : "";
  let expectedPassword = role === "admin" ? "nigina01042009" : "";

  if (role === "student") {
    const student = (await listStudentAccounts()).find((account) => account.username === username);
    if (student) {
      expectedUsername = student.username;
      expectedPassword = student.password;
    }
  }
  if (!expectedUsername || !expectedPassword) {
    throw new Error(`${role === "admin" ? "ADMIN" : "STUDENT"} login credentials are not configured.`);
  }
  return safeEqual(username, expectedUsername) && safeEqual(password, expectedPassword);
}

export function createSession(user: Omit<SessionUser, "expiresAt">): string {
  const payload = Buffer.from(
    JSON.stringify({ ...user, expiresAt: Date.now() + sessionDurationSeconds * 1000 }),
  ).toString("base64url");
  return `${payload}.${digest(payload).toString("base64url")}`;
}

export function getSessionUser(request: VercelRequest): SessionUser | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return null;
  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`));
  if (!cookie) return null;

  const token = cookie.slice(cookieName.length + 1);
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  const expectedSignature = digest(payload);
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    return null;
  }

  try {
    const user = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionUser;
    if (
      typeof user.username !== "string" ||
      (user.role !== "admin" && user.role !== "student") ||
      typeof user.expiresAt !== "number" ||
      user.expiresAt <= Date.now()
    ) {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

export function setSessionCookie(response: VercelResponse, token: string | null): void {
  const value = token
    ? `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionDurationSeconds}`
    : `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  response.setHeader("Set-Cookie", value);
}
