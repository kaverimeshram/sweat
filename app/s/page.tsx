import Link from "next/link";
import type { Metadata } from "next";

type SP = Promise<Record<string, string | undefined>>;

function qs(sp: Record<string, string | undefined>) {
  const u = new URLSearchParams();
  for (const k of ["team", "entry", "now", "home", "away", "hs", "as", "clock", "kind", "tx", "ev"]) if (sp[k]) u.set(k, String(sp[k]).slice(0, 120));
  return u.toString();
}

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const q = qs(sp);
  const text = "Bought " + sp.team + " at " + sp.entry + "c. Now " + sp.now + "c.";
  return { title: text, openGraph: { title: text, description: sp.away + " " + sp.as + ", " + sp.home + " " + sp.hs + ". Trade the game you are sweating.", images: [{ url: "/api/card?" + q, width: 1200, height: 630 }] }, twitter: { card: "summary_large_image", images: ["/api/card?" + q] } };
}

export default async function Page({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = qs(sp);
  return (
    <div className="page">
      <div className="masthead"><div><h1 className="h1">Sweat card</h1><p className="lede">Bought {sp.team} at {sp.entry}c. Now {sp.now}c.</p></div></div>
      <img className="cardimg" src={"/api/card?" + q} alt={"Bought " + sp.team + " at " + sp.entry + " cents. Now " + sp.now + " cents."} width={1200} height={630} />
      <div className="row-actions">
        {sp.ev ? <Link className="btn amber" href={"/g/" + sp.ev}>Trade this game</Link> : null}
        {sp.tx ? <a className="btn ghost" href={"https://solscan.io/tx/" + sp.tx + "?cluster=devnet"} target="_blank" rel="noreferrer">View the trade on Solscan</a> : null}
      </div>
    </div>
  );
}
