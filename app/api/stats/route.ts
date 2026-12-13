import { NextResponse } from "next/server";
import { getStats } from "../../_lib/server/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getStats();
  return NextResponse.json(s, { status: s.ok || s.totals ? 200 : s.loading ? 202 : 503, headers: { "cache-control": "no-store" } });
}
