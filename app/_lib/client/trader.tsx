"use client";
import "./polyfill";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import type { PmAmmClient } from "@pm-amm/sdk";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { browserRpc, USDC_MINT } from "../env";
import { clientFor, exportBurner, fundWallet, getBalances, importBurner, keypairWallet, loadOrCreateBurner, type Balances, type FundResult } from "./burner";
import { addTrade } from "./positions";
import { PollConnection } from "./pollconn";
import { quoteBuy, quoteSell, marketPrice, nowSecs } from "../pm";
import { guardedSwap } from "./simulate";
import type { GameView, MarketView } from "../types";

export type Mode = "burner" | "wallet";

interface Trader {
  ready: boolean;
  mode: Mode;
  address: string | null;
  walletName: string | null;
  client: PmAmmClient | null;
  connection: Connection;
  usdc: number | null;
  sol: number | null;
  holdings: Map<string, number>; // mint -> raw micro units
  funding: boolean;
  fundNote: string | null;
  refresh: () => Promise<void>;
  faucet: () => Promise<FundResult | null>;
  buy: (g: GameView, m: MarketView, side: "yes" | "no", usdc: number) => Promise<{ sig: string; tokens: number }>;
  sell: (g: GameView, m: MarketView, side: "yes" | "no", tokensRaw: number) => Promise<{ sig: string; usdc: number }>;
  claim: (g: GameView | null, m: MarketView, side: "yes" | "no", tokensRaw: number) => Promise<{ sig: string }>;
  availableWallets: { name: string; icon: string; installed: boolean }[];
  connectWallet: (name: string) => void;
  disconnectWallet: () => void;
  exportKey: () => string | null;
  importKey: (s: string) => void;
}

const Ctx = createContext<Trader | null>(null);
export const useTrader = () => useContext(Ctx)!;

const LOW_USDC = 10;
const LOW_SOL = 0.003;

async function freshMarket(client: PmAmmClient, m: MarketView): Promise<MarketView> {
  const a: any = await client.fetchMarket(new PublicKey(m.pda));
  if (!a) throw new Error("market not found on chain");
  return {
    ...m,
    x: i80f48ToNumber(a.reserveYes),
    y: i80f48ToNumber(a.reserveNo),
    lZero: i80f48ToNumber(a.lZero),
    endTs: a.endTs.toNumber(),
    lastAccrualTs: a.lastAccrualTs.toNumber(),
    resolved: a.resolved,
    winningSide: a.winningSide,
  };
}

function niceError(e: any): string {
  const msg = String((e && (e.message || e.error?.errorMessage)) || e);
  if (/User rejected|rejected the request|declined/i.test(msg)) return "Signature declined";
  if (/below minimum|SlippageExceeded|0x1771/i.test(msg)) return "Price moved past your limit, try again";
  if (/MarketExpired|expired/i.test(msg)) return "Market closed";
  if (/may not be used to pay transaction fees|no record of a prior credit|insufficient lamports/i.test(msg)) return "No devnet SOL for fees yet. Tap Faucet, wait a few seconds, then try again";
  if (/insufficient funds|0x1\b/i.test(msg)) return "Not enough mUSDC or SOL, tap Faucet";
  return msg.length > 140 ? msg.slice(0, 140) + "\u2026" : msg;
}
export { niceError };

function Inner({ children }: { children: React.ReactNode }) {
  const connection = useMemo(() => new PollConnection(browserRpc(), "confirmed"), []);
  const w = useWallet();
  const [burner, setBurner] = useState<Keypair | null>(null);
  const [usdc, setUsdc] = useState<number | null>(null);
  const [sol, setSol] = useState<number | null>(null);
  const [holdings, setHoldings] = useState<Map<string, number>>(new Map());
  const [funding, setFunding] = useState(false);
  const [fundNote, setFundNote] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const autoFunded = useRef<string | null>(null);
  const onLanding = usePathname() === "/"; // the landing never reads or funds a wallet

  useEffect(() => setBurner(loadOrCreateBurner()), []);

  const mode: Mode = w.connected && w.publicKey ? "wallet" : "burner";
  const pubkey: PublicKey | null = mode === "wallet" ? w.publicKey : burner ? burner.publicKey : null;
  const address = pubkey ? pubkey.toBase58() : null;

  const client = useMemo(() => {
    if (mode === "wallet" && w.publicKey && w.signTransaction) {
      return clientFor(connection, { publicKey: w.publicKey, signTransaction: w.signTransaction, signAllTransactions: w.signAllTransactions });
    }
    if (mode === "burner" && burner) return clientFor(connection, keypairWallet(burner));
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, mode, burner, w.publicKey, w.signTransaction, w.signAllTransactions]);

  const refresh = useCallback(async () => {
    if (!pubkey) return;
    try {
      const [b, accs] = await Promise.all([
        getBalances(connection, pubkey),
        connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_PROGRAM_ID }),
      ]);
      setUsdc(b.usdc);
      setSol(b.sol);
      const map = new Map<string, number>();
      for (const a of accs.value) {
        const info = a.account.data.parsed.info;
        const amt = Number(info.tokenAmount.amount);
        if (amt > 0) map.set(info.mint, (map.get(info.mint) || 0) + amt);
      }
      setHoldings(map);
    } catch {
      /* rate limit: keep the last balances */
    }
  }, [connection, pubkey]);

  const faucet = useCallback(async () => {
    if (!pubkey) return null;
    setFunding(true);
    // the app's own sponsor wallet funds mUSDC and fees in one transaction; the shared pm-AMM faucet is the fallback
    let r: FundResult = { funded: false, reason: "drip unavailable" };
    let note = "";
    try {
      const d = await fetch("/api/drip", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: pubkey.toBase58() }) });
      const body = await d.json().catch(() => ({}));
      if (d.ok && body.signature) { r = { funded: true, signature: body.signature, usdc: body.usdc }; note = "+" + body.usdc + " mUSDC and 0.01 SOL for fees"; }
      else if (d.ok) { r = { funded: true, signature: "", usdc: body.usdc || 0 }; note = "wallet already funded"; }
      else if (d.status === 202) note = body.error;
      else note = body.error || "top-up " + d.status;
    } catch {
      note = "top-up unreachable";
    }
    if (!r.funded && !note.startsWith("top-up still")) {
      r = await fundWallet(connection, pubkey);
      note = r.funded ? "+" + (r as any).usdc + " mUSDC" : (r as any).reason;
      const b = await getBalances(connection, pubkey).catch(() => null);
      if (b && b.sol < LOW_SOL) note += ", no devnet SOL for fees yet";
    }
    setFundNote(note);
    setFunding(false);
    await refresh();
    setTimeout(refresh, 4000);
    setTimeout(refresh, 9000);
    setTimeout(() => setFundNote(null), 6000);
    return r;
  }, [connection, pubkey, refresh]);

  // first load: read balances, auto-fund a low burner once
  useEffect(() => {
    if (!pubkey || !address || onLanding) return;
    let dead = false;
    (async () => {
      await refresh();
      if (dead) return;
      if (mode === "burner" && autoFunded.current !== address) {
        autoFunded.current = address;
        const b: Balances | null = await getBalances(connection, pubkey).catch(() => null);
        if (b && (b.usdc < LOW_USDC || b.sol < LOW_SOL)) await faucet();
      }
      if (!dead) setReady(true);
    })();
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, mode, onLanding]);

  useEffect(() => {
    if (!pubkey || onLanding) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 12000);
    return () => clearInterval(id);
  }, [pubkey, refresh, onLanding]);

  const buy: Trader["buy"] = useCallback(
    async (g, m, side, usd) => {
      if (!client || !address) throw new Error("wallet not ready");
      try {
        const fm = await freshMarket(client, m);
        const micro = Math.round(usd * 1e6);
        const q = quoteBuy(fm, side, micro, nowSecs());
        const sig = await guardedSwap(client, new PublicKey(m.pda), side === "yes" ? "usdcToYes" : "usdcToNo", micro, q.minOut, new PublicKey(address));
        const tokens = q.tokens / 1e6;
        addTrade({
          id: sig, ts: Date.now(), wallet: address, type: "buy", market: m.pda, eventId: m.eventId, kind: m.kind, side,
          usdc: usd, tokens, priceYesBefore: q.priceBefore, sig,
          team: side === "yes" ? g.home.abbr : g.away.abbr, home: g.home.abbr, away: g.away.abbr,
          homeScore: g.home.score, awayScore: g.away.score, clock: g.state === "in" ? "Q" + g.period + " " + g.displayClock : g.detail,
        });
        setTimeout(refresh, 1500);
        return { sig, tokens };
      } catch (e) {
        throw new Error(niceError(e));
      }
    },
    [client, address, refresh],
  );

  const sell: Trader["sell"] = useCallback(
    async (g, m, side, tokensRaw) => {
      if (!client || !address) throw new Error("wallet not ready");
      try {
        const fm = await freshMarket(client, m);
        const q = quoteSell(fm, side, tokensRaw, nowSecs());
        const sig = await guardedSwap(client, new PublicKey(m.pda), side === "yes" ? "yesToUsdc" : "noToUsdc", Math.floor(tokensRaw), q.minOut, new PublicKey(address));
        addTrade({
          id: sig, ts: Date.now(), wallet: address, type: "sell", market: m.pda, eventId: m.eventId, kind: m.kind, side,
          usdc: q.net / 1e6, tokens: tokensRaw / 1e6, priceYesBefore: marketPrice(fm, nowSecs()), sig,
          team: side === "yes" ? g.home.abbr : g.away.abbr, home: g.home.abbr, away: g.away.abbr,
          homeScore: g.home.score, awayScore: g.away.score, clock: g.state === "in" ? "Q" + g.period + " " + g.displayClock : g.detail,
        });
        setTimeout(refresh, 1500);
        return { sig, usdc: q.net / 1e6 };
      } catch (e) {
        throw new Error(niceError(e));
      }
    },
    [client, address, refresh],
  );

  const claim: Trader["claim"] = useCallback(
    async (g, m, side, tokensRaw) => {
      if (!client || !address) throw new Error("wallet not ready");
      try {
        const sig = await client.send.claimWinnings(new PublicKey(m.pda));
        addTrade({
          id: sig, ts: Date.now(), wallet: address, type: "claim", market: m.pda, eventId: m.eventId, kind: m.kind, side,
          usdc: tokensRaw / 1e6, tokens: tokensRaw / 1e6, priceYesBefore: m.winningSide === 1 ? 1 : 0, sig,
          team: g ? (side === "yes" ? g.home.abbr : g.away.abbr) : "", home: g ? g.home.abbr : "", away: g ? g.away.abbr : "",
          homeScore: g ? g.home.score : 0, awayScore: g ? g.away.score : 0, clock: "Final",
        });
        setTimeout(refresh, 1500);
        return { sig };
      } catch (e) {
        throw new Error(niceError(e));
      }
    },
    [client, address, refresh],
  );

  const availableWallets = w.wallets.map((x) => ({
    name: x.adapter.name,
    icon: x.adapter.icon,
    installed: x.readyState === "Installed" || x.readyState === "Loadable",
  }));

  const value: Trader = {
    ready, mode, address, walletName: mode === "wallet" && w.wallet ? w.wallet.adapter.name : null,
    client, connection, usdc, sol, holdings, funding, fundNote, refresh, faucet, buy, sell, claim, availableWallets,
    connectWallet: (name: string) => {
      const found = w.wallets.find((x) => x.adapter.name === name);
      if (!found) return;
      if (found.readyState === "NotDetected") {
        window.open(found.adapter.url, "_blank", "noreferrer");
        return;
      }
      w.select(found.adapter.name as any);
      // autoConnect picks the selected adapter up; call connect for the already-selected case
      setTimeout(() => w.connect().catch(() => {}), 50);
    },
    disconnectWallet: () => {
      w.disconnect().catch(() => {});
    },
    exportKey: () => exportBurner(),
    importKey: (s: string) => setBurner(importBurner(s)),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function TraderProvider({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);
  const endpoint = useMemo(() => browserRpc(), []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <Inner>{children}</Inner>
      </WalletProvider>
    </ConnectionProvider>
  );
}
