import { getStats } from "../_lib/server/stats";
import { SOLSCAN_ACCOUNT } from "../_lib/env";
import { short, usd } from "../_lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stats" };

const hms = (ms: number) => new Date(ms).toISOString().slice(11, 19) + "Z";

export default async function Page() {
  const s = await getStats();
  const T = s.totals;
  const banner = !s.ok ? (
    <div className="banner" role="alert">
      {s.loading
        ? "Reading the chain, figures are not ready yet. Reload in a few seconds."
        : T && s.lastGoodAt
          ? "RPC unavailable, showing last good values from " + hms(s.lastGoodAt) + ". Retrying."
          : "RPC unavailable, no figures read yet. Retrying."}
      {s.error && !s.loading ? <small className="mono"> {s.error}</small> : null}
    </div>
  ) : null;
  if (!T || !s.markets || !s.wallets)
    return (
      <div className="page stats">
        <div className="masthead"><div><h1 className="h1">Stats</h1></div></div>
        {banner}
        <div className="empty"><h2 className="h2">Unavailable</h2><p>The devnet RPC has not answered yet. Reload in a moment.</p></div>
      </div>
    );
  const big: { l: string; v: string; sub: string }[] = [
    { l: "Players", v: String(T.wallets), sub: "unique non-team wallets that traded" },
    { l: "Trades", v: String(T.trades), sub: "swaps by those wallets" },
    { l: "Volume", v: usd(T.volume, 0), sub: "USDC leg of those swaps" },
    { l: "Creator fees", v: usd(T.creatorFees), sub: "1% of volume, paid to the market creator" },
    { l: "Settled", v: T.resolved + " / " + T.markets, sub: "markets resolved from the ESPN final" },
  ];
  return (
    <div className="page stats">
      <div className="masthead">
        <div>
          <h1 className="h1">Stats</h1>
          <p className="lede">Read straight from Solana devnet: every swap and resolve on every Sweat market, parsed from transaction signatures. {s.teamWallets.length} team wallet{s.teamWallets.length === 1 ? "" : "s"} excluded.</p>
        </div>
      </div>
      {banner}
      {s.backfilling ? <p className="fine">Indexing older trades, figures are still growing.</p> : null}
      <section className="bigstats" aria-label="Traction">
        {big.map((b) => (
          <div key={b.l} className="bs">
            <small>{b.l}</small>
            <b className="num">{b.v}</b>
            <span>{b.sub}</span>
          </div>
        ))}
      </section>

      <h2 className="h2">By market</h2>
      <div className="mtable" role="table" aria-label="Markets">
        <div className="mt-h" role="row">
          <span role="columnheader">Market</span><span role="columnheader" className="r">Players</span><span role="columnheader" className="r">Trades</span><span role="columnheader" className="r">Volume</span><span role="columnheader">Status</span><span role="columnheader" className="r">Chain</span>
        </div>
        {s.markets.length === 0 ? <div className="empty"><p>No Sweat markets are on chain yet.</p></div> : null}
        {s.markets.map((m) => (
          <div key={m.pda} className="mt-r" role="row">
            <span role="cell" className="mt-q">{m.question}<small className="mono">#{m.eventId}</small></span>
            <span role="cell" className="r num">{m.wallets}</span>
            <span role="cell" className="r num">{m.trades}</span>
            <span role="cell" className="r num">{usd(m.volume, 0)}</span>
            <span role="cell"><span className={"pill " + (m.resolved ? "up" : "amber")}>{m.resolved ? "Resolved" : "Open"}</span></span>
            <span role="cell" className="r"><a className="lnk mono" href={SOLSCAN_ACCOUNT(m.pda)} target="_blank" rel="noreferrer">{short(m.pda, 4, 4)}</a></span>
          </div>
        ))}
      </div>

      {s.wallets.length ? (
        <>
          <h2 className="h2">Top players</h2>
          <div className="mtable" role="table" aria-label="Players">
            <div className="mt-h two" role="row"><span role="columnheader">Wallet</span><span role="columnheader" className="r">Trades</span><span role="columnheader" className="r">Volume</span></div>
            {s.wallets.map((w) => (
              <div key={w.wallet} className="mt-r two" role="row">
                <span role="cell"><a className="lnk mono" href={SOLSCAN_ACCOUNT(w.wallet)} target="_blank" rel="noreferrer">{short(w.wallet, 6, 6)}</a></span>
                <span role="cell" className="r num">{w.trades}</span>
                <span role="cell" className="r num">{usd(w.volume, 0)}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <p className="fine">Read from Solana devnet{s.slot ? " at slot " + s.slot.toLocaleString("en-US") : ""}, refreshed every 30 seconds{s.lastGoodAt ? ", last good read " + hms(s.lastGoodAt) : ""}. Keeper reprice swaps ({T.keeperTrades}) are counted separately and never in the numbers above.</p>
    </div>
  );
}
