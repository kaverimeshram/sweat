import { NextResponse } from "next/server";
import { getGame } from "../../../_lib/server/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await ctx.params;
  if (!/^\d{6,12}$/.test(eventId)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const g = await getGame(eventId);
  if (!g) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(g, { headers: { "cache-control": "no-store" } });
}
