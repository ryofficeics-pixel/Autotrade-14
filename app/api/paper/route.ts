import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { NextResponse } from "next/server";
import { operatorAccess } from "@/lib/paper/auth";
import { parseCommand } from "@/lib/paper/commands";
import { noStore, readPaper } from "@/lib/paper/read";
import { paperState } from "@/lib/paper/snapshot";
import { clientKey, InstanceRateLimiter } from "@/lib/scan/rate-limit";
import { dbPath } from "@/lib/store/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const limiter = new InstanceRateLimiter(10, 60_000);

export async function GET() {
  return readPaper((db) => { const state = paperState(db, Date.now()); return state && NextResponse.json(state, noStore); });
}

/** Queues one operator command. Paper trading only: no command reaches an exchange. */
export async function POST(request: Request) {
  const reply = (status: number, error: string) => NextResponse.json({ error }, { status, ...noStore });
  if (!limiter.check(clientKey(request)).allowed) return reply(429, "Too many commands. Retry in a minute.");
  const access = operatorAccess(request);
  if (access === "disabled") return reply(503, "Commands are off: OPERATOR_TOKEN (16+ characters) is not set on the server");
  if (access === "denied") return reply(401, "Wrong operator token");
  const text = await request.text();
  if (text.length > 10_000) return reply(413, "Body too large");
  let body: unknown;
  try { body = JSON.parse(text); } catch { return reply(400, "Body must be JSON"); }
  const parsed = parseCommand(body);
  if (!parsed.ok) return reply(400, parsed.error);
  if (!existsSync(dbPath())) return reply(503, "The paper worker has not run yet: no database");
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath());
    db.exec("PRAGMA busy_timeout = 5000");
    const id = Number(db.prepare("INSERT INTO commands (command, params, note, created_at) VALUES (?, ?, 'web', ?)").run(parsed.command, JSON.stringify(parsed.params), Date.now()).lastInsertRowid);
    return NextResponse.json({ id }, { status: 202, ...noStore });
  } catch { return reply(500, "Command was not saved"); } finally { db?.close(); }
}
