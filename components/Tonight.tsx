"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useFeed, useHistories } from "../app/_lib/client/data";
import { useNow } from "../app/_lib/client/time";
import { loadStake, saveStake } from "../app/_lib/client/positions";
import { LEAGUE_NAME, dayET, timeET, usd } from "../app/_lib/format";
import type { GameView, MarketView } from "../app/_lib/types";
import { MarketCell, Score, Status, TeamLine, teamTheme } from "./bits";
import { useTrader } from "../app/_lib/client/trader";
import { unclaimed } from "../app/_lib/pm";
import { pickFeatured } from "../core/featured.cjs";

const realMarkets = (g: GameView) => [g.markets.winner, g.markets.half].filter((m) => m && !m.e2e) as NonNullable<GameView["markets"]["winner"]>[];
export const hasLine = (g: GameView) => realMarkets(g).length > 0;

function StakeChips({ stake, setStake }: { stake: number; setStake: (n: number) => void }) {
  return (
    <div className="stake" role="radiogroup" aria-label="Stake per tap">
      <span className="stake-l">Tap buys</span>
      {[5, 10, 25].map((v) => (
        <button key={v} role="radio" aria-checked={stake === v} className={"chip" + (stake === v ? " on" : "")} onClick={() => { setStake(v); saveStake(v); }}>
          {usd(v, 0)}
        </button>
      ))}
    </div>
  );
}

function Row({ g, hist, stake }: { g: GameView; hist: any; stake: number }) {
  const theme = teamTheme(g);
  return (
    <article className={"row " + g.state} style={theme}>
      <Link href={"/g/" + g.eventId} className="row-main" aria-label={g.away.abbr + " at " + g.home.abbr + ", open the game"}>
        <div className="row-status">
          <Status g={g} />
          {g.note ? <span className="row-note">{g.note}</span> : null}
        </div>
        <div className="row-teams">
          <TeamLine t={g.away} side="away" winner={g.state === "post" && g.away.winner} />
          <TeamLine t={g.home} side="home" winner={g.state === "post" && g.home.winner} />
        </div>
      </Link>
      <div className="row-mk">
        {g.markets.winner && !g.markets.winner.e2e ? <MarketCell g={g} m={g.markets.winner} hist={hist} stake={stake} /> : <div className="mk none">Winner line opens before kickoff</div>}
        {g.markets.half && !g.markets.half.e2e ? <MarketCell g={g} m={g.markets.half} hist={hist} stake={stake} /> : <div className="mk none">Half line opens before kickoff</div>}
      </div>
    </article>
  );
}

function Hero({ g, hist, stake }: { g: GameView; hist: any; stake: number }) {
  const theme = teamTheme(g);
  const w = g.markets.winner && !g.markets.winner.e2e ? g.markets.winner : null;
  const h = g.markets.half && !g.markets.half.e2e ? g.markets.half : null;
  return (
    <section className={"hero " + g.state} style={theme} aria-label="Headline game">
      <div className="hero-top">
        <Status g={g} />
        <span className="hero-note">Featured tonight</span>
        {g.note ? <span className="hero-note">{g.note}</span> : null}
        <Link className="hero-open" href={"/g/" + g.eventId}>Open the line</Link>
      </div>
      <div className="hero-board">
        <div className="hero-team away">
          <span className="hero-bar" />
          <span className="hero-abbr">{g.away.abbr}</span>
          <span className="hero-name">{g.away.name}</span>
          <Score n={g.away.score} className="hero-score" />
        </div>
        <div className="hero-at" aria-hidden>at</div>
        <div className="hero-team home">
          <span className="hero-bar" />
          <span className="hero-abbr">{g.home.abbr}</span>
          <span className="hero-name">{g.home.name}</span>
          <Score n={g.home.score} className="hero-score" />
        </div>
      </div>
      <div className="hero-mk">
        {w ? <MarketCell g={g} m={w} hist={hist} stake={stake} big /> : null}
        {h ? <MarketCell g={g} m={h} hist={hist} stake={stake} /> : null}
      </div>
    </section>
  );
}

function ClaimBanner({ markets }: { markets: MarketView[] }) {
  const tr = useTrader();
  const c = unclaimed(markets, tr.holdings);
  if (!c.count) return null;
  return (
    <Link href="/me" className="claimbar" role="status">
      <span className="pill amber">{c.count} unclaimed</span>
      <span>{usd(c.usdc)} won and waiting in your wallet</span>
      <b>Claim now</b>
    </Link>
  );
}

export function Tonight() {
  const feed = useFeed();
  const now = useNow();
  const [stake, setStake] = useState(10);
  useEffect(() => setStake(loadStake()), []);

  const lined = useMemo(() => feed.games.filter(hasLine), [feed]);
  const hero = useMemo(() => pickFeatured(lined) as GameView | null, [lined]);
  const upcomingNoLine = useMemo(() => feed.games.filter((g) => !hasLine(g) && g.state === "pre"), [feed]);
  const histIds = useMemo(() => lined.filter((g) => g.state !== "pre" || (hero && g.eventId === hero.eventId)).map((g) => g.eventId).slice(0, 12), [lined, hero]);
  const hist = useHistories(histIds, 6000);

  const groups = useMemo(() => {
    const byLeague = new Map<string, GameView[]>();
    for (const g of lined) {
      if (hero && g.eventId === hero.eventId) continue;
      if (!byLeague.has(g.league)) byLeague.set(g.league, []);
      byLeague.get(g.league)!.push(g);
    }
    return Array.from(byLeague, ([lg, games]) => {
      games.sort((a, b) => a.startTs - b.startTs);
      const slots: { key: string; label: string; games: GameView[] }[] = [];
      for (const g of games) {
        const key = dayET(g.startTs) + " " + timeET(g.startTs);
        let s = slots[slots.length - 1];
        if (!s || s.key !== key) {
          s = { key, label: dayET(g.startTs) + ", " + timeET(g.startTs) + " ET", games: [] };
          slots.push(s);
        }
        s.games.push(g);
      }
      return { lg, first: games[0].startTs, slots };
    }).sort((a, b) => a.first - b.first);
  }, [lined, hero]);

  const nextGame = useMemo(() => feed.games.filter((g) => g.state === "pre").sort((a, b) => a.startTs - b.startTs)[0], [feed]);

  return (
    <div className="page tonight">
      <div className="masthead">
        <div>
          <h1 className="h1">Tonight</h1>
          <p className="lede">The watch-party line. One featured game a night, deep enough that a $10 tap fills near the shown price, with a settlement receipt on Solana that no sportsbook gives.</p>
        </div>
        <StakeChips stake={stake} setStake={setStake} />
      </div>

      <ClaimBanner markets={feed.markets} />

      {hero ? <Hero g={hero} hist={hist[hero.eventId]} stake={stake} /> : null}

      {!lined.length && !feed.chainOk ? (
        <div className="empty">
          <h2 className="h2">Reading the lines from Solana devnet</h2>
          <p>The lines load as soon as the devnet RPC answers. This page retries every 2 seconds.</p>
        </div>
      ) : null}
      {!lined.length && feed.chainOk ? (
        <div className="empty">
          <h2 className="h2">No open lines yet</h2>
          <p>{nextGame ? "Next game starts " + dayET(nextGame.startTs) + " at " + timeET(nextGame.startTs) + " ET, " + nextGame.away.abbr + " at " + nextGame.home.abbr + "." : "The schedule has no games in the next two days."}</p>
        </div>
      ) : null}

      {groups.map((grp) => (
        <section key={grp.lg} className="league" aria-label={LEAGUE_NAME[grp.lg]}>
          <h2 className="league-h">{LEAGUE_NAME[grp.lg]}</h2>
          {grp.slots.map((s) => (
            <div key={s.key} className="slot">
              <h3 className="slot-h">{s.label}</h3>
              {s.games.map((g) => (
                <Row key={g.eventId} g={g} hist={hist[g.eventId]} stake={stake} />
              ))}
            </div>
          ))}
        </section>
      ))}

      {upcomingNoLine.length ? (
        <section className="league" aria-label="Lines opening soon">
          <h2 className="league-h">Lines opening soon</h2>
          <ul className="soon">
            {upcomingNoLine.slice(0, 12).map((g) => (
              <li key={g.eventId}>
                <Link href={"/g/" + g.eventId} className="soon-row">
                  <span className="soon-teams">{g.away.abbr} at {g.home.abbr}</span>
                  <span className="soon-lg">{LEAGUE_NAME[g.league]}</span>
                  <span className="soon-time">Line opens {timeET(g.startTs - 3 * 3600)} ET, {dayET(g.startTs - 3 * 3600)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <span hidden>{Math.floor(now)}</span>
    </div>
  );
}
