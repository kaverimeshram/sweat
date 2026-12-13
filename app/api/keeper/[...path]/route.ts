import { NextResponse } from "next/server";
import { getReceipts, keeperGet } from "../../../_lib/server/keeper";
import { cached } from "../../../_lib/server/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Read-only proxy to the keeper HTTP server: the browser never talks to it directly (mixed content, CORS, private host).
const OK = /^(status|history\/\d{6,12}|receipts|receipts\/[\w-]{3,80}\.json)$/;

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const p = path.join("/");
  const since = /^\d{10,14}$/.test(new URL(req.url).searchParams.get("since") || "") ? new URL(req.url).searchParams.get("since") : null; // history: only points newer than this
  if (!OK.test(p)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const isRaw = p.endsWith(".json") && p.startsWith("receipts/");
  let data: any;
  if (p === "receipts") data = await getReceipts();
  else {
    // status is never served stale for long: the top bar must notice an offline keeper within seconds
    const maxStale = p === "status" ? 10000 : 60000;
    data = await cached("keeper:" + p + (since ? "?" + since : ""), p === "status" ? 1500 : 2000, async () => {
      const d = await keeperGet("/" + p + (since ? "?since=" + since : ""), 2500, isRaw);
      if (d === null) throw new Error("keeper offline");
      return d;
    }, false, maxStale).catch(() => null);
  }
  if (data === null) return NextResponse.json({ error: "keeper offline" }, { status: 503, headers: { "cache-control": "no-store" } });
  if (isRaw) {
    return new Response(data as string, {
      headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="' + p.split("/")[1] + '"', "cache-control": "no-store" },
    });
  }
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
