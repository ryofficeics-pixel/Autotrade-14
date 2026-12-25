import { NextResponse } from "next/server";
import { noStore, readPaper } from "@/lib/paper/read";
import { journal, journalCsv } from "@/lib/paper/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The latest 300 rows as JSON, or everything with ?format=csv. */
export async function GET(request: Request) {
  const csv = new URL(request.url).searchParams.get("format") === "csv";
  return readPaper((db) => csv
    ? new Response(journalCsv(journal(db, -1)), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="paper-journal.csv"', "cache-control": "no-store" } })
    : NextResponse.json({ rows: journal(db, 300) }, noStore));
}
