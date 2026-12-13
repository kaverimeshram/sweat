import { NextResponse } from "next/server";
import { blobPutJson, registerKeeperUrl, verify } from "../../_lib/server/pointer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The keeper registers its current public URL here (signed). Nothing else is writable.
export async function POST(req: Request) {
  const secret = process.env.INGEST_SECRET || "";
  const body = await req.text();
  const u = new URL(req.url);
  if (!verify(secret, req.headers.get("x-sweat-ts") || "", req.headers.get("x-sweat-sig") || "", "POST", u.pathname + u.search, body)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let url = "";
  let doc: any = null;
  try { doc = JSON.parse(body); url = String(doc.url || ""); } catch {}
  // the keeper publishes the indexer's chain-derived stats here every few minutes; /api/stats serves the newest one
  if (doc && doc.stats && doc.stats.totals && Array.isArray(doc.stats.markets)) {
    await blobPutJson("sweat/stats.json", { publishedAt: Date.now(), view: doc.stats });
    return NextResponse.json({ ok: true, stats: true });
  }
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?\/?$/i.test(url)) return NextResponse.json({ error: "bad url" }, { status: 400 });
  await registerKeeperUrl(url);
  return NextResponse.json({ ok: true, url });
}
