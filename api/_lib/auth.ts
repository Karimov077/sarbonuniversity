import { createHmac, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "./vercel.js";

export type UserRole = "admin" | "student";
export interface SessionUser {
  username: string;
  role: UserRole;
  expiresAt: number;
}

const cookieName = "sarbor_session";
const sessionDurationSeconds = 8 * 60 * 60;

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  return secret;
}

function digest(value: string): Buffer {
  return createHmac("sha256", sessionSecret()).update(value).digest();
}

function safeEqual(left: string, right: string): boolean {
  const leftDigest = createHmac("sha256", "sarbor-login-check").update(left).digest();
  const rightDigest = createHmac("sha256", "sarbor-login-check").update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

export function verifyCredentials(
  username: string,
  password: string,
  role: UserRole,
): boolean {
  const expectedUsername =
    role === "admin" ? process.env.ADMIN_USERNAME ?? "nigninaad" : process.env.STUDENT_USERNAME;
  const expectedPassword =
    role === "admin" ? process.env.ADMIN_PASSWORD : process.env.STUDENT_PASSWORD;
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
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const value = token
    ? `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionDurationSeconds}${secure}`
    : `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
  response.setHeader("Set-Cookie", value);
}
