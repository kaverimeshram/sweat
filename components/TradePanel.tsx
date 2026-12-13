"use client";
import { useEffect, useState } from "react";
import type { GameView, MarketView } from "../app/_lib/types";
import { cents, microUsd, usd } from "../app/_lib/format";
import { marketPrice, quoteBuy, quoteSell, sidePrice } from "../app/_lib/pm";
import { useTrader } from "../app/_lib/client/trader";
import { useToast } from "../app/_lib/client/toast";
import { positionBasis, useTrades } from "../app/_lib/client/positions";
import { SOLSCAN_TX } from "../app/_lib/env";
import { BuyNote, Pct, lockFor, useBuy } from "./bits";

const CHIPS = [5, 10, 25];

function Position({ g, m, side, now }: { g: GameView; m: MarketView; side: "yes" | "no"; now: number }) {
  const tr = useTrader();
  const toast = useToast();
  const trades = useTrades(tr.address);
  const [busy, setBusy] = useState(false);
  const raw = tr.holdings.get(side === "yes" ? m.yesMint : m.noMint) || 0;
  const team = side === "yes" ? g.home : g.away;
  const live = !m.resolved && now < m.endTs;
  const sellQ = raw > 0 ? quoteSell(m, side, raw, now) : null;
  const held = raw / 1e6;
  const basis = positionBasis(trades, m.pda, side, held);
  const winning = m.resolved && (m.winningSide === 1) === (side === "yes");
  if (raw <= 0) return null;
  const value = m.resolved ? (winning ? held : 0) : sellQ ? sellQ.net / 1e6 : 0;
  const pnl = basis.covers ? value + basis.received - basis.spent : null;

  async function act() {
    setBusy(true);
    try {
      if (m.resolved) {
        const r = await tr.claim(g, m, side, raw);
        toast.push({ tone: "ok", text: "Claimed " + usd(held) + " for " + team.abbr, sig: r.sig });
      } else {
        const r = await tr.sell(g, m, side, raw);
        toast.push({ tone: "ok", text: "Cashed out " + team.abbr + " for " + usd(r.usdc), sig: r.sig });
      }
    } catch (e: any) {
      toast.push({ tone: "bad", text: e.message || "Trade failed" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={"pos " + side} style={{ ["--t" as any]: side === "yes" ? "var(--home)" : "var(--away)" }}>
      <div className="pos-head">
        <span className="pos-team">{team.abbr}</span>
        <span className="pos-held">{held.toLocaleString("en-US", { maximumFractionDigits: 2 })} shares</span>
        <span className="pos-pays">pays {usd(held)} if {team.abbr} {m.kind === "winner" ? "wins" : "leads at half"}</span>
      </div>
      <div className="pos-grid">
        <div><small>{m.resolved ? (winning ? "Paid out" : "Result") : "Cash-out now"}</small><b className="num">{m.resolved && !winning ? "Lost" : usd(value)}</b></div>
        <div><small>Avg entry</small><b className="num">{basis.avgEntry !== null && basis.covers ? cents(basis.avgEntry) : "n/a"}</b></div>
        <div><small>P&amp;L</small><b className={"num " + (pnl === null ? "" : pnl >= 0 ? "up" : "down")}>{pnl === null ? "n/a" : (pnl >= 0 ? "+" : "-") + usd(Math.abs(pnl))}</b></div>
      </div>
      {m.resolved ? (
        winning ? (
          <button className="btn amber block" disabled={busy} onClick={act}>{busy ? "Claiming" : "Claim " + usd(held)}</button>
        ) : null
      ) : (
        <>
          <button className="btn solid block" disabled={busy || !live} onClick={act}>{busy ? "Cashing out" : live ? "Cash out " + usd(value) : "Closed"}</button>
          {sellQ ? <p className="fine">Receive at least {microUsd(sellQ.minOut)} (1% slippage). 2% fee on the USDC leg is included.</p> : null}
        </>
      )}
    </div>
  );
}

export function TradePanel({ g, m, now }: { g: GameView; m: MarketView; now: number }) {
  const tr = useTrader();
  const buy = useBuy();
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [stake, setStake] = useState(10);
  // /g/<id>?side=no arrives from the landing's buy buttons
  useEffect(() => { if (new URLSearchParams(window.location.search).get("side") === "no") setSide("no"); }, []);
  const p = marketPrice(m, now);
  const lock = lockFor(g, m, now);
  const team = side === "yes" ? g.home : g.away;
  const q = quoteBuy(m, side, stake * 1e6, now);
  const tokens = q.tokens / 1e6;
  const px = sidePrice(p, side);
  const afterSide = sidePrice(q.priceAfterYes, side);
  const busy = buy.busy === m.pda + side;
  const verb = m.kind === "winner" ? "wins" : "leads at half";
  return (
    <aside className="panel" aria-label="Trade panel">
      <div className="panel-head">
        <h2 className="h3">{m.kind === "winner" ? "Winner line" : "Half line"}</h2>
        <Pct p={p} className="panel-pct" />
      </div>
      <p className="panel-q">{m.question}</p>

      {m.resolved ? (
        <div className="settled-box">
          <b>{m.winningSide === 1 ? g.home.abbr : g.away.abbr} {m.kind === "winner" ? "won" : "led at half"}</b>
          <span>{m.winningSide === 1 ? "YES" : "NO"} paid. Trading is closed, winning shares claim below.</span>
        </div>
      ) : null}

      {!m.resolved ? (<>
      <div className="sides" role="radiogroup" aria-label="Pick a side">
        <button role="radio" aria-checked={side === "yes"} className={"side home" + (side === "yes" ? " on" : "")} onClick={() => setSide("yes")}>
          <span className="side-t">Buy {g.home.abbr}</span><span className="side-p">{cents(p)}</span>
        </button>
        <button role="radio" aria-checked={side === "no"} className={"side away" + (side === "no" ? " on" : "")} onClick={() => setSide("no")}>
          <span className="side-t">Buy {g.away.abbr}</span><span className="side-p">{cents(1 - p)}</span>
        </button>
      </div>

      <div className="chips" role="radiogroup" aria-label="Amount">
        {CHIPS.map((c) => (
          <button key={c} role="radio" aria-checked={stake === c} className={"chip xl" + (stake === c ? " on" : "")} onClick={() => setStake(c)}>
            {usd(c, 0)}
          </button>
        ))}
      </div>

      <dl className="quote">
        <div><dt>You receive</dt><dd className="num">{tokens.toLocaleString("en-US", { maximumFractionDigits: 2 })} {team.abbr} shares</dd></div>
        <div><dt>Pays</dt><dd className="num up">{usd(tokens)} if {team.abbr} {verb}</dd></div>
        <div><dt>Avg price</dt><dd className="num">{cents(q.avgPrice)} <small>(now {cents(px)}, after {cents(afterSide)})</small></dd></div>
        <div><dt>Slippage</dt><dd className="num">min {(q.minOut / 1e6).toFixed(2)} shares, impact {(q.impact * 100).toFixed(1)}%</dd></div>
        <div><dt>Fee</dt><dd className="num">{usd(stake * 0.02)} (2% of the USDC leg)</dd></div>
      </dl>

      <button
        className="btn cta block"
        style={{ ["--t" as any]: side === "yes" ? "var(--home)" : "var(--away)", ["--ti" as any]: side === "yes" ? "var(--home-ink)" : "var(--away-ink)" }}
        disabled={!!lock || !tr.address || !!buy.busy}
        onClick={() => buy.run(g, m, side, stake)}
      >
        {lock ? lock.text : busy ? "Sending to Solana" : "Buy " + team.abbr + " " + usd(stake, 0)}
      </button>
      <BuyNote s={buy.status} />
      {tr.usdc !== null && tr.usdc < stake && !lock ? <p className="fine warn">Balance {usd(tr.usdc)}. Tap Faucet for 1,000 mUSDC.</p> : null}
      </>) : null}

      <Position g={g} m={m} side="yes" now={now} />
      <Position g={g} m={m} side="no" now={now} />
    </aside>
  );
}
