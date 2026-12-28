import { NextResponse } from "next/server";
import { noStore, readPaper } from "@/lib/paper/read";
import { readReviews } from "@/lib/paper/review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The stored daily reviews, the day so far and the sniper's last scan. */
export async function GET() {
  return readPaper((db) => NextResponse.json(readReviews(db, Date.now()), noStore));
}
