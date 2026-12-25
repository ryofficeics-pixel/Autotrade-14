import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { NextResponse } from "next/server";
import { dbPath, type Db } from "../store/db";

export const noStore = { headers: { "cache-control": "no-store" } };

/** Runs a read against the worker's database, opened read-only per request. */
export function readPaper(read: (db: Db) => Response | null): Response {
  const missing = () => NextResponse.json({ error: "The paper worker has not run yet: no database" }, { status: 503, ...noStore });
  if (!existsSync(dbPath())) return missing();
  let db: Db | undefined;
  try {
    db = new DatabaseSync(dbPath(), { readOnly: true });
    db.exec("PRAGMA busy_timeout = 3000");
    return read(db) ?? missing();
  } catch {
    return NextResponse.json({ error: "Paper data could not be read" }, { status: 500, ...noStore });
  } finally { db?.close(); }
}
