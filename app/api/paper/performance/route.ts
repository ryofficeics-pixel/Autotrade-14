import { NextResponse } from "next/server";
import { noStore, readPaper } from "@/lib/paper/read";
import { paperPerformance } from "@/lib/paper/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return readPaper((db) => NextResponse.json(paperPerformance(db), noStore));
}
