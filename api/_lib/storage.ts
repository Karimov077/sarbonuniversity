import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Redis } from "@upstash/redis";

export const collections = ["schedules", "attendance", "grades", "payments"] as const;
export type Collection = (typeof collections)[number];
export type UniversityRecord = Record<string, string> & { id: string };

interface JsonDatabase {
  sequence: number;
  records: Record<Collection, UniversityRecord[]>;
}

type StorageDriver = "json" | "redis";

const jsonFile = join(process.cwd(), "data", "university.json");
let jsonOperationQueue: Promise<void> = Promise.resolve();

function isVercelDeployment(): boolean {
  return process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "development";
}

function getStorageDriver(): StorageDriver {
  const requested = process.env.STORAGE_DRIVER;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (requested && requested !== "json" && requested !== "redis") {
    throw new Error("STORAGE_DRIVER must be either 'json' or 'redis'.");
  }
  if (requested === "json") {
    if (isVercelDeployment()) {
      throw new Error("JSON storage is temporary on Vercel. Configure persistent Redis storage.");
    }
    return "json";
  }
  if (requested === "redis" || url || token) {
    if (!url || !token) {
      throw new Error("Both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required.");
    }
    return "redis";
  }
  if (isVercelDeployment()) {
    throw new Error(
      "No persistent storage configured. Add Upstash Redis credentials in Vercel environment variables.",
    );
  }
  return "json";
}

function getRedis(): Redis {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured.");
  }
  return new Redis({ url, token });
}

function emptyDatabase(): JsonDatabase {
  return {
    sequence: 0,
    records: { schedules: [], attendance: [], grades: [], payments: [] },
  };
}

async function readJsonDatabase(): Promise<JsonDatabase> {
  let contents: string;
  try {
    contents = await readFile(jsonFile, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyDatabase();
    throw error;
  }

  const database = JSON.parse(contents) as Partial<JsonDatabase>;
  if (
    typeof database.sequence !== "number" ||
    !database.records ||
    !collections.every((collection) => Array.isArray(database.records?.[collection]))
  ) {
    throw new Error(`Local JSON storage is invalid: ${jsonFile}`);
  }
  return database as JsonDatabase;
}

async function writeJsonDatabase(database: JsonDatabase): Promise<void> {
  await mkdir(dirname(jsonFile), { recursive: true });
  const temporaryFile = `${jsonFile}.${randomUUID()}.tmp`;
  await writeFile(temporaryFile, JSON.stringify(database, null, 2), "utf8");
  await rename(temporaryFile, jsonFile);
}

async function withJsonLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = jsonOperationQueue.then(operation);
  jsonOperationQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function recordKey(collection: Collection, id: string): string {
  return `sarbor:${collection}:${id}`;
}

export async function listRecords(collection: Collection): Promise<UniversityRecord[]> {
  if (getStorageDriver() === "json") {
    return withJsonLock(async () => {
      const database = await readJsonDatabase();
      return [...database.records[collection]].sort((left, right) =>
        (right.createdAt ?? "").localeCompare(left.createdAt ?? ""),
      );
    });
  }

  const redis = getRedis();
  const ids = await redis.smembers(`sarbor:${collection}:ids`);
  const records = await Promise.all(
    ids.map((id) => redis.get<UniversityRecord>(recordKey(collection, String(id)))),
  );
  return records
    .filter((record): record is UniversityRecord => record !== null)
    .sort((left, right) => (right.createdAt ?? "").localeCompare(left.createdAt ?? ""));
}

export async function createRecord(
  collection: Collection,
  fields: Record<string, string>,
): Promise<UniversityRecord> {
  if (getStorageDriver() === "json") {
    return withJsonLock(async () => {
      const database = await readJsonDatabase();
      const id = String(++database.sequence);
      const record: UniversityRecord = {
        ...fields,
        id,
        createdAt: new Date().toISOString(),
      };
      database.records[collection].push(record);
      await writeJsonDatabase(database);
      return record;
    });
  }

  const redis = getRedis();
  const id = String(await redis.incr("sarbor:sequence"));
  const record: UniversityRecord = {
    ...fields,
    id,
    createdAt: new Date().toISOString(),
  };
  await redis.set(recordKey(collection, id), record);
  await redis.sadd(`sarbor:${collection}:ids`, id);
  return record;
}

export async function deleteRecord(collection: Collection, id: string): Promise<void> {
  if (getStorageDriver() === "json") {
    await withJsonLock(async () => {
      const database = await readJsonDatabase();
      database.records[collection] = database.records[collection].filter(
        (record) => record.id !== id,
      );
      await writeJsonDatabase(database);
    });
    return;
  }

  const redis = getRedis();
  await redis.del(recordKey(collection, id));
  await redis.srem(`sarbor:${collection}:ids`, id);
}
