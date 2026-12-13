import { NextResponse } from "next/server";
import { getFeed } from "../../_lib/server/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const feed = await getFeed();
  return NextResponse.json(feed, { headers: { "cache-control": "no-store" } });
}
