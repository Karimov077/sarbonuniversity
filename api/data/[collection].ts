import type { VercelRequest, VercelResponse } from "../_lib/vercel.js";
import { getSessionUser } from "../_lib/auth.js";
import {
  collections,
  createRecord,
  deleteRecord,
  listRecords,
  type Collection,
} from "../_lib/storage.js";

const requiredFields: Record<Collection, string[]> = {
  schedules: ["date", "time", "subject", "room", "group", "teacher"],
  attendance: ["studentId", "date", "subject", "status"],
  grades: ["studentId", "subject", "score"],
  payments: ["studentId", "amount", "status", "note"],
};

function getCollection(value: string | string[] | undefined): Collection | null {
  if (typeof value !== "string") return null;
  return collections.find((collection) => collection === value) ?? null;
}

export default async function handler(
  request: VercelRequest,
  response: VercelResponse,
): Promise<void> {
  const user = getSessionUser(request);
  if (!user) {
    response.status(401).json({ error: "Tizimga kiring." });
    return;
  }

  const collection = getCollection(request.query.collection);
  if (!collection) {
    response.status(404).json({ error: "Ma’lumot turi topilmadi." });
    return;
  }

  if (request.method === "GET") {
    const records = await listRecords(collection);
    const visibleRecords =
      user.role === "admin" || collection === "schedules"
        ? records
        : records.filter((record) => record.studentId === user.username);
    response.status(200).json({ records: visibleRecords });
    return;
  }

  if (user.role !== "admin") {
    response.status(403).json({ error: "Bu amal faqat administrator uchun." });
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
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      response.status(400).json({ error: "Ma’lumotlar kiritilmadi." });
      return;
    }
    const fields: Record<string, string> = {};
    for (const [key, value] of Object.entries(body)) {
      if (typeof value !== "string") {
        response.status(400).json({ error: "Barcha maydonlar matn bo‘lishi kerak." });
        return;
      }
      fields[key] = value.trim();
    }
    const missing = requiredFields[collection].filter((field) => !fields[field]);
    if (missing.length) {
      response.status(400).json({ error: `To‘ldirilmagan maydonlar: ${missing.join(", ")}` });
      return;
    }
    const record = await createRecord(collection, fields);
    response.status(201).json({ record });
    return;
  }

  if (request.method === "DELETE") {
    const id = request.query.id;
    if (typeof id !== "string" || !/^\d+$/.test(id)) {
      response.status(400).json({ error: "Yozuv ID noto‘g‘ri." });
      return;
    }
    await deleteRecord(collection, id);
    response.status(200).json({ ok: true });
    return;
  }

  response.setHeader("Allow", "GET, POST, DELETE");
  response.status(405).json({ error: "Method not allowed" });
}
