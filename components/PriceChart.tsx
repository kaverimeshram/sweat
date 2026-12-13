"use client";
import { useEffect, useMemo, useState } from "react";
import type { GameView, HistoryPoint, Kind } from "../app/_lib/types";
import { SOLSCAN_TX } from "../app/_lib/env";
import { timeET } from "../app/_lib/format";

const PL = 36, PR = 12, PT = 18, PB = 26;

const secs = (t: number) => (t > 1e12 ? t / 1000 : t);

export function PriceChart({ g, kind, points, livePrice, now }: { g: GameView; kind: Kind; points: HistoryPoint[] | null; livePrice: number; now: number }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [W, setW] = useState(820);
  useEffect(() => {
    if (!el) return;
    const measure = () => setW(Math.max(280, Math.floor(el.clientWidth - 32)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const H = W < 520 ? 240 : 320;
  const pts = useMemo(() => (points || []).filter((p) => p.kind === kind).map((p) => ({ ...p, t: secs(p.t) })), [points, kind]);
  const dotted = kind === "winner" ? "ESPN win probability" : "Fair value from ESPN";
  if (pts.length < 2) {
    return (
      <div className="chart empty-chart">
        <div className="chart-legend"><span className="lg solid">On-chain price</span><span className="lg dotted">{dotted}</span></div>
        <div className="chart-empty">{points === null ? "Price history is offline right now. The live price above keeps updating from chain." : "The line starts drawing with the first keeper tick of this game."}</div>
      </div>
    );
  }
  const t0 = pts[0].t;
  const t1 = Math.max(now, pts[pts.length - 1].t, t0 + 60);
  const x = (t: number) => PL + ((t - t0) / (t1 - t0)) * (W - PL - PR);
  const y = (p: number) => PT + (1 - Math.min(1, Math.max(0, p))) * (H - PT - PB);
  const pool = pts.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.poolPrice).toFixed(1)).join(" ") + " L" + x(t1).toFixed(1) + " " + y(livePrice).toFixed(1);
  const dseries = pts.filter((p) => (kind === "winner" ? p.wp : p.fair ?? p.wp) !== null && (kind === "winner" ? p.wp : p.fair ?? p.wp) !== undefined);
  const dval = (p: any) => (kind === "winner" ? p.wp : p.fair ?? p.wp);
  const fair = dseries.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(dval(p)).toFixed(1)).join(" ");
  const ticks: { t: number; label: string }[] = [];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].homeScore !== pts[i - 1].homeScore || pts[i].awayScore !== pts[i - 1].awayScore) ticks.push({ t: pts[i].t, label: pts[i].awayScore + "-" + pts[i].homeScore });
  }
  const reprices = pts.filter((p) => p.sig);
  const mid = (t0 + t1) / 2;
  return (
    <div className="chart" ref={setEl}>
      <div className="chart-legend">
        <span className="lg solid">On-chain price, {g.home.abbr} wins</span>
        <span className="lg dotted">{dotted}</span>
        <span className="lg tick">Score change</span>
        <span className="lg dot">Keeper reprice, opens Solscan</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="chart-svg" role="img" aria-label={"Price of " + g.home.abbr + " over time against ESPN win probability"}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <rect x={PL} y={y(v) - (v === 0.5 ? 10 : 0)} width={W - PL - PR} height={v === 0.5 ? 20 : 0} className="band" />
            <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} className={"grid" + (v === 0.5 ? " mid" : "")} />
            <text x={PL - 8} y={y(v) + 4} textAnchor="end" className="axis">{Math.round(v * 100)}</text>
          </g>
        ))}
        {ticks.map((tk, i) => (
          <g key={i}>
            <line x1={x(tk.t)} x2={x(tk.t)} y1={PT} y2={H - PB} className="stick" />
            {ticks.length <= 14 ? <text x={x(tk.t) + 3} y={PT + 10 + (i % 2) * 11} className="slabel">{tk.label}</text> : null}
          </g>
        ))}
        {fair ? <path d={fair} className="fair" /> : null}
        <path d={pool} className="pool" />
        {reprices.map((p, i) => (
          <a key={i} href={SOLSCAN_TX(p.sig!)} target="_blank" rel="noreferrer">
            <circle cx={x(p.t)} cy={y(p.poolPrice)} r="4.5" className="rdot"><title>{"Keeper reprice " + Math.round(p.poolPrice * 100) + "%, view on Solscan"}</title></circle>
          </a>
        ))}
        <circle cx={x(t1)} cy={y(livePrice)} r="5" className="live-dot" />
        <text x={PL} y={H - 8} className="axis">{timeET(t0)}</text>
        <text x={x(mid)} y={H - 8} textAnchor="middle" className="axis">{timeET(mid)}</text>
        <text x={W - PR} y={H - 8} textAnchor="end" className="axis">{timeET(t1)}</text>
      </svg>
    </div>
  );
}
