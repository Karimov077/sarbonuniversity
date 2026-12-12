import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const collections = ["schedules", "attendance", "grades", "payments"] as const;
export type Collection = (typeof collections)[number];
export type UniversityRecord = Record<string, string> & { id: string };

export interface StudentAccount {
  username: string;
  password: string;
  telegramId?: string;
  createdAt: string;
}

interface JsonDatabase {
  sequence: number;
  records: Record<Collection, UniversityRecord[]>;
  students?: StudentAccount[];
}

const jsonFile = join(process.cwd(), "data", "university.json");
let jsonOperationQueue: Promise<void> = Promise.resolve();

function emptyDatabase(): JsonDatabase {
  return {
    sequence: 0,
    records: { schedules: [], attendance: [], grades: [], payments: [] },
    students: [],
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

export async function listRecords(collection: Collection): Promise<UniversityRecord[]> {
  return withJsonLock(async () => {
    const database = await readJsonDatabase();
    return [...database.records[collection]].sort((left, right) =>
      (right.createdAt ?? "").localeCompare(left.createdAt ?? ""),
    );
  });
}

export async function createRecord(
  collection: Collection,
  fields: Record<string, string>,
): Promise<UniversityRecord> {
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

export async function deleteRecord(collection: Collection, id: string): Promise<void> {
  await withJsonLock(async () => {
    const database = await readJsonDatabase();
    database.records[collection] = database.records[collection].filter(
      (record) => record.id !== id,
    );
    await writeJsonDatabase(database);
  });
}

export async function listStudentAccounts(): Promise<StudentAccount[]> {
  return withJsonLock(async () => {
    const database = await readJsonDatabase();
    return [...(database.students ?? [])].sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
  });
}

export async function createStudentAccount(
  account: Omit<StudentAccount, "createdAt">,
): Promise<StudentAccount> {
  const created: StudentAccount = {
    ...account,
    username: account.username.trim(),
    password: account.password,
    createdAt: new Date().toISOString(),
  };

  return withJsonLock(async () => {
    const database = await readJsonDatabase();
    const students = database.students ?? [];
    if (students.some((student) => student.username === created.username)) {
      throw new Error("Bu talaba logini allaqachon mavjud.");
    }
    students.push(created);
    database.students = students;
    await writeJsonDatabase(database);
    return created;
  });
}

export async function deleteStudentAccount(username: string): Promise<void> {
  return withJsonLock(async () => {
    const database = await readJsonDatabase();
    database.students = (database.students ?? []).filter(
      (student) => student.username !== username,
    );
    await writeJsonDatabase(database);
  });
}
