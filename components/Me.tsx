"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useFeed } from "../app/_lib/client/data";
import { useNow } from "../app/_lib/client/time";
import { useTrader } from "../app/_lib/client/trader";
import { useToast } from "../app/_lib/client/toast";
import { positionBasis, useTrades, type TradeRec } from "../app/_lib/client/positions";
import { cents, short, usd } from "../app/_lib/format";
import { SOLSCAN_ACCOUNT, SOLSCAN_TX } from "../app/_lib/env";
import { marketPrice, quoteSell } from "../app/_lib/pm";
import type { GameView, MarketView } from "../app/_lib/types";

function stubGame(m: MarketView, trades: TradeRec[]): GameView {
  const t = trades.find((x) => x.market === m.pda);
  const mm = /^(\S+) (?:beats|leads) (\S+?)(?: at half)?\?$/.exec(m.question);
  const home = t ? t.home : mm ? mm[1] : "HOME";
  const away = t ? t.away : mm ? mm[2] : "AWAY";
  const side = (abbr: string) => ({ abbr, name: abbr, logo: null, color: null, score: 0, winner: false, linescores: [] });
  return { eventId: m.eventId, league: "nba", startTs: m.startTs, state: m.resolved ? "post" : "pre", statusName: "", period: 0, displayClock: "", detail: "", note: null, home: side(home), away: side(away), markets: {} };
}

function ShareButton({ rec, nowPrice, g }: { rec: TradeRec; nowPrice: number; g: GameView }) {
  const toast = useToast();
  const sidePx = rec.side === "yes" ? nowPrice : 1 - nowPrice;
  const entry = rec.tokens > 0 ? rec.usdc / rec.tokens : 0;
  const qs = new URLSearchParams({
    team: rec.team, entry: String(Math.round(entry * 100)), now: String(Math.round(sidePx * 100)),
    home: g.home.abbr || rec.home, away: g.away.abbr || rec.away, hs: String(g.home.score || rec.homeScore), as: String(g.away.score || rec.awayScore),
    clock: g.state === "in" ? "Q" + g.period + " " + g.displayClock : g.state === "post" ? "Final" : rec.clock, kind: rec.kind, tx: rec.sig, ev: rec.eventId,
  });
  async function share() {
    const url = location.origin + "/s?" + qs.toString();
    const text = "Bought " + rec.team + " at " + Math.round(entry * 100) + "c. Now " + Math.round(sidePx * 100) + "c.";
    try {
      if (navigator.share) {
        await navigator.share({ title: "Sweat", text, url });
        return;
      }
    } catch {
      return;
    }
    await navigator.clipboard.writeText(url).catch(() => {});
    toast.push({ tone: "info", text: "Card link copied. Paste it in the group chat." });
  }
  return (
    <div className="row-actions">
      <button className="btn amber" onClick={share}>Share sweat card</button>
      <a className="btn ghost" href={"/api/card?" + qs.toString()} target="_blank" rel="noreferrer">Preview card</a>
    </div>
  );
}

function PositionRow({ m, g, side, raw, trades, now }: { m: MarketView; g: GameView; side: "yes" | "no"; raw: number; trades: TradeRec[]; now: number }) {
  const tr = useTrader();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const team = side === "yes" ? g.home : g.away;
  const held = raw / 1e6;
  const yesPx = marketPrice(m, now);
  const winning = m.resolved && (m.winningSide === 1) === (side === "yes");
  const sellQ = !m.resolved && now < m.endTs ? quoteSell(m, side, raw, now) : null;
  const value = m.resolved ? (winning ? held : 0) : sellQ ? sellQ.net / 1e6 : 0;
  const basis = positionBasis(trades, m.pda, side, held);
  const pnl = basis.covers ? value + basis.received - basis.spent : null;
  const lastBuy = [...trades].reverse().find((x) => x.market === m.pda && x.side === side && x.type === "buy");
  const status = m.resolved ? (winning ? { t: "Won", c: "up" } : { t: "Lost", c: "down" }) : now >= m.endTs ? { t: "Settling", c: "amber" } : g.state === "in" ? { t: "Live", c: "amber" } : { t: "Open", c: "" };
  async function act() {
    setBusy(true);
    try {
      if (m.resolved) {
        const r = await tr.claim(g, m, side, raw);
        toast.push({ tone: "ok", text: "Claimed " + usd(held), sig: r.sig });
      } else {
        const r = await tr.sell(g, m, side, raw);
        toast.push({ tone: "ok", text: "Cashed out " + team.abbr + " for " + usd(r.usdc), sig: r.sig });
      }
    } catch (e: any) {
      toast.push({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="prow">
      <div className="prow-main">
        <span className={"pill " + status.c}>{status.t}</span>
        <Link href={"/g/" + m.eventId} className="prow-game">{g.away.abbr} at {g.home.abbr}</Link>
        <span className="prow-kind">{m.kind === "winner" ? "Winner" : "Half"}: {team.abbr} {m.kind === "winner" ? "wins" : "leads at half"}</span>
      </div>
      <dl className="prow-nums">
        <div><dt>Shares</dt><dd className="num">{held.toLocaleString("en-US", { maximumFractionDigits: 2 })}</dd></div>
        <div><dt>Entry</dt><dd className="num">{basis.avgEntry !== null && basis.covers ? cents(basis.avgEntry) : "n/a"}</dd></div>
        <div><dt>Price now</dt><dd className="num">{cents(side === "yes" ? yesPx : 1 - yesPx)}</dd></div>
        <div><dt>{m.resolved ? "Payout" : "Cash-out"}</dt><dd className="num">{usd(value)}</dd></div>
        <div><dt>P&amp;L</dt><dd className={"num " + (pnl === null ? "" : pnl >= 0 ? "up" : "down")}>{pnl === null ? "n/a" : (pnl >= 0 ? "+" : "-") + usd(Math.abs(pnl))}</dd></div>
      </dl>
      <div className="prow-act">
        {m.resolved ? (
          winning ? <button className="btn amber" disabled={busy} onClick={act}>{busy ? "Claiming" : "Claim " + usd(held)}</button> : <span className="fine">No payout</span>
        ) : (
          <button className="btn solid" disabled={busy || !sellQ} onClick={act}>{busy ? "Cashing out" : sellQ ? "Cash out " + usd(value) : "Closed"}</button>
        )}
        <Link className="btn ghost" href={"/g/" + m.eventId}>Open game</Link>
      </div>
      {lastBuy ? <ShareButton rec={lastBuy} nowPrice={yesPx} g={g} /> : null}
    </article>
  );
}

export function Me() {
  const tr = useTrader();
  const feed = useFeed();
  const now = useNow();
  const trades = useTrades(tr.address);
  const gameById = useMemo(() => new Map(feed.games.map((g) => [g.eventId, g])), [feed]);
  const rows = useMemo(() => {
    const out: { m: MarketView; side: "yes" | "no"; raw: number }[] = [];
    for (const m of feed.markets) {
      const y = tr.holdings.get(m.yesMint) || 0, n = tr.holdings.get(m.noMint) || 0;
      if (y > 0) out.push({ m, side: "yes", raw: y });
      if (n > 0) out.push({ m, side: "no", raw: n });
    }
    return out;
  }, [feed, tr.holdings]);
  const total = rows.reduce((s, r) => {
    if (r.m.resolved) return s + ((r.m.winningSide === 1) === (r.side === "yes") ? r.raw / 1e6 : 0);
    if (now >= r.m.endTs) return s;
    return s + quoteSell(r.m, r.side, r.raw, now).net / 1e6;
  }, 0);
  const history = [...trades].reverse();
  return (
    <div className="page me">
      <div className="masthead">
        <div>
          <h1 className="h1">Me</h1>
          <p className="lede">Your positions, live cash-out values and claims.</p>
        </div>
      </div>
      <section className="summary" aria-label="Wallet summary">
        <div className="sum"><small>mUSDC</small><b className="num">{tr.usdc === null ? "\u2026" : usd(tr.usdc)}</b></div>
        <div className="sum"><small>Positions worth</small><b className="num">{usd(total)}</b></div>
        <div className="sum"><small>Open positions</small><b className="num">{rows.length}</b></div>
        <div className="sum wide"><small>{tr.mode === "wallet" ? tr.walletName : "Instant wallet"}</small>
          {tr.address ? <a className="mono lnk" href={SOLSCAN_ACCOUNT(tr.address)} target="_blank" rel="noreferrer">{short(tr.address, 8, 8)}</a> : <b>loading</b>}
        </div>
      </section>

      <h2 className="h2">Positions</h2>
      {rows.length ? (
        <div className="plist">
          {rows.map((r) => (
            <PositionRow key={r.m.pda + r.side} m={r.m} g={gameById.get(r.m.eventId) || stubGame(r.m, trades)} side={r.side} raw={r.raw} trades={trades} now={now} />
          ))}
        </div>
      ) : (
        <div className="empty"><p>{tr.ready ? "No shares in this wallet yet." : "Reading your wallet."} <Link className="lnk" href="/live">Pick a game on Tonight</Link></p></div>
      )}

      <h2 className="h2">Trades on this device</h2>
      {history.length ? (
        <div className="thist">
          {history.map((t) => (
            <div key={t.id} className="trow">
              <span className={"pill " + (t.type === "buy" ? "" : t.type === "sell" ? "amber" : "up")}>{t.type}</span>
              <span className="trow-g">{t.away} at {t.home}, {t.kind === "winner" ? "Winner" : "Half"}, {t.team}</span>
              <span className="num trow-n">{usd(t.usdc)}</span>
              <time className="trow-t">{new Date(t.ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
              <a className="lnk mono" href={SOLSCAN_TX(t.sig)} target="_blank" rel="noreferrer">{short(t.sig, 5, 5)}</a>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><p>Your buys and cash-outs show up here with their Solscan links.</p></div>
      )}
    </div>
  );
}
