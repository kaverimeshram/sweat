"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { GameView, HistoryPoint, Kind, MarketView, TeamSide } from "../app/_lib/types";
import { cents, dayET, pct, timeET, usd } from "../app/_lib/format";
import { marketPrice, tradeLock, type Lock } from "../app/_lib/pm";
import { useTrader } from "../app/_lib/client/trader";
import { useToast } from "../app/_lib/client/toast";
import { useNow } from "../app/_lib/client/time";
import { trackBuy, type BuyStatus } from "../app/_lib/buyflow";
import { SOLSCAN_TX } from "../app/_lib/env";

/* ---------- team colours from ESPN data ---------- */
function hexRgb(h: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lum = ([r, g, b]: number[]) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const toHex = (c: number[]) => "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
function lift(c: number[]) {
  // raise very dark team colours until they read on the dark ground
  let out = c.slice();
  for (let i = 0; i < 6 && lum(out) < 0.09; i++) out = out.map((v) => v + (255 - v) * 0.25);
  return out;
}
export function teamTheme(g: GameView) {
  const home = lift(hexRgb(g.home.color || "") || [241, 238, 227]);
  let away = lift(hexRgb(g.away.color || "") || [179, 176, 162]);
  const d = Math.hypot(home[0] - away[0], home[1] - away[1], home[2] - away[2]);
  if (d < 70) away = [179, 176, 162];
  const ink = (c: number[]) => (lum(c) > 0.32 ? "#0B0C09" : "#F1EEE3");
  return {
    "--home": toHex(home), "--home-ink": ink(home), "--away": toHex(away), "--away-ink": ink(away),
  } as React.CSSProperties;
}

/* ---------- live price number with tick flash ---------- */
export function Pct({ p, className = "" }: { p: number; className?: string }) {
  const v = pct(p);
  const prev = useRef(v);
  const [dir, setDir] = useState<"" | "up" | "down">("");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (v !== prev.current) {
      setDir(v > prev.current ? "up" : "down");
      setN((x) => x + 1);
      prev.current = v;
      const t = setTimeout(() => setDir(""), 900);
      return () => clearTimeout(t);
    }
  }, [v]);
  return (
    <span key={n} className={"pct " + className + (dir ? " tick-" + dir : "")} aria-label={v + " percent"}>
      {v}
      <i>%</i>
      {dir ? <b className="arrow" aria-hidden>{dir === "up" ? "\u25B2" : "\u25BC"}</b> : null}
    </span>
  );
}

/* ---------- score digit with pulse on change ---------- */
export function Score({ n, className = "" }: { n: number; className?: string }) {
  const prev = useRef(n);
  const [k, setK] = useState(0);
  useEffect(() => {
    if (n !== prev.current) {
      prev.current = n;
      setK((x) => x + 1);
    }
  }, [n]);
  return <span key={k} className={"score " + className + (k ? " pulse" : "")}>{n}</span>;
}

/* ---------- sparkline of on-chain price ---------- */
export function Spark({ points, now, price, kind, w = 120, h = 36 }: { points: HistoryPoint[] | null | undefined; now: number; price: number; kind: Kind; w?: number; h?: number }) {
  const pts = (points || []).filter((p) => p.kind === kind);
  if (pts.length < 2) return <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden><line x1="0" x2={w} y1={h / 2} y2={h / 2} className="spark-base" /></svg>;
  const t0 = pts[0].t, t1 = Math.max(pts[pts.length - 1].t, t0 + 1);
  const x = (t: number) => ((t - t0) / (t1 - t0)) * (w - 4) + 2;
  const y = (p: number) => h - 3 - Math.min(1, Math.max(0, p)) * (h - 6);
  const d = pts.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.poolPrice).toFixed(1)).join(" ");
  const last = pts[pts.length - 1];
  const up = price >= pts[0].poolPrice;
  return (
    <svg className={"spark " + (up ? "up" : "down")} width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
      <line x1="0" x2={w} y1={h / 2} y2={h / 2} className="spark-base" />
      <path d={d} className="spark-line" />
      <circle cx={x(last.t)} cy={y(price)} r="2.5" className="spark-dot" />
    </svg>
  );
}

export function sparkDelta(points: HistoryPoint[] | null | undefined, kind: Kind, price: number, now: number, windowSecs = 600): number | null {
  const pts = (points || []).filter((p) => p.kind === kind);
  if (pts.length < 2) return null;
  const ref = pts.find((p) => p.t >= now - windowSecs) || pts[0];
  return price - ref.poolPrice;
}

/* ---------- game status chip ---------- */
export function Status({ g }: { g: GameView }) {
  if (g.state === "in")
    return (
      <span className="status live">
        <i className="dot" /> LIVE <b>{g.statusName === "STATUS_HALFTIME" ? "Half" : periodLabel(g) + " " + g.displayClock}</b>
      </span>
    );
  if (g.state === "post")
    return (
      <span className="status final">
        Final<b>{/OT/.test(g.detail) ? " " + g.detail.replace(/^Final\/?/, "") : ""}</b>
      </span>
    );
  return (
    <span className="status pre">
      {dayET(g.startTs)}
      <b>{timeET(g.startTs)} ET</b>
    </span>
  );
}
export function periodLabel(g: GameView) {
  const p = g.period;
  return p <= 4 ? "Q" + p : p === 5 ? "OT" : "OT" + (p - 4);
}

/* ---------- lock logic incl. half market past halftime ---------- */
export function lockFor(g: GameView, m: MarketView, now: number): Lock {
  const price = marketPrice(m, now);
  const base = tradeLock(g, m, now, price);
  if (base) return base;
  if (m.kind === "half" && g.state === "in" && (g.period >= 3 || g.statusName === "STATUS_HALFTIME")) return { why: "decided", text: "Decided, settling" };
  return null;
}

/* ---------- buy action shared by cards and trade panel ---------- */
export function useBuy() {
  const tr = useTrader();
  const toast = useToast();
  const [status, setStatus] = useState<BuyStatus | null>(null);
  const sending = useRef(false);
  async function run(g: GameView, m: MarketView, side: "yes" | "no", stake: number) {
    const key = m.pda + side;
    if (sending.current || !tr.address) return;
    if ((tr.usdc ?? 0) < stake) {
      setStatus({ key, phase: "bad", text: "Not enough mUSDC for " + usd(stake, 0) + ". Tap Faucet in the top bar." });
      return;
    }
    sending.current = true;
    const team = side === "yes" ? g.home.abbr : g.away.abbr;
    await trackBuy(key, team + " " + usd(stake, 0), async () => {
      const r = await tr.buy(g, m, side, stake);
      return { sig: r.sig, text: "bought " + team + " " + usd(stake, 0) + " at " + cents(r.tokens > 0 ? stake / r.tokens : 0) };
    }, (s) => {
      setStatus(s);
      if (s.phase !== "pending") toast.push({ tone: s.phase, text: s.text, sig: s.sig });
    });
    sending.current = false;
  }
  return { busy: status?.phase === "pending" ? status.key : null, status, run };
}

/** Inline result of the last buy, next to the button that was tapped. */
export function BuyNote({ s }: { s: BuyStatus | null }) {
  return (
    <div role="status" aria-live="polite">
      {s ? (
        <p className={"buynote " + s.phase}>
          <span>{s.text}</span>
          {s.sig ? <a className="lnk" href={SOLSCAN_TX(s.sig)} target="_blank" rel="noreferrer">View on Solscan</a> : null}
        </p>
      ) : null}
    </div>
  );
}

/* ---------- one market (Winner or Half) on a card: big pct, spark, two buy buttons ---------- */
export function MarketCell({ g, m, hist, stake, big = false }: { g: GameView; m: MarketView; hist?: HistoryPoint[] | null; stake: number; big?: boolean }) {
  const now = useNow();
  const buy = useBuy();
  const tr = useTrader();
  const p = marketPrice(m, now);
  const lock = lockFor(g, m, now);
  const label = m.kind === "winner" ? "Winner" : "Half";
  const delta = sparkDelta(hist, m.kind, p, now);
  const g2 = g.home.linescores.slice(0, 2).reduce((a, b) => a + b, 0), a2 = g.away.linescores.slice(0, 2).reduce((a, b) => a + b, 0);

  if (m.resolved) {
    const yes = m.winningSide === 1;
    const score = m.kind === "winner" ? g.home.score + "-" + g.away.score : g2 + "-" + a2;
    return (
      <div className="mk settled">
        <div className="mk-label">{label}</div>
        <div className="mk-final">
          <b>{m.kind === "winner" ? "Final" : "Half"} {score}</b>, {yes ? "YES" : "NO"} paid
        </div>
        <div className="mk-sub">{yes ? g.home.abbr : g.away.abbr} {m.kind === "winner" ? "won" : "led"} <Link href="/receipts" className="lnk">receipt</Link></div>
      </div>
    );
  }
  const homeBusy = buy.busy === m.pda + "yes", awayBusy = buy.busy === m.pda + "no";
  const off = !!lock || !tr.address || !!buy.busy;
  return (
    <div className={"mk" + (big ? " big" : "") + (lock ? " locked" : "")}>
      <div className="mk-head">
        <span className="mk-label">{label}</span>
        {lock ? <span className="mk-lock">{lock.text}</span> : delta !== null && Math.abs(delta) >= 0.005 ? <span className={"mk-delta " + (delta > 0 ? "up" : "down")}>{delta > 0 ? "+" : ""}{Math.round(delta * 100)} pts</span> : null}
      </div>
      <div className="mk-line">
        <Pct p={p} className="mk-pct" />
        <Spark points={hist} now={now} price={p} kind={m.kind} w={big ? 220 : 96} h={big ? 56 : 34} />
      </div>
      <div className="mk-btns">
        <button className="buy home" disabled={off} onClick={() => buy.run(g, m, "yes", stake)} aria-label={"Buy " + g.home.abbr + " " + usd(stake, 0) + " " + label}>
          <span className="buy-team">{homeBusy ? "Sending" : g.home.abbr}</span>
          <span className="buy-px">{cents(p)}</span>
        </button>
        <button className="buy away" disabled={off} onClick={() => buy.run(g, m, "no", stake)} aria-label={"Buy " + g.away.abbr + " " + usd(stake, 0) + " " + label}>
          <span className="buy-team">{awayBusy ? "Sending" : g.away.abbr}</span>
          <span className="buy-px">{cents(1 - p)}</span>
        </button>
      </div>
      <BuyNote s={buy.status} />
    </div>
  );
}

export function TeamLine({ t, side, big = false, winner = false }: { t: TeamSide; side: "home" | "away"; big?: boolean; winner?: boolean }) {
  return (
    <div className={"tl " + side + (big ? " big" : "") + (winner ? " won" : "")}>
      <span className="tl-bar" />
      {t.logo ? <img className="tl-logo" src={t.logo} alt="" width={big ? 56 : 28} height={big ? 56 : 28} loading="lazy" /> : null}
      <span className="tl-abbr">{t.abbr}</span>
      <span className="tl-name">{t.name}</span>
      <Score n={t.score} className="tl-score" />
    </div>
  );
}
