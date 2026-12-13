import Link from "next/link";
import { Suspense } from "react";
import { Landing } from "../components/Landing";
import { getStats } from "./_lib/server/stats";
import { usd } from "./_lib/format";

async function Numbers() {
  const s = await getStats();
  const T = s.totals;
  if (!T) return <p className="ld-p"><Link className="lnk" href="/stats">Read the live numbers on Stats</Link></p>;
  const rows: [string, string][] = [
    [T.markets.toLocaleString("en-US"), "markets on chain"],
    [T.resolved.toLocaleString("en-US"), "settled from the final score"],
    [T.wallets.toLocaleString("en-US"), "outside wallets trading"],
    [usd(T.volume, 0), "mUSDC volume from those wallets"],
  ];
  const at = s.lastGoodAt ? new Date(s.lastGoodAt).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) + " UTC" : null;
  return (
    <>
      <dl className="ld-nums">
        {rows.map(([v, l]) => (
          <div key={l}><dd className="num">{v}</dd><dt>{l}</dt></div>
        ))}
      </dl>
      <p className="ld-p">
        Snapshot of Solana devnet{at ? " taken " + at : ""}{s.slot ? ", slot " + s.slot.toLocaleString("en-US") : ""}. The keeper has moved these lines with {T.keeperTrades.toLocaleString("en-US")} swaps of its own, counted apart. <Link className="lnk" href="/stats">Every market and wallet</Link>
      </p>
    </>
  );
}

export default function Page() {
  return (
    <Landing
      numbers={
        <Suspense fallback={<p className="ld-p">Reading the chain snapshot</p>}>
          <Numbers />
        </Suspense>
      }
    />
  );
}
