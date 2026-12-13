// Merges ESPN scoreboard (scores, clock) with markets read from chain (prices). Keyed by ESPN event id.
import { cached } from "./cache";
import { core } from "./core";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import { AUTHORITY } from "../env";
import { applyAccounts, applyList, type Row } from "./merge";
import type { Feed, GameView, League, MarketView } from "../types";

// Core libraries are shared CommonJS modules owned by the backend.
const chainLib = () => require("../../../core/chain.cjs");
const espnLib = () => require("../../../core/espn.cjs");
const cfgLib = () => core();

/** Read-only pm-AMM client whose every request goes through core.rpcPost (max 3 parallel upstream calls, 429 backoff). */
let client: any = (globalThis as any).__sweatReadClient;
export function fastClient() {
  if (client) return client;
  const { Connection } = require("@solana/web3.js");
  const { PmAmmClient } = require("@pm-amm/sdk");
  const cfg = cfgLib();
  // web3.js must not retry 429s itself on top of core's backoff: that multiplies the load on a throttled RPC
  const conn = new Connection(cfg.RPC, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: async (_url: any, init: any) => {
      const r = await cfg.rpcPost(String(init.body));
      return new Response(r.text, { status: r.status, headers: { "content-type": "application/json" } });
    },
  });
  client = (globalThis as any).__sweatReadClient = PmAmmClient.readOnly(conn, cfg.PROGRAM_ID, cfg.USDC_MINT);
  return client;
}

const LEAGUES: League[] = ["cfb", "nba", "nfl"];
const TZ = "America/New_York";

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

function etParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const p: any = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return { ymd: p.year + p.month + p.day, hour: Number(p.hour) };
}

export function feedDates(now = new Date()): string[] {
  const { ymd, hour } = etParts(now);
  const out = [ymd, ...[26, 50, 74].map((h) => etParts(new Date(now.getTime() + h * 3600e3)).ymd)]; // tonight plus the next nights' slates
  if (hour < 6) out.unshift(etParts(new Date(now.getTime() - 24 * 3600e3)).ymd);
  return Array.from(new Set(out));
}

async function espnGames(): Promise<GameView[]> {
  const espn = espnLib();
  const dates = feedDates();
  const jobs: Promise<any[]>[] = [];
  for (const lg of LEAGUES) for (const d of dates) jobs.push(cached<any[]>("sb:" + lg + d, 2000, () => withTimeout(espn.scoreboard(lg, d), 5000), true).catch(() => []));
  const rows = (await Promise.all(jobs)).flat();
  const seen = new Set<string>();
  const out: GameView[] = [];
  for (const g of rows) {
    if (seen.has(g.eventId)) continue;
    seen.add(g.eventId);
    out.push({ ...g, markets: {} });
  }
  return out;
}

const toView = (pda: string, marketId: number, meta: any, a: any): MarketView => ({
  pda,
  marketId,
  kind: meta.kind,
  eventId: meta.eventId,
  e2e: meta.e2e,
  question: meta.question,
  name: meta.raw,
  x: i80f48ToNumber(a.reserveYes),
  y: i80f48ToNumber(a.reserveNo),
  lZero: i80f48ToNumber(a.lZero),
  startTs: a.startTs.toNumber(),
  endTs: a.endTs.toNumber(),
  lastAccrualTs: a.lastAccrualTs.toNumber(),
  resolved: a.resolved,
  winningSide: a.winningSide,
  yesMint: a.yesMint.toBase58(),
  noMint: a.noMint.toBase58(),
});

const DISK = require("path").join(require("os").tmpdir(), "sweat-markets-v3.json");

/**
 * Markets of the authority, read from chain into ONE store keyed by market pubkey.
 * A single getProgramAccounts (authority memcmp) discovers the list every 30 s; a getMultipleAccounts of the known pubkeys refreshes
 * reserves every 3 s and is written back by pubkey, so a market created between refreshes can never shift another market's account onto it.
 * Failures keep the last good store and back the retry interval off (capped at 60 s); core's limiter bounds the parallel RPC calls.
 */
interface Store {
  rows: Map<string, Row<any>>;
  listAt: number; listNext: number; listFails: number; listP: Promise<void> | null;
  accNext: number; accFails: number; accP: Promise<void> | null; accOkAt: number;
  okAt: number; error: string | null;
}
const S: Store = ((globalThis as any).__sweatMarkets ||= {
  rows: new Map(), listAt: 0, listNext: 0, listFails: 0, listP: null, accNext: 0, accFails: 0, accP: null, accOkAt: 0, okAt: 0, error: null,
});
const backoff = (base: number, fails: number) => Math.min(60000, base * 2 ** Math.max(0, fails - 1));
const rpcMsg = (e: any) => String((e && e.message) || e).replace(/\s*:\s*\{.*$/s, "").slice(0, 100);

function refreshList(): Promise<void> {
  if (S.listP) return S.listP;
  const at = Date.now();
  S.listP = (async () => {
    try {
      const chain = chainLib();
      const client = fastClient();
      const rows = await withTimeout<any[]>(
        client.program.account.market.all([{ dataSize: 443 }, { memcmp: { offset: 8, bytes: AUTHORITY } }]),
        30000,
      );
      const list = rows
        .map((r: any) => ({ pda: r.publicKey.toBase58(), marketId: Number(r.account.marketId), account: r.account, meta: chain.parseName(r.account.name) }))
        .filter((r: any) => r.meta);
      S.rows = applyList(S.rows, list, at);
      S.listFails = 0;
      S.listAt = Date.now();
      S.listNext = Date.now() + 30000;
      S.accOkAt = Math.max(S.accOkAt, at);
      S.okAt = Date.now();
      S.error = null;
      try {
        require("fs").writeFileSync(DISK, JSON.stringify({ at: Date.now(), markets: viewsOf() }));
      } catch {}
    } catch (e) {
      S.listFails++;
      S.listNext = Date.now() + backoff(5000, S.listFails);
      S.error = rpcMsg(e);
      throw e;
    } finally {
      S.listP = null;
    }
  })();
  return S.listP;
}

function refreshAccounts(): Promise<void> {
  if (S.accP) return S.accP;
  const requested = Array.from(S.rows.keys());
  if (!requested.length) return Promise.resolve();
  const at = Date.now();
  S.accP = (async () => {
    try {
      const { PublicKey } = require("@solana/web3.js");
      const accounts = await withTimeout<any[]>(fastClient().program.account.market.fetchMultiple(requested.map((p) => new PublicKey(p))), 15000);
      applyAccounts(S.rows, requested, accounts, at);
      S.accFails = 0;
      S.accNext = Date.now() + 3000;
      S.accOkAt = at;
      S.okAt = Date.now();
      S.error = null;
    } catch (e) {
      S.accFails++;
      S.accNext = Date.now() + backoff(3000, S.accFails);
      S.error = rpcMsg(e);
      throw e;
    } finally {
      S.accP = null;
    }
  })();
  return S.accP;
}

function viewsOf(): MarketView[] {
  return Array.from(S.rows.values(), (r) => toView(r.pda, r.marketId, r.meta, r.account));
}

/** When the chain store last read successfully, and the last RPC error if the most recent refresh failed. */
export const chainInfo = () => ({ okAt: S.okAt, error: S.error });

export async function chainMarkets(): Promise<MarketView[]> {
  const now = Date.now();
  if (S.rows.size === 0) {
    if (S.listP || now >= S.listNext) await refreshList().catch(() => {});
    if (S.rows.size === 0) {
      try {
        const d = JSON.parse(require("fs").readFileSync(DISK, "utf8"));
        if (Date.now() - d.at < 15 * 60e3) return d.markets as MarketView[];
      } catch {}
      throw new Error("chain unreachable: " + (S.error || "no data yet"));
    }
  } else if (now >= S.listNext) {
    refreshList().catch(() => {});
  }
  if (now >= S.accNext) {
    const p = refreshAccounts().catch(() => {});
    // a store older than 8 s is worth a short wait; a fresher one is served as is while the refresh runs
    if (now - S.accOkAt > 8000) await Promise.race([p, new Promise((r) => setTimeout(r, 4000))]);
  }
  return viewsOf();
}

function attach(games: GameView[], markets: MarketView[]) {
  const byEvent = new Map<string, MarketView[]>();
  for (const m of markets) {
    if (!byEvent.has(m.eventId)) byEvent.set(m.eventId, []);
    byEvent.get(m.eventId)!.push(m);
  }
  for (const g of games) {
    for (const m of byEvent.get(g.eventId) || []) {
      // a real market wins over an E2E proof market for the same event
      const cur = g.markets[m.kind];
      if (!cur || (cur.e2e && !m.e2e)) g.markets[m.kind] = m;
    }
  }
}

export async function getFeed(): Promise<Feed> {
  let espnOk = true;
  let chainOk = true;
  const [games, markets] = await Promise.all([
    espnGames().catch(() => {
      espnOk = false;
      return [] as GameView[];
    }),
    chainMarkets().catch(() => {
      chainOk = false;
      return [] as MarketView[];
    }),
  ]);
  attach(games, markets);
  games.sort((a, b) => a.startTs - b.startTs);
  return { ts: Date.now(), games, markets, chainOk, espnOk, chainAt: chainInfo().okAt };
}

/** One game by ESPN id: the feed first, then ESPN summary for games outside the scoreboard window. */
export async function getGame(eventId: string): Promise<GameView | null> {
  const feed = await getFeed();
  const hit = feed.games.find((g) => g.eventId === eventId);
  if (hit) return hit;
  const markets = (await chainMarkets().catch(() => [])).filter((m) => m.eventId === eventId);
  const espn = espnLib();
  for (const lg of LEAGUES) {
    try {
      const s = await cached<any>("sum:" + lg + eventId, 10000, () => withTimeout(espn.summary(lg, eventId), 6000));
      const h = s.json.header;
      if (!h || !h.competitions || !h.competitions[0]) continue;
      const comp = h.competitions[0];
      const g = espn.normalizeEvent(lg, { id: String(h.id || eventId), date: comp.date, status: comp.status, competitions: [comp] });
      const view: GameView = { ...g, markets: {} };
      attach([view], markets);
      return view;
    } catch {
      /* try next league */
    }
  }
  return null;
}
