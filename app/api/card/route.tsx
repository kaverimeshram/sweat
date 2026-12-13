import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function font(): Promise<ArrayBuffer | null> {
  try {
    const css = await (await fetch("https://fonts.googleapis.com/css2?family=Big+Shoulders:wght@900", { cache: "force-cache" })).text();
    const url = /src: url\((.+?)\) format\('(opentype|truetype)'\)/.exec(css)?.[1];
    if (!url) return null;
    return await (await fetch(url, { cache: "force-cache" })).arrayBuffer();
  } catch {
    return null;
  }
}

const clean = (s: string | null, n = 24) => (s || "").replace(/[^\w .:+\-/]/g, "").slice(0, n);

export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  const team = clean(u.get("team"), 6), home = clean(u.get("home"), 6), away = clean(u.get("away"), 6);
  const entry = clean(u.get("entry"), 3), now = clean(u.get("now"), 3);
  const hs = clean(u.get("hs"), 3), as = clean(u.get("as"), 3), clock = clean(u.get("clock"), 14);
  const kind = u.get("kind") === "half" ? "Half" : "Winner";
  const tx = clean(u.get("tx"), 88);
  const up = Number(now) >= Number(entry);
  const f = await font();
  const fam = f ? "Big Shoulders" : "sans-serif";
  const INK = "#F1EEE3", LED = "#FFB81C", GROUND = "#0B0C09", PLATE = "#14160F";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: GROUND, color: INK, fontFamily: fam, padding: 56, justifyContent: "space-between" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 40, fontWeight: 900, letterSpacing: 4 }}>
          <span>SWEAT</span>
          <span style={{ color: LED, display: "flex" }}>{clock}</span>
        </div>
        <div style={{ display: "flex", alignItems: "baseline", fontWeight: 900, fontSize: 150, lineHeight: 1, letterSpacing: -2 }}>
          <span style={{ display: "flex" }}>Bought {team} at {entry}c.</span>
        </div>
        <div style={{ display: "flex", alignItems: "baseline", fontWeight: 900, fontSize: 210, lineHeight: 0.9, color: up ? "#4ADE80" : "#FF5B4D" }}>
          <span style={{ display: "flex" }}>Now {now}c.</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: PLATE, padding: "18px 28px", fontSize: 46, fontWeight: 900 }}>
          <span style={{ display: "flex" }}>{away} {as}  at  {home} {hs}</span>
          <span style={{ display: "flex", color: LED }}>{kind} line</span>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#B3B0A2", fontFamily: "sans-serif" }}>{tx ? "Solscan devnet tx " + tx.slice(0, 10) + "..." + tx.slice(-8) : "Trade the game you are sweating"}</div>
      </div>
    ),
    { width: 1200, height: 630, fonts: f ? [{ name: "Big Shoulders", data: f, weight: 900, style: "normal" }] : undefined },
  );
}
