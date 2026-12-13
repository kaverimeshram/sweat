import { getReceipts } from "../_lib/server/keeper";
import { chainMarkets } from "../_lib/server/feed";
import { SOLSCAN_ACCOUNT, SOLSCAN_TX } from "../_lib/env";
import { LEAGUE_NAME, isE2eReceipt, receiptHref, short } from "../_lib/format";
import type { Receipt } from "../_lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipts" };

export default async function Page() {
  const [rows, markets] = await Promise.all([getReceipts() as Promise<Receipt[] | null>, chainMarkets().catch(() => [])]);
  const receipts = (rows || []).slice().sort((a, b) => (a.resolvedAt < b.resolvedAt ? 1 : -1));
  const have = new Set(receipts.map((r) => r.marketPda));
  const chainOnly = markets.filter((m) => m.resolved && !have.has(m.pda));
  const claimers = receipts.reduce((s, r) => s + (r.claimers || 0), 0);
  return (
    <div className="page">
      <div className="masthead">
        <div>
          <h1 className="h1">Receipts</h1>
          <p className="lede">Every settled line carries the ESPN file it was read from, its sha256, and the resolve transaction with the same hash in an SPL Memo.</p>
        </div>
      </div>
      <section className="summary" aria-label="Settlement totals">
        <div className="sum"><small>Markets settled</small><b className="num">{receipts.length + chainOnly.length}</b></div>
        <div className="sum"><small>With receipt</small><b className="num">{receipts.length}</b></div>
        <div className="sum"><small>Winners claimed</small><b className="num">{claimers}</b></div>
      </section>

      {receipts.length === 0 && chainOnly.length === 0 ? (
        <div className="empty">
          <h2 className="h2">No settled lines yet</h2>
          <p>A receipt appears here the moment the first game is final and its market resolves.</p>
        </div>
      ) : null}

      <div className="rlist">
        {receipts.map((r) => {
          const e2e = isE2eReceipt(r);
          return (
            <article key={r.marketPda} className="rcard">
              <header className="rcard-h">
                <span className={"pill " + (r.side === "yes" ? "up" : "down")}>{r.side.toUpperCase()} paid</span>
                <h2 className="rcard-q">{r.question}</h2>
                <span className="rcard-lg">{LEAGUE_NAME[r.league] || r.league}{e2e ? ", proof market" : ""}</span>
                <b className="rcard-score num">{r.kind === "half" ? "Half " : "Final "}{r.score}</b>
              </header>
              <dl className="kv">
                <div><dt>ESPN event</dt><dd className="mono">{r.eventId}</dd></div>
                <div><dt>Source</dt><dd><a className="lnk" href={r.source} target="_blank" rel="noreferrer">ESPN summary</a></dd></div>
                <div><dt>sha256</dt><dd className="mono wrap">{r.sha256}</dd></div>
                <div><dt>Raw JSON</dt><dd><a className="btn ghost sm" href={receiptHref(r)} download>Download file</a></dd></div>
                <div><dt>Resolve tx</dt><dd><a className="lnk mono" href={SOLSCAN_TX(r.resolveSig)} target="_blank" rel="noreferrer">{short(r.resolveSig, 8, 8)}</a></dd></div>
                <div><dt>Memo</dt><dd className="mono wrap">{r.memo}</dd></div>
                <div><dt>Winners claimed</dt><dd className="num">{r.claimers}</dd></div>
                <div><dt>Resolved</dt><dd className="num">{new Date(r.resolvedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET</dd></div>
              </dl>
            </article>
          );
        })}
        {chainOnly.map((m) => (
          <article key={m.pda} className="rcard">
            <header className="rcard-h">
              <span className={"pill " + (m.winningSide === 1 ? "up" : "down")}>{m.winningSide === 1 ? "YES" : "NO"} paid</span>
              <h2 className="rcard-q">{m.question}</h2>
              <span className="rcard-lg">Resolved on chain</span>
            </header>
            <dl className="kv">
              <div><dt>ESPN event</dt><dd className="mono">{m.eventId}</dd></div>
              <div><dt>Market</dt><dd><a className="lnk mono" href={SOLSCAN_ACCOUNT(m.pda)} target="_blank" rel="noreferrer">{short(m.pda, 8, 8)}</a></dd></div>
            </dl>
          </article>
        ))}
      </div>
    </div>
  );
}
