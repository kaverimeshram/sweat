// Chain-only traction numbers: every swap and resolve is read from the market PDAs' signatures.
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { chainMarkets, fastClient } from "./feed";
import { blobGetJson, keeperBase, sign } from "./pointer";
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { TEAM_WALLETS, PROGRAM_ID, USDC_MINT } from "../env";
import type { MarketView } from "../types";


interface SwapRow {
  sig: string;
  signer: string;
  dir: string;
  usdc: number; // raw micro, the USDC leg
  ts: number | null;
}
interface MarketIndex {
  lastSig: string | null;
  swaps: SwapRow[];
  resolveSig: string | null;
  sigCount: number;
}
const G: any = globalThis as any;
const index: Map<string, MarketIndex> = (G.__sweatIdx ||= new Map());
let refreshing: Promise<void> | null = (G.__sweatRefreshing ||= null);
let lastSlot = 0;

const BUY = new Set(["usdcToYes", "usdcToNo"]);
const SELL = new Set(["yesToUsdc", "noToUsdc"]);

function keyList(msg: any, meta: any): PublicKey[] {
  const base: PublicKey[] = msg.staticAccountKeys || msg.accountKeys;
  const la = meta && meta.loadedAddresses;
  const extra = la ? [...(la.writable || []), ...(la.readonly || [])].map((k: any) => (typeof k === "string" ? new PublicKey(k) : k)) : [];
  return [...base, ...extra];
}

function parseTx(tx: any, coder: any, market: string, sig: string): { swap?: SwapRow; resolve?: boolean } | null {
  if (!tx || !tx.meta || tx.meta.err) return null;
  const msg = tx.transaction.message;
  const keys = keyList(msg, tx.meta);
  const ixs = msg.compiledInstructions || msg.instructions;
  let out: { swap?: SwapRow; resolve?: boolean } = {};
  for (const ix of ixs) {
    const pid = keys[ix.programIdIndex].toBase58();
    if (pid !== PROGRAM_ID) continue;
    const raw = ix.data instanceof Uint8Array ? Buffer.from(ix.data) : Buffer.from(bs58.decode(ix.data));
    let d: any;
    try {
      d = coder.instruction.decode(raw);
    } catch {
      continue;
    }
    if (!d) continue;
    if (d.name === "resolveMarket") out.resolve = true;
    if (d.name === "swap") {
      const dirKey = Object.keys(d.data.direction || {})[0];
      const signer = keys[0].toBase58();
      const amountIn = Number(d.data.amountIn.toString());
      let usdc = 0;
      if (BUY.has(dirKey)) usdc = amountIn;
      else if (SELL.has(dirKey)) {
        const pre = tx.meta.preTokenBalances || [];
        const post = tx.meta.postTokenBalances || [];
        const sum = (arr: any[]) => arr.filter((b) => b.owner === signer && b.mint === USDC_MINT).reduce((s, b) => s + Number(b.uiTokenAmount.amount), 0);
        usdc = Math.max(0, Math.round((sum(post) - sum(pre)) / 0.98));
      }
      out.swap = { sig, signer, dir: dirKey, usdc, ts: tx.blockTime || null };
    }
  }
  return out.swap || out.resolve ? out : null;
}

async function indexMarket(m: MarketView, budget: { left: number }) {
  const client = fastClient();
  const conn = client.connection;
  let st = index.get(m.pda);
  if (!st) {
    st = { lastSig: null, swaps: [], resolveSig: null, sigCount: 0 };
    index.set(m.pda, st);
  }
  const pda = new PublicKey(m.pda);
  const fresh: string[] = [];
  let before: string | undefined;
  for (let page = 0; page < 5; page++) {
    const rows = await conn.getSignaturesForAddress(pda, { limit: 1000, before, until: st.lastSig || undefined }, "confirmed");
    for (const r of rows) if (!r.err) fresh.push(r.signature);
    if (rows.length < 1000) break;
    before = rows[rows.length - 1].signature;
  }
  fresh.reverse(); // oldest first
  const take = fresh.slice(0, Math.max(0, budget.left));
  budget.left -= take.length;
  for (let i = 0; i < take.length; i += 20) {
    const batch = take.slice(i, i + 20);
    let txs: any[];
    try {
      txs = await conn.getTransactions(batch, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    } catch {
      txs = [];
      for (const s of batch) txs.push(await conn.getTransaction(s, { maxSupportedTransactionVersion: 0, commitment: "confirmed" })); // a rate limit throws: nothing is skipped
    }
    for (let j = 0; j < batch.length; j++) {
      // a transaction the RPC cannot return is a failed read, never a skipped one: stop here and retry from lastSig
      if (!txs[j]) throw new Error("transaction " + batch[j].slice(0, 8) + " not returned by RPC");
      const p = parseTx(txs[j], client.program.coder, m.pda, batch[j]);
      if (p && p.swap) st.swaps.push(p.swap);
      if (p && p.resolve) st.resolveSig = batch[j];
      st.lastSig = batch[j];
      st.sigCount++;
    }
  }
}

// The indexer persists its index and last good snapshot to disk, so a restart serves figures at once and resumes each market from its lastSig.
const PERSIST = path.join(process.cwd(), "state", "stats-good.json");
function persist() {
  try {
    fs.mkdirSync(path.dirname(PERSIST), { recursive: true });
    fs.writeFileSync(PERSIST + ".tmp", JSON.stringify({ goodAt: F.goodAt, good: F.good, index: Array.from(index) }));
    fs.renameSync(PERSIST + ".tmp", PERSIST);
  } catch { /* read-only host (serverless): nothing to persist */ }
}
function restore() {
  try {
    const j = JSON.parse(fs.readFileSync(PERSIST, "utf8"));
    if (j) {
      if (j.good) { F.good = j.good; F.goodAt = j.goodAt || 0; F.progressAt = Date.now(); }
      for (const [k, v] of j.index || []) index.set(k, v); // a half-finished backfill resumes where it stopped
    }
  } catch { /* first run */ }
}

// One refresh at a time, retried on a growing interval after failures. A failed refresh never replaces the last good snapshot.
const F: { fails: number; next: number; error: string | null; good: Snapshot | null; goodAt: number; backfilling: boolean; progressAt: number } = (G.__sweatStatsState ||= {
  fails: 0, next: 0, error: null, good: null, goodAt: 0, backfilling: false, progressAt: 0,
});

if (!G.__sweatStatsRestored) { G.__sweatStatsRestored = true; restore(); }

async function refresh() {
  const markets = (await chainMarkets()).filter((m) => !m.e2e);
  const budget = { left: 400 };
  let firstErr: any = null;
  for (const m of markets) {
    if (budget.left <= 0) break;
    try {
      await indexMarket(m, budget);
      F.progressAt = Date.now(); // a long backfill is progress, not a failure
      persist();
    } catch (e) {
      firstErr = e; // the RPC is failing: stop at once, the next refresh resumes from each market's lastSig
      break;
    }
  }
  const slot = await fastClient().connection.getSlot("confirmed").catch((e: any) => {
    firstErr ||= e;
    return 0;
  });
  if (firstErr) throw firstErr;
  lastSlot = slot;
  F.backfilling = budget.left <= 0;
  F.good = snapshot(markets);
  F.goodAt = Date.now();
  persist();
}

function kick() {
  if (refreshing) return refreshing;
  refreshing = G.__sweatRefreshing = refresh()
    .then(() => {
      F.fails = 0;
      F.error = null;
      F.next = Date.now() + 30000;
    })
    .catch((e) => {
      F.fails++;
      F.error = String((e && e.message) || e).replace(/\s*:\s*\{.*$/s, "").slice(0, 100);
      F.next = Date.now() + Math.min(60000, 5000 * 2 ** (F.fails - 1));
    })
    .finally(() => {
      refreshing = G.__sweatRefreshing = null;
    });
  return refreshing;
}

interface Snapshot {
  slot: number;
  totals: { wallets: number; trades: number; volume: number; creatorFees: number; resolved: number; markets: number; keeperTrades: number };
  markets: { pda: string; eventId: string; kind: string; question: string; trades: number; wallets: number; volume: number; resolved: boolean; resolveSig: string | null; signatures: number }[];
  wallets: { wallet: string; trades: number; volume: number }[];
}
export type StatsView = {
  ts: number;
  ok: boolean; // false: the last refresh failed. The figures below, when present, are the last good ones from lastGoodAt
  error: string | null;
  lastGoodAt: number | null;
  backfilling: boolean;
  loading: boolean; // first read still running, nothing has failed
  teamWallets: string[];
} & Partial<Snapshot>;

/**
 * Every wallet the team controls, read at each refresh so a new test wallet never counts as a player:
 * the authority and env list, every keypair under .keys/ (the e2e trader lives there), and config/team-wallets.json
 * (burners used while building and verifying, with a note on why each is listed).
 */
function teamList(): string[] {
  const G2: any = globalThis as any;
  const c = G2.__sweatTeam;
  if (c && Date.now() - c.at < 30000) return c.list;
  const set = new Set<string>(TEAM_WALLETS);
  try {
    const dir = path.join(process.cwd(), ".keys");
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        if (Array.isArray(j) && j.length === 64) set.add(Keypair.fromSecretKey(Uint8Array.from(j)).publicKey.toBase58());
      } catch { /* not a keypair file */ }
    }
  } catch { /* no .keys directory on this host */ }
  try {
    const j = JSON.parse(fs.readFileSync(path.join(process.cwd(), "config", "team-wallets.json"), "utf8"));
    for (const w of j.wallets || []) if (w && w.wallet) set.add(String(w.wallet));
  } catch { /* no config file */ }
  const list = Array.from(set);
  G2.__sweatTeam = { at: Date.now(), list };
  return list;
}

function snapshot(markets: MarketView[]): Snapshot {
  const team = new Set(teamList());
  const wallets = new Map<string, { trades: number; volume: number }>();
  let trades = 0, volume = 0, keeperTrades = 0, resolved = 0;
  const rows = markets.map((m) => {
    const st = index.get(m.pda);
    const mw = new Set<string>();
    let t = 0, v = 0;
    for (const s of st ? st.swaps : []) {
      if (team.has(s.signer)) {
        keeperTrades++;
        continue;
      }
      t++;
      v += s.usdc;
      mw.add(s.signer);
      const w = wallets.get(s.signer) || { trades: 0, volume: 0 };
      w.trades++;
      w.volume += s.usdc;
      wallets.set(s.signer, w);
    }
    trades += t;
    volume += v;
    if (m.resolved) resolved++;
    return { pda: m.pda, eventId: m.eventId, kind: m.kind, question: m.question, trades: t, wallets: mw.size, volume: v / 1e6, resolved: m.resolved, resolveSig: st ? st.resolveSig : null, signatures: st ? st.sigCount : 0 };
  });
  return {
    slot: lastSlot,
    totals: { wallets: wallets.size, trades, volume: volume / 1e6, creatorFees: (volume / 1e6) * 0.01, resolved, markets: markets.length, keeperTrades },
    markets: rows,
    wallets: Array.from(wallets, ([wallet, w]) => ({ wallet, trades: w.trades, volume: w.volume / 1e6 })).sort((a, b) => b.volume - a.volume).slice(0, 20),
  };
}

// The deployed app does not index the chain itself (serverless freezes background work). It reads the always-on indexer
// (the same module running under launchd next to the keeper) through STATS_URL and keeps the last good answer.
const R: { good: StatsView | null; goodAt: number } = (G.__sweatRemoteStats ||= { good: null, goodAt: 0 });
const SNAP_FRESH_MS = 15 * 60e3;
async function remoteStats(): Promise<StatsView> {
  // the keeper publishes its chain-derived snapshot to Blob every few minutes: serve it while it is under 15 minutes old
  const snap = await blobGetJson<{ publishedAt: number; view: StatsView }>("sweat/stats.json");
  if (snap && snap.view && snap.view.totals && Date.now() - snap.publishedAt < SNAP_FRESH_MS) {
    const v = snap.view;
    R.good = v; R.goodAt = snap.publishedAt;
    return { ...v, ts: Date.now(), ok: true, error: null, lastGoodAt: snap.publishedAt, loading: false };
  }
  try {
    const secret = process.env.INGEST_SECRET || "";
    let r: Response | null = null;
    for (const fresh of [false, true]) {
      try {
        const ts = String(Date.now());
        r = await fetch((await keeperBase(fresh)) + "/app-stats", { cache: "no-store", headers: { "x-sweat-ts": ts, "x-sweat-sig": sign(secret, ts, "GET", "/app-stats", "") }, signal: AbortSignal.timeout(20000) });
        if (r.status < 500 || r.status === 503) break; // 5xx from the tunnel edge means the hostname is dead: re-read the pointer
        r = null;
      } catch { /* retry against a freshly read keeper URL */ }
    }
    if (!r) throw new Error("keeper unreachable");
    const v = (await r.json()) as StatsView;
    if (v && v.totals) { R.good = v; R.goodAt = v.lastGoodAt || Date.now(); }
    if (v && (v.totals || v.loading || v.error)) return { ...v, ts: Date.now() };
    throw new Error("stats source answered " + r.status);
  } catch (e: any) {
    const msg = String((e && e.message) || e).slice(0, 100);
    if (snap && snap.view && snap.view.totals && snap.publishedAt > R.goodAt) { R.good = snap.view; R.goodAt = snap.publishedAt; }
    return { ts: Date.now(), ok: false, error: "stats source unreachable: " + msg, lastGoodAt: R.good ? R.goodAt : null, backfilling: false, loading: false, teamWallets: TEAM_WALLETS, ...(R.good ? { totals: R.good.totals, markets: R.good.markets, wallets: R.good.wallets, slot: R.good.slot } : {}) };
  }
}

export async function getStats(): Promise<StatsView> {
  if (process.env.STATS_REMOTE === "1") return remoteStats();
  if (!refreshing && Date.now() >= F.next) {
    const p = kick();
    if (!F.good) await Promise.race([p, new Promise((r) => setTimeout(r, 12000))]);
  } else if (!F.good && refreshing) {
    await Promise.race([refreshing, new Promise((r) => setTimeout(r, 12000))]);
  }
  const failing = F.fails > 0 || (!F.good && !refreshing) || (!!F.good && Date.now() - Math.max(F.goodAt, F.progressAt) > 600000);
  return {
    ts: Date.now(),
    ok: !!F.good && !failing,
    error: F.good && !failing ? null : F.error || (F.good ? "no successful refresh for over 10 minutes" : "first chain read still running"),
    lastGoodAt: F.good ? F.goodAt : null,
    backfilling: F.backfilling,
    loading: !F.good && F.fails === 0,
    teamWallets: teamList(),
    ...(F.good || {}),
  };
}
