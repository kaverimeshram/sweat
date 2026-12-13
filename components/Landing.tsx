"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useFeed, useHistories } from "../app/_lib/client/data";
import { useNow } from "../app/_lib/client/time";
import { SOLSCAN_TX } from "../app/_lib/env";
import { LEAGUE_NAME, cents, dayET, timeET, usd } from "../app/_lib/format";
import { marketPrice, quoteBuy, sidePrice } from "../app/_lib/pm";
import type { GameView, MarketView } from "../app/_lib/types";
import { Pct, Spark, Status, TeamLine, lockFor, teamTheme } from "./bits";
import { hasLine } from "./Tonight";
import { pickFeatured } from "../core/featured.cjs";
import replay from "../app/_lib/replay.json";
import receipt from "../receipts/401937101-winner.receipt.json";

type Side = "yes" | "no";
const SIDES: Side[] = ["yes", "no"];
const c1 = (p: number) => (p * 100).toFixed(1) + "\u00A2";
const featuredMarket = (g: GameView) => (g.markets.winner && !g.markets.winner.e2e ? g.markets.winner : g.markets.half!);
const gameHref = (g: GameView, side: Side) => "/g/" + g.eventId + "?side=" + side;

function until(secs: number) {
  const m = Math.max(0, Math.floor(secs / 60)), h = Math.floor(m / 60);
  return h >= 48 ? Math.floor(h / 24) + " days" : h ? h + "h " + (m % 60) + "m" : m + "m " + Math.floor(secs % 60) + "s";
}

function LiveCard({ g, m, now }: { g: GameView; m: MarketView; now: number }) {
  const hist = useHistories([g.eventId], 6000)[g.eventId];
  const p = marketPrice(m, now);
  const lock = lockFor(g, m, now);
  const q = quoteBuy(m, "yes", 10e6, now);
  const verb = m.kind === "winner" ? "to win" : "to lead at half";
  return (
    <section data-ui className="ld-card" style={teamTheme(g)} aria-label="Tonight's featured game">
      <div className="ld-card-top">
        <Status g={g} />
        <span>{g.state === "pre" && g.startTs > now ? "Starts in " + until(g.startTs - now) : g.note || LEAGUE_NAME[g.league]}</span>
      </div>
      <Link href={"/g/" + g.eventId} className="ld-teams" aria-label={g.away.name + " at " + g.home.name}>
        <TeamLine t={g.away} side="away" />
        <TeamLine t={g.home} side="home" />
      </Link>
      <div className="ld-line">
        <div>
          <Pct p={p} className="ld-pct" />
          <span className="ld-line-l">{g.home.abbr} {verb}</span>
        </div>
        <Spark points={hist} now={now} price={p} kind={m.kind} w={320} h={96} />
      </div>
      <div className="ld-buys">
        {SIDES.map((s) => {
          const team = s === "yes" ? g.home : g.away;
          return (
            <Link key={s} href={gameHref(g, s)} className={"buy " + (s === "yes" ? "home" : "away")}>
              <span className="buy-team">Buy {team.abbr}</span>
              <span className="buy-px">{cents(sidePrice(p, s))}</span>
            </Link>
          );
        })}
      </div>
      <p className="ld-quote num">
        {lock ? lock.text : "$10 on " + g.home.abbr + " fills at " + c1(q.avgPrice) + " and pays " + usd(q.tokens / 1e6) + " if " + g.home.abbr + (m.kind === "winner" ? " wins" : " leads at half")}
      </p>
    </section>
  );
}

function Replay() {
  const pts = replay.points as [number, number, number | null, number, number][];
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  // x is play time as recorded: breaks in the feed (halftime) are held to 30 s each
  const run = pts.reduce<number[]>((acc, p, i) => [...acc, i ? acc[i - 1] + Math.min(30, p[0] - pts[i - 1][0]) : 0], []);
  const at = new Map(pts.map((p, i) => [p[0], (run[i] / run[run.length - 1]) * 1000]));
  const x = (t: number) => at.get(t)!;
  const y = (p: number) => 4 + (1 - p) * 292;
  const path = (i: 1 | 2) => pts.filter((p) => p[i] !== null).map((p, n) => (n ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[i]!).toFixed(1)).join(" ");
  const prices = pts.map((p) => p[1]);
  const gaps = pts.filter((p) => p[2] !== null).map((p) => Math.abs(p[1] - p[2]!));
  const gap = (100 * gaps.reduce((a, b) => a + b, 0)) / gaps.length;
  const [h, a] = receipt.score.split("-");
  return (
    <section className="ld-sec">
      <div className="ld-head">
        <h2 className="ld-h2">The game moves the line</h2>
        <p className="ld-p">
          {replay.awayName} at {replay.homeName}, {dayET(replay.startTs)}. The lead changed {replay.leadChanges} times and the {replay.home} price on Solana ranged from {cents(Math.min(...prices))} to {cents(Math.max(...prices))}, within {gap.toFixed(1)}&cent; of ESPN win probability on average.
        </p>
      </div>
      <figure data-ui className="ld-replay">
        <figcaption>
          <b className="num">{replay.away} {a}, {replay.home} {h}</b>
          <span className="lg solid">{replay.home} price on chain</span>
          <span className="lg dotted">ESPN win probability</span>
        </figcaption>
        <svg viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label={"Price of " + replay.home + " through the game"}>
          <path d={path(2)} className="fair" />
          <path d={path(1)} className="pool" />
        </svg>
        <div className="ld-axis num"><span>{timeET(t0)} ET</span><span>Scale 0 to 100&cent;</span><span>{timeET(t1)} ET</span></div>
      </figure>
    </section>
  );
}

function Fill({ g, m, now }: { g: GameView; m: MarketView; now: number }) {
  const [stake, setStake] = useState(10);
  const p = marketPrice(m, now);
  return (
    <section className="ld-sec ld-split">
      <div className="ld-head">
        <h2 className="ld-h2">$10 fills near the shown price</h2>
        <p className="ld-p">The featured pool is seeded deep and topped up by the keeper. These are the live quotes on {g.away.abbr} at {g.home.abbr}, read from the pool reserves with the 2% fee included. Try a size.</p>
        <div className="stake" role="radiogroup" aria-label="Stake size">
          {[5, 10, 25, 100].map((v) => (
            <button key={v} role="radio" aria-checked={stake === v} className={"chip" + (stake === v ? " on" : "")} onClick={() => setStake(v)}>{usd(v, 0)}</button>
          ))}
        </div>
      </div>
      <div data-ui className="ld-fills" style={teamTheme(g)}>
        {SIDES.map((s) => {
          const team = s === "yes" ? g.home : g.away;
          const q = quoteBuy(m, s, stake * 1e6, now);
          return (
            <Link key={s} href={gameHref(g, s)} className={"ld-fill " + (s === "yes" ? "home" : "away")}>
              <span className="ld-fill-team">{team.abbr}</span>
              <span><b className="num">{c1(sidePrice(p, s))}</b>shown</span>
              <span><b className="num">{c1(q.avgPrice)}</b>your fill</span>
              <span className="ld-fill-pays num">{usd(stake, 0)} pays {usd(q.tokens / 1e6)}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Receipt() {
  const [h, a] = receipt.score.split("-");
  return (
    <section className="ld-sec ld-split ld-settle">
      <div className="ld-head">
        <h2 className="ld-h2">A receipt you can verify</h2>
        <p className="ld-p">No sportsbook hands you this. At the final the keeper hashes the ESPN summary file, then resolves the market in a transaction that carries the sha256 in an SPL Memo. Download the file, hash it yourself, compare it with the chain.</p>
        <p className="ld-p"><Link className="lnk" href="/receipts">Every settled line on Receipts</Link></p>
      </div>
      <article data-ui className="ld-slip">
        <h3 className="num">{replay.away} {a}, {replay.home} {h}</h3>
        <p>{receipt.question} <b>{receipt.side.toUpperCase()} paid</b></p>
        <dl>
          <dt>sha256 of the ESPN summary</dt>
          <dd><code>{receipt.sha256}</code></dd>
          <dt>Memo on the resolve transaction</dt>
          <dd><code>{receipt.memo}</code></dd>
        </dl>
        <a className="btn solid-dark" href={SOLSCAN_TX(receipt.resolveSig)} target="_blank" rel="noreferrer">Open the resolve transaction</a>
      </article>
    </section>
  );
}

function Depth({ g, m, now }: { g: GameView; m: MarketView; now: number }) {
  const span = m.endTs - m.startTs;
  const at = (t: number) => Math.min(1, Math.max(0, (t - m.startTs) / span));
  const top = (f: number) => (4 + (1 - Math.sqrt(1 - f)) * 92).toFixed(2) + "%";
  const d = Array.from({ length: 121 }, (_, i) => (i ? "L" : "M") + (i / 120) * 1000 + " " + (4 + (1 - Math.sqrt(1 - i / 120)) * 92) * 3).join(" ");
  const left = Math.sqrt(Math.max(0, 1 - at(now)));
  return (
    <section className="ld-sec ld-split">
      <div className="ld-head">
        <h2 className="ld-h2">Quoted with no maker online</h2>
        <p className="ld-p">The pm-AMM scales liquidity by the square root of the time left, L&#8320; &times; &radic;(T &minus; t). Every game is priced on both sides at any second, and the pool pulls depth back as the final nears, when one basket moves the true odds the most.</p>
        <p className="ld-p num">{g.away.abbr} at {g.home.abbr} holds {Math.round(left * 100)}% of its opening depth right now.</p>
      </div>
      <figure data-ui className="ld-depth">
        <figcaption>Liquidity in the {g.away.abbr} at {g.home.abbr} pool</figcaption>
        <div className="ld-depth-plot">
          <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden><path d={d} className="pool" /></svg>
          <i className="ld-dot now" style={{ left: at(now) * 100 + "%", top: top(at(now)) }} />
          <i className="ld-dot" style={{ left: at(g.startTs) * 100 + "%", top: top(at(g.startTs)) }} />
        </div>
        <div className="ld-axis"><span>Line opens {dayET(m.startTs)}</span><span className="ld-key now">Now</span><span className="ld-key">Tip-off {timeET(g.startTs)} ET</span><span>Final</span></div>
      </figure>
    </section>
  );
}

export function Landing({ numbers }: { numbers: React.ReactNode }) {
  const feed = useFeed();
  const now = useNow();
  const g = useMemo(() => pickFeatured(feed.games.filter(hasLine)) as GameView | null, [feed]);
  const m = g ? featuredMarket(g) : null;
  const cta = <Link href="/live" className="btn amber ld-cta">Open tonight&rsquo;s games</Link>;
  return (
    <div className="ld">
      <div className="ld-hero">
        <div className="ld-title">
          <h1 className="ld-h1">The watch-party line</h1>
          <p className="ld-sub">Take a side on the game your group is watching. Cash out any second or hold to the final.</p>
        </div>
        {g && m ? (
          <LiveCard g={g} m={m} now={now} />
        ) : (
          <div className="empty ld-card-wait">
            <h2 className="h2">{feed.chainOk ? "The next line is on its way" : "Reading the line from Solana devnet"}</h2>
            <p>The featured game appears here the moment its market is quoted.</p>
          </div>
        )}
        <div className="ld-go">{cta}</div>
      </div>
      <Replay />
      {g && m ? <Fill g={g} m={m} now={now} /> : null}
      <Receipt />
      <section className="ld-sec">
        <h2 className="ld-h2">Live from the chain</h2>
        {numbers}
      </section>
      {g && m ? <Depth g={g} m={m} now={now} /> : null}
      <section className="ld-end">
        <h2 className="ld-h2">Send the link to the group chat</h2>
        {cta}
        <p className="ld-p">
          Solana devnet with test mUSDC. <a className="lnk" href="https://github.com/kaverimeshram/sweat" target="_blank" rel="noreferrer">Source on GitHub</a>
        </p>
      </section>
    </div>
  );
}
