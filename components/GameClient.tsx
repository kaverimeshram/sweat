"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useGame, useHistories } from "../app/_lib/client/data";
import { useNow } from "../app/_lib/client/time";
import type { GameView, Kind, Receipt } from "../app/_lib/types";
import { marketPrice } from "../app/_lib/pm";
import { SOLSCAN_ACCOUNT, SOLSCAN_TX, RULES_COMMON, RULES_HALF, RULES_WINNER } from "../app/_lib/env";
import { LEAGUE_NAME, dayET, pickReceipt, receiptHref, short, timeET } from "../app/_lib/format";
import { Score, Status, lockFor, teamTheme } from "./bits";
import { PriceChart } from "./PriceChart";
import { TradePanel } from "./TradePanel";

function ReceiptBlock({ eventId, kind }: { eventId: string; kind: Kind }) {
  const [r, setR] = useState<Receipt | null | undefined>(undefined);
  useEffect(() => {
    let dead = false;
    fetch("/api/keeper/receipts", { cache: "no-store" })
      .then((x) => (x.ok ? x.json() : null))
      .then((rows: Receipt[] | null) => !dead && setR(rows ? pickReceipt(rows, eventId, kind) : null))
      .catch(() => !dead && setR(null));
    return () => {
      dead = true;
    };
  }, [eventId, kind]);
  if (!r) return null;
  return (
    <section className="block-sec receipt">
      <h2 className="h3">Resolve receipt</h2>
      <dl className="kv">
        <div><dt>Result</dt><dd className="num">{r.score}, {r.side.toUpperCase()} paid</dd></div>
        <div><dt>Source</dt><dd><a className="lnk" href={r.source} target="_blank" rel="noreferrer">ESPN summary for event {r.eventId}</a></dd></div>
        <div><dt>sha256</dt><dd className="mono wrap">{r.sha256}</dd></div>
        <div><dt>Raw JSON</dt><dd><a className="lnk" href={receiptHref(r)} download>Download the hashed file</a></dd></div>
        <div><dt>Resolve tx</dt><dd><a className="lnk mono" href={SOLSCAN_TX(r.resolveSig)} target="_blank" rel="noreferrer">{short(r.resolveSig, 8, 8)}</a></dd></div>
        <div><dt>Memo</dt><dd className="mono wrap">{r.memo}</dd></div>
      </dl>
    </section>
  );
}

export function GameClient({ eventId, initial }: { eventId: string; initial: GameView | null }) {
  const g = useGame(eventId, initial);
  const now = useNow();
  const [kind, setKind] = useState<Kind>("winner");
  const hist = useHistories([eventId], 4000);
  useEffect(() => {
    if (g && !g.markets.winner && g.markets.half) setKind("half");
  }, [g && g.markets.winner ? 1 : 0, g && g.markets.half ? 1 : 0]);

  if (!g)
    return (
      <div className="page">
        <h1 className="h1">Game not found</h1>
        <p className="lede">No ESPN event {eventId}. <Link className="lnk" href="/live">Back to Tonight</Link></p>
      </div>
    );
  const m = g.markets[kind] || g.markets.winner || g.markets.half || null;
  const theme = teamTheme(g);
  const price = m ? marketPrice(m, now) : 0.5;
  const lock = m ? lockFor(g, m, now) : null;
  const h = hist[eventId];
  return (
    <div className="page game" style={theme}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/live" className="lnk">Tonight</Link> / {LEAGUE_NAME[g.league]}</nav>
      <section className={"plate " + g.state}>
        <div className="plate-top">
          <Status g={g} />
          {g.note ? <span className="hero-note">{g.note}</span> : null}
          <span className="plate-meta">{dayET(g.startTs)}, {timeET(g.startTs)} ET</span>
        </div>
        <h1 className="sr">{g.away.name} at {g.home.name}</h1>
        <div className="plate-board">
          <div className="hero-team away"><span className="hero-bar" /><span className="hero-abbr">{g.away.abbr}</span><span className="hero-name">{g.away.name}</span><Score n={g.away.score} className="hero-score" /></div>
          <div className="hero-at" aria-hidden>at</div>
          <div className="hero-team home"><span className="hero-bar" /><span className="hero-abbr">{g.home.abbr}</span><span className="hero-name">{g.home.name}</span><Score n={g.home.score} className="hero-score" /></div>
        </div>
        {lock && lock.why !== "settled" ? <div className="banner">{lock.text}. Cash-out stays open until the market closes.</div> : null}
        {g.statusName === "STATUS_POSTPONED" || g.statusName === "STATUS_CANCELED" ? <div className="banner">Postponed. The market settles when the game is played.</div> : null}
      </section>

      {!m ? (
        <div className="empty">
          <h2 className="h2">No line on this game yet</h2>
          <p>The line opens about 3 hours before kickoff, {timeET(g.startTs - 3 * 3600)} ET on {dayET(g.startTs - 3 * 3600)}.</p>
        </div>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Market">
            {(["winner", "half"] as Kind[]).map((k) => (
              <button key={k} role="tab" aria-selected={m.kind === k} disabled={!g.markets[k]} className={"tab-b" + (m.kind === k ? " on" : "")} onClick={() => setKind(k)}>
                {k === "winner" ? "Winner" : "Half"}
              </button>
            ))}
          </div>
          <div className="game-grid">
            <div className="game-main">
              <PriceChart g={g} kind={m.kind} points={h === undefined ? [] : h} livePrice={price} now={now} />
              <section className="block-sec">
                <h2 className="h3">How it settles</h2>
                <p className="rules">{m.kind === "winner" ? RULES_WINNER : RULES_HALF} {RULES_COMMON}</p>
                <p className="rules"><a className="lnk" href={SOLSCAN_ACCOUNT(m.pda)} target="_blank" rel="noreferrer">Market account <span className="mono">{short(m.pda, 6, 6)}</span> on Solscan</a></p>
              </section>
              {m.resolved ? <ReceiptBlock eventId={g.eventId} kind={m.kind} /> : null}
            </div>
            <TradePanel g={g} m={m} now={now} />
          </div>
        </>
      )}
    </div>
  );
}
