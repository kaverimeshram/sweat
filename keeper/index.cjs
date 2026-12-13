// Keeper + resolver: creates markets from the schedule, reprices to ESPN fair value, resolves from the final score, serves state over HTTP.
const fs = require("fs");
const path = require("path");
const http = require("http");
const { PublicKey } = require("@solana/web3.js");
const C = require("../core/config.cjs");
const H = require("../core/chain.cjs");
const E = require("../core/espn.cjs");
const M = require("../core/model.cjs");
const O = require("../core/ops.cjs");
const S = require("./schedule.cjs");
const { pickFeatured } = require("../core/featured.cjs");

const STATE_DIR = path.join(C.ROOT, "state");
const HIST_DIR = path.join(STATE_DIR, "history");
const RECEIPTS = path.join(C.ROOT, "receipts");
const PORT = Number(process.env.KEEPER_PORT || 8787);
const CREATE_AHEAD_H = Number(process.env.CREATE_AHEAD_H || 3);
const MIN_SOL = Number(process.env.MIN_SOL || 0.03); // stop creating when the next market would leave less than this
const RENT_SOL = 0.03; // measured 0.0278 per market
// ONLY_EVENTS="id,id:winner": the only games the scheduler may create (devnet SOL is scarce). Empty = every game in the window.
const ONLY = (process.env.ONLY_EVENTS || "").split(",").filter(Boolean).reduce((o, s) => { const [id, k] = s.split(":"); o[id] = k ? [k] : ["winner", "half"]; return o; }, {});
const CREATE_BUDGET_SOL = Number(process.env.CREATE_BUDGET_SOL || 1); // never spend more than this on market rent per run
const RESERVE_MUSDC = Number(process.env.RESERVE_MUSDC || 250); // repricing draws on this balance: new markets never take it below
const DEEPEN_CAP = Number(process.env.DEEPEN_CAP || 3000); // mUSDC per featured market; comes back through recycle() after resolution
const LOOP_MS = 2000;
const QLEN = { nba: 720, nfl: 900, cfb: 900 }; // seconds per period
fs.mkdirSync(HIST_DIR, { recursive: true });
fs.mkdirSync(RECEIPTS, { recursive: true });

const persisted = path.join(STATE_DIR, "keeper.json");
const st = { loopAt: 0, openMarkets: 0, lastError: null, firstReads: {}, recycled: {}, lastTrade: {}, ...(fs.existsSync(persisted) ? JSON.parse(fs.readFileSync(persisted, "utf8")) : {}) };
const save = () => fs.writeFileSync(persisted, JSON.stringify({ firstReads: st.firstReads, recycled: st.recycled, lastTrade: st.lastTrade, deepened: st.deepened }, null, 1));
const err = (where, e) => { const msg = where + ": " + (e && e.message ? e.message.split("\n")[0] : e); st.lastError = { at: new Date().toISOString(), msg }; console.error(msg); };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const op = C.operatorKeypair();
const conn = C.connection();
const client = C.signingClient(op, conn);
let games = new Map(); // eventId -> normalized game
let markets = []; // chain registry
let lastFull = 0, lastMarkets = 0, lastBal = 0, lastFaucet = 0, solSpent = 0;
let balUsdc = 0;
const sumCache = new Map(); // eventId -> {at, sum}
const lastSched = {};

async function summaryCached(g, ttlMs) {
  const c = sumCache.get(g.eventId);
  if (c && Date.now() - c.at < ttlMs) return c.sum;
  const sum = await E.summary(g.league, g.eventId);
  sumCache.set(g.eventId, { at: Date.now(), sum });
  return sum;
}

async function refreshGames(full) {
  const active = [...games.values()].some((g) => g.state === "in" || (g.state === "pre" && g.startTs - H.nowSecs() < 900) || (g.state === "post" && unresolvedFor(g.eventId)));
  if (!full && !active) return;
  const list = await S.loadGames(full ? [-1, 0, 1, 2, 3, 4] : [-1, 0]);
  for (const g of list) games.set(g.eventId, g);
}
const unresolvedFor = (eventId) => markets.some((m) => m.meta.eventId === eventId && !m.account.resolved && !m.meta.e2e);

async function refreshMarkets() {
  markets = await H.listAuthorityMarkets(client, op.publicKey);
  st.openMarkets = markets.filter((m) => !m.account.resolved && !m.meta.e2e).length;
}

async function checkFunds() {
  if (Date.now() - lastBal < 30000) return;
  lastBal = Date.now();
  balUsdc = await H.usdcBalance(conn, op.publicKey);
  const solNow = (await conn.getBalance(op.publicKey)) / 1e9;
  if ((balUsdc < 400 || solNow < 1.5) && Date.now() - lastFaucet > 1800000) { // builder claims carry devnet SOL for market rent as well as mUSDC; // live repricing draws on this balance: top up from the faucet (1 claim per hour) well before it runs dry
    lastFaucet = Date.now();
    try { const r = await H.claimFaucet(conn, op.publicKey, "builder"); log("faucet claimed", r.signature); balUsdc = await H.usdcBalance(conn, op.publicKey); } catch (e) { err("faucet", e); }
  }
}

async function schedule() {
  const sol = (await conn.getBalance(op.publicKey)) / 1e9;
  const now = H.nowSecs();
  const have = new Set(markets.map((m) => m.meta.eventId + ":" + m.meta.kind));
  const todo = [...games.values()]
    .filter((g) => g.state === "pre" && g.startTs - now <= CREATE_AHEAD_H * 3600 && (!Object.keys(ONLY).length || ONLY[g.eventId]))
    .filter((g) => (ONLY[g.eventId] || ["winner", "half"]).some((k) => !have.has(g.eventId + ":" + k)))
    .sort((a, b) => a.startTs - b.startTs);
  for (const g of todo) {
    if (lastSched[g.eventId] && Date.now() - lastSched[g.eventId] < 300000) continue;
    lastSched[g.eventId] = Date.now();
    const bal = (await conn.getBalance(op.publicKey)) / 1e9;
    if (bal < MIN_SOL + RENT_SOL) { err("schedule", "operator SOL " + bal.toFixed(3) + " at reserve, creation paused"); break; }
    if (solSpent >= CREATE_BUDGET_SOL) { err("schedule", "create budget spent"); break; }
    const head = S.isHeadline(g);
    const dep = head ? { winner: Number(process.env.SEED_HEAD_WIN || 100), half: Number(process.env.SEED_HEAD_HALF || 50) } : { winner: Number(process.env.SEED_WIN || 50), half: Number(process.env.SEED_HALF || 25) };
    if (balUsdc < dep.winner + dep.half + RESERVE_MUSDC) { err("schedule", "mUSDC " + balUsdc + " too low to seed " + g.eventId); break; }
    try {
      const only = new Set((ONLY[g.eventId] || ["winner", "half"]).filter((k) => !have.has(g.eventId + ":" + k)));
      const afford = async () => (await conn.getBalance(op.publicKey)) / 1e9 >= MIN_SOL + RENT_SOL;
      const r = await S.createForGame(client, g, dep, only, afford);
      if (r.skipped) { log(r.skipped); continue; }
      for (const c of r.created) c.stopped ? err("schedule", c.stopped) : log("created", c.name, c.marketPda, "seed", c.seedBps, "bps", c.src);
      solSpent += bal - (await conn.getBalance(op.publicKey)) / 1e9;
      balUsdc = await H.usdcBalance(conn, op.publicKey);
      await refreshMarkets();
    } catch (e) { err("create " + g.eventId, e); }
  }
}

const featuredGame = () => pickFeatured([...games.values()].filter((g) => markets.some((m) => m.meta.eventId === g.eventId && !m.meta.e2e)));

/** The featured game stays deep enough that a $10 tap moves its price at most 2 cents: depth decays with the clock, so top it up continuously. */
let deepening = false;
const deepenFailedAt = {};
async function deepenFeatured() {
  const g = featuredGame();
  if (deepening || !g || g.state === "post") return;
  deepening = true;
  st.deepened = st.deepened || {};
  try {
    for (const m of markets) {
      if (m.meta.eventId !== g.eventId || m.account.resolved || m.meta.e2e || (m.meta.kind === "half" && halfOver(g))) continue;
      const key = m.pda.toBase58();
      if (Date.now() - (deepenFailedAt[key] || 0) < 60000) continue;
      try {
        const s = H.marketState(await client.fetchMarket(m.pda));
        if (s.resolved || s.endTs - H.nowSecs() < 60) continue;
        const plan = O.planDeepen(s);
        if (!plan) continue;
        const total = st.deepened[key]?.total || 0;
        const amount = Math.floor(Math.min(plan.usdc, DEEPEN_CAP - total, balUsdc - RESERVE_MUSDC));
        if (amount < 1) { deepenFailedAt[key] = Date.now(); err("deepen " + m.meta.question, "needs " + plan.usdc + " mUSDC, cap or balance reached"); continue; }
        const sig = await client.send.depositLiquidity(m.pda, amount);
        st.deepened[key] = { total: total + amount };
        save();
        balUsdc -= amount;
        log("deepened", m.meta.question, "+" + amount, "impact was", plan.move.toFixed(3), sig.slice(0, 12));
      } catch (e) { deepenFailedAt[key] = Date.now(); err("deepen " + m.meta.question, e); }
    }
  } finally { deepening = false; }
}

const clockSecs = (g) => { const m = String(g.displayClock).match(/^(\d+):(\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };

/** Fraction of the first half left (0..1) and of regulation left. */
function fractions(g) {
  const q = QLEN[g.league];
  const left = clockSecs(g);
  const p = g.period;
  const half = p <= 2 ? ((2 - p) * q + left) / (2 * q) : 0;
  const full = p <= 4 ? ((4 - p) * q + left) / (4 * q) : Math.max(left / (4 * q), 0.001);
  return { half, full };
}

const halfOver = (g) => g.period >= 3 || g.statusName === "STATUS_HALFTIME" || g.state === "post";

/** Fair YES (home) price for a market, plus the evidence used. */
async function fairFor(mkt, g) {
  const seedP = mkt.account.initialPriceBps / 10000;
  if (mkt.meta.kind === "winner") {
    if (g.state === "post" && g.statusName === "STATUS_FINAL") return { fair: g.home.winner ? 0.99 : 0.01, why: "final", decided: true };
    const sum = await summaryCached(g, 1500);
    const wp = E.lastHomeWp(sum.json);
    if (wp) return { fair: M.clamp(wp.p, 0.02, 0.98), why: "espn wp", wp: wp.p, play: wp.playId }; // 0.99 / 0.01 only once ESPN says final
    const mu = M.muFromWin(seedP, g.league);
    const f = fractions(g).full;
    return { fair: M.clamp(M.fairFromScore(g.home.score - g.away.score, mu, f, C.SIGMA[g.league]), 0.02, 0.98), why: "score model" };
  }
  // half market
  const hs = g.home.linescores.slice(0, 2).reduce((a, b) => a + b, 0), as = g.away.linescores.slice(0, 2).reduce((a, b) => a + b, 0);
  if (halfOver(g) && g.home.linescores.length >= 2) return { fair: hs > as ? 0.99 : 0.01, why: "half over", decided: true };
  const sum = await summaryCached(g, 1500);
  const wp = E.lastHomeWp(sum.json);
  const margin = g.home.score - g.away.score;
  const mu = M.muFromWin(M.clamp(seedP, 0.01, 0.99) > 0 ? halfToWin(seedP) : 0.5, g.league);
  const f = fractions(g).half;
  const fair = M.fairFromScore(margin, mu / 2, Math.max(f, 0.0005), C.SIGMA[g.league] / Math.SQRT2);
  return { fair: M.clamp(fair, 0.03, 0.97), why: "score model", wp: wp ? wp.p : null, play: wp ? wp.playId : null }; // late in a half a score can still flip it: never quote the decided price before ESPN says decided
}
// invert halfFromWin: p_half = Phi(z/sqrt2) -> z = sqrt2 * phiInv(p_half)
const { capitalPhi, phiInv } = require("@pm-amm/sdk/math");
const halfToWin = (ph) => capitalPhi(Math.SQRT2 * phiInv(M.clamp(ph, 0.001, 0.999)));

/** Thin a long history to about 700 points: keep every reprice and score/period change, the last 150 rows, and a stride sample of the rest. */
function thin(rows) {
  if (rows.length <= 700) return rows;
  const stride = Math.ceil((rows.length - 150) / 450);
  let prev = null;
  return rows.filter((r, i) => {
    const keep = r.sig || i >= rows.length - 150 || i % stride === 0 || !prev || prev.homeScore !== r.homeScore || prev.awayScore !== r.awayScore || prev.period !== r.period;
    prev = r;
    return keep;
  });
}

function appendHistory(eventId, row) {
  fs.appendFileSync(path.join(HIST_DIR, eventId + ".jsonl"), JSON.stringify(row) + "\n");
}

async function repriceLoop() {
  const featuredId = featuredGame()?.eventId;
  const pdas = markets.filter((m) => !m.account.resolved && !m.meta.e2e).map((m) => m);
  if (!pdas.length) return;
  const accs = await client.program.account.market.fetchMultiple(pdas.map((m) => m.pda));
  const now = H.nowSecs();
  const tasks = [];
  pdas.forEach((m, i) => { if (accs[i]) m.account = accs[i]; });
  for (const m of pdas) {
    const g = games.get(m.meta.eventId);
    if (!g) continue;
    const key = m.pda.toBase58();
    const s = H.marketState(m.account, now);
    const live = g.state === "in" || (g.state === "post" && !m.account.resolved);
    const preCheck = g.state === "pre" && g.startTs - now < 3 * 3600 && Date.now() - (st.lastPre?.[key] || 0) > 300000;
    const sampleHist = Date.now() - (st.lastHist?.[key] || 0) > (live ? 4000 : 60000);
    if (!live && !preCheck && !sampleHist) continue;
    tasks.push((async () => {
      let fair = null, why = "pregame", play = null, wp = null, decided = false;
      try {
        if (live) { const f = await fairFor(m, g); ({ fair, why, play, wp } = f); decided = !!f.decided; }
        else if (preCheck) {
          (st.lastPre ||= {})[key] = Date.now();
          const sp = await S.seedProbabilityFor(g);
          if (sp) fair = m.meta.kind === "winner" ? sp.p : M.halfFromWin(sp.p);
        }
      } catch (e) { err("fair " + m.meta.eventId, e); }
      let sig = null;
      if (fair != null && !s.expired && s.endTs - now > 8 && Date.now() - (st.lastTrade[key] || 0) > 3000 && Math.abs(fair - s.price) > 0.03) {
        if (balUsdc < 5) { err("reprice", "operator mUSDC low"); }
        else {
          try {
            const memo = "sweat v1|reprice|event=" + m.meta.eventId + "|kind=" + m.meta.kind + "|fair=" + fair.toFixed(3) + "|play=" + (play || why);
            const r = await O.reprice(client, key, fair, memo, { capUsdc: m.meta.eventId === featuredId ? 200 : 50 }); // a deep pool takes more to move
            st.lastTrade[key] = Date.now();
            if (r) { sig = r.sig; log("reprice", m.meta.question, r.before.toFixed(3), "->", r.after.toFixed(3), "fair", fair.toFixed(3), why, sig.slice(0, 12)); s.price = r.after; balUsdc -= r.plan.amountMicro / 1e6; if (m.meta.eventId === featuredId) deepenFeatured().catch((e) => err("deepen", e)); }
          } catch (e) { if (!/MarketExpired|0x1770|6000/.test(e.message || "")) err("reprice " + m.meta.eventId, e); }
        }
      }
      if (live || sampleHist || sig) {
        (st.lastHist ||= {})[key] = Date.now();
        appendHistory(m.meta.eventId, { t: Date.now(), kind: m.meta.kind, poolPrice: s.price, fair, wp, why, homeScore: g.home.score, awayScore: g.away.score, period: g.period, clock: g.displayClock, state: g.state, sig });
      }
    })());
  }
  await Promise.all(tasks);
}

async function resolveLoop() {
  const now = H.nowSecs();
  for (const m of markets) {
    if (m.account.resolved || m.meta.e2e) continue;
    const key = m.pda.toBase58();
    if (now <= m.account.endTs.toNumber()) continue;
    const g = games.get(m.meta.eventId);
    if (!g) continue;
    const fr = st.firstReads[key];
    if (fr && Date.now() - fr.at < 30000) continue; // second read must be 30 s later
    try {
      sumCache.delete(g.eventId);
      const sum = await summaryCached(g, 0);
      const res = E.readResult(sum.json);
      const d = m.meta.kind === "winner" ? E.settleWinner(res) : E.settleHalf(res);
      if (!d.decided) { if (fr) { delete st.firstReads[key]; save(); } continue; }
      if (!fr || fr.side !== d.side) { st.firstReads[key] = { side: d.side, at: Date.now(), sha: sum.sha256 }; save(); log("first read", m.meta.question, d.side, d.score); continue; }
      const src = "https://site.api.espn.com/apis/site/v2/sports/" + C.SPORTS[g.league] + "/summary?event=" + g.eventId;
      const rec = await O.resolveWithReceipt(client, { marketPda: key, marketId: m.marketId, meta: m.meta, league: g.league, sum, side: d.side, score: d.score, source: src });
      log("RESOLVED", m.meta.question, d.side, d.score, rec.resolveSig.slice(0, 12));
      m.account = await client.fetchMarket(m.pda);
      delete st.firstReads[key]; save();
    } catch (e) { err("resolve " + m.meta.eventId + " " + m.meta.kind, e); }
  }
  for (const m of markets) {
    const key = m.pda.toBase58();
    if (!m.account.resolved || st.recycled[key] || m.meta.e2e) continue;
    try { const r = await O.recycle(client, key); st.recycled[key] = r; save(); log("recycled", m.meta.question, Object.keys(r).join(",")); } catch (e) { err("recycle " + key, e); }
  }
}

let ticking = false, n = 0, resolving = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    // every RPC/HTTP step is time-boxed so one slow upstream cannot stall the heartbeat
    const box = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + " timed out after " + ms + " ms")), ms))]);
    if (Date.now() - lastFull > 600000) { await box(refreshGames(true), 20000, "games"); lastFull = Date.now(); }
    else await box(refreshGames(false), 10000, "games");
    if (Date.now() - lastMarkets > 180000) {
      lastMarkets = Date.now();
      // creation can take minutes of RPC round trips: run it beside the loop so the heartbeat and repricing never stall
      (async () => { try { await refreshMarkets(); await checkFunds(); await schedule(); } catch (e) { err("schedule", e); } })();
    }
    await checkFunds();
    const anyLive = [...games.values()].some((g) => g.state === "in" || (g.state === "post" && unresolvedFor(g.eventId)) || (g.state === "pre" && g.startTs - H.nowSecs() < 300));
    if (anyLive || n % 8 === 0) await box(repriceLoop(), 12000, "reprice").catch((e) => err("reprice", e)); // idle: one RPC read per 16 s (public devnet RPC is rate limited)
    if (n % 8 === 0) deepenFeatured().catch((e) => err("deepen", e)); // every 16 s, before tip-off and through the game
    if (n++ % 5 === 0 && !resolving) { resolving = true; resolveLoop().catch((e) => err("resolve", e)).finally(() => { resolving = false; }); }
    st.loopAt = Date.now();
  } catch (e) { err("tick", e); }
  ticking = false;
}

function cors(res) { res.setHeader("access-control-allow-origin", "*"); res.setHeader("access-control-allow-headers", "content-type"); res.setHeader("content-type", "application/json"); }
const claimCache = new Map();
/** Cached claimer count; a stale or missing entry refreshes in the background so /receipts answers at once. */
function countClaimers(receipt) {
  const c = claimCache.get(receipt.marketPda);
  if (!c || Date.now() - c.at > 60000) { if (!c || !c.busy) { claimCache.set(receipt.marketPda, { ...(c || { n: 0 }), busy: true, at: c ? c.at : 0 }); refreshClaimers(receipt); } }
  return c ? c.n : 0;
}
async function refreshClaimers(receipt) {
  let n = 0, ok = false;
  try {
    const sigs = await conn.getSignaturesForAddress(new PublicKey(receipt.marketPda), { limit: 200 });
    const after = sigs.filter((s) => !s.err).slice(0, 60);
    const txs = await Promise.all(after.map((s) => conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null)));
    ok = txs.every((t) => t); // any missed transaction means the count would be low: keep the previous one
    n = new Set(txs.filter((t) => t && (t.meta.logMessages || []).some((l) => /Instruction: ClaimWinnings/.test(l))).map((t) => t.transaction.message.staticAccountKeys[0].toBase58())).size;
  } catch { ok = false; }
  const prev = claimCache.get(receipt.marketPda);
  // a failed or rate-limited read keeps the last good count instead of replacing it with zero
  claimCache.set(receipt.marketPda, { at: Date.now(), n: ok || !prev ? n : Math.max(prev.n, n), busy: false });
}

// Devnet SOL for fresh wallets (the pm-AMM faucet drips mUSDC only). The key never leaves this process.
const DRIP_SOL = 0.01, DRIP_RESERVE_SOL = Number(process.env.DRIP_RESERVE_SOL || 0.5), DRIP_PER_HOUR = Number(process.env.DRIP_PER_HOUR || 90), DRIP_IP_PER_HOUR = Number(process.env.DRIP_IP_PER_HOUR || 25); // a watch party shares one network
const dripLog = []; // {t, wallet, ip}
async function drip({ wallet, ip }) {
  let pk;
  try { pk = new PublicKey(String(wallet)); } catch { return { status: 400, body: { error: "bad wallet" } }; }
  const now = Date.now();
  while (dripLog.length && now - dripLog[0].t > 3600e3) dripLog.shift();
  if (dripInflight.has(pk.toBase58())) return dripInflight.get(pk.toBase58()); // a retry of a request still being served: same answer, one transfer
  const p = dripOnce(pk, ip, now).finally(() => dripInflight.delete(pk.toBase58()));
  dripInflight.set(pk.toBase58(), p);
  return p;
}
const dripInflight = new Map();
async function dripOnce(pk, ip, now) {
  if (dripLog.some((d) => d.wallet === pk.toBase58())) return { status: 429, body: { error: "already topped up, try again later" } };
  if (ip && dripLog.filter((d) => d.ip === ip).length >= DRIP_IP_PER_HOUR) return { status: 429, body: { error: "too many top-ups from this network, try again later" } };
  if (dripLog.length >= DRIP_PER_HOUR) return { status: 429, body: { error: "drip limit reached, try again later" } };
  const have = await conn.getBalance(pk);
  if (have >= 5_000_000) return { status: 200, body: { ok: true, skipped: "funded", lamports: have } };
  if ((await conn.getBalance(op.publicKey)) / 1e9 < DRIP_RESERVE_SOL + DRIP_SOL) return { status: 503, body: { error: "drip paused" } };
  const { SystemProgram, Transaction } = require("@solana/web3.js");
  dripLog.push({ t: now, wallet: pk.toBase58(), ip });
  const sig = await client.requireProvider().sendAndConfirm(new Transaction().add(SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: pk, lamports: DRIP_SOL * 1e9 })), []);
  log("drip", pk.toBase58(), sig.slice(0, 12));
  return { status: 200, body: { ok: true, signature: sig, lamports: DRIP_SOL * 1e9 } };
}

// /drip and /app-stats accept only requests signed by the app (shared INGEST_SECRET in .env.local): the caller cannot invent an IP.
const crypto = require("crypto");
function signed(req, body) {
  const secret = process.env.INGEST_SECRET || "";
  const ts = req.headers["x-sweat-ts"], sig = req.headers["x-sweat-sig"];
  if (!secret || !ts || !sig || Math.abs(Date.now() - Number(ts)) > 300000) return false;
  const want = crypto.createHmac("sha256", secret).update(ts + "." + req.method + "." + req.url + "." + crypto.createHash("sha256").update(body).digest("hex")).digest();
  let got; try { got = Buffer.from(String(sig), "hex"); } catch { return false; }
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

const server = http.createServer(async (req, res) => {
  cors(res);
  const url = req.url.split("?")[0];
  try {
    if (url === "/status") {
      const gs = [...games.values()].filter((g) => markets.some((m) => m.meta.eventId === g.eventId)).map((g) => ({
        eventId: g.eventId, league: g.league, state: g.state, period: g.period, displayClock: g.displayClock, detail: g.detail, startTs: g.startTs,
        home: { abbr: g.home.abbr, score: g.home.score }, away: { abbr: g.away.abbr, score: g.away.score },
        decided: g.state === "post" || halfOver(g),
      }));
      return res.end(JSON.stringify({ loopAt: st.loopAt, openMarkets: st.openMarkets, lastError: st.lastError, operator: op.publicKey.toBase58(), operatorMusdc: balUsdc, games: gs }));
    }
    let m;
    if ((m = url.match(/^\/history\/(\d+)$/))) {
      const f = path.join(HIST_DIR, m[1] + ".jsonl");
      let rows = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
      const since = Number(new URL(req.url, "http://x").searchParams.get("since") || 0);
      if (since > 0) rows = rows.filter((r) => r.t > since); // incremental poll: only new points
      else rows = thin(rows); // first load: whole game, thinned, every score change and reprice kept
      return res.end(JSON.stringify(rows));
    }
    if (url === "/receipts") {
      const files = fs.readdirSync(RECEIPTS).filter((f) => f.endsWith(".receipt.json"));
      const rs = files.map((f) => JSON.parse(fs.readFileSync(path.join(RECEIPTS, f), "utf8"))).sort((a, b) => (a.resolvedAt < b.resolvedAt ? 1 : -1));
      for (const r of rs) r.claimers = countClaimers(r);
      return res.end(JSON.stringify(rs));
    }
    if ((m = url.match(/^\/receipts\/([\w-]+\.json)$/))) {
      const f = path.join(RECEIPTS, m[1]);
      if (!fs.existsSync(f)) { res.statusCode = 404; return res.end("{}"); }
      res.setHeader("content-disposition", "attachment; filename=" + m[1]);
      return res.end(fs.readFileSync(f));
    }
    if (url === "/app-stats") {
      if (!signed(req, "")) { res.statusCode = 401; return res.end('{"error":"unauthorized"}'); } // the local app instance indexes the chain; the deployed app reads it from here
      const r = await fetch("http://127.0.0.1:" + (process.env.APP_PORT || 3412) + "/api/stats", { signal: AbortSignal.timeout(25000) });
      res.statusCode = r.status === 202 ? 200 : r.status; return res.end(await r.text());
    }
    if (url === "/drip" && req.method === "POST") {
      const body = await new Promise((ok) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => ok(b)); });
      if (!signed(req, body)) { res.statusCode = 401; return res.end('{"error":"unauthorized"}'); }
      const r = await drip(JSON.parse(body || "{}"));
      res.statusCode = r.status; return res.end(JSON.stringify(r.body));
    }
    res.statusCode = 404; res.end("{}");
  } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: e.message })); }
});

// The deployed app finds this process through a pointer it re-reads: whenever the tunnel hostname changes, register the new one.
let registeredUrl = null;
async function registerTunnel() {
  try {
    const logf = path.join(STATE_DIR, "tunnel.log");
    if (!fs.existsSync(logf) || !process.env.INGEST_SECRET) return;
    const m = fs.readFileSync(logf, "utf8").match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g);
    const url = m && m[m.length - 1];
    if (!url || url === registeredUrl) return;
    const target = new URL("/api/ingest", process.env.PUBLISH_URL || "https://sweat-pmamm.vercel.app");
    const body = JSON.stringify({ url });
    const ts = String(Date.now());
    const sig = crypto.createHmac("sha256", process.env.INGEST_SECRET).update(ts + ".POST." + target.pathname + target.search + "." + crypto.createHash("sha256").update(body).digest("hex")).digest("hex");
    const r = await fetch(target, { method: "POST", headers: { "content-type": "application/json", "x-sweat-ts": ts, "x-sweat-sig": sig }, body, signal: AbortSignal.timeout(15000) });
    if (r.ok) { registeredUrl = url; log("registered tunnel", url); } else err("register", "status " + r.status);
  } catch (e) { err("register", e); }
}

// Publish the local indexer's chain-derived stats to the deployed app (signed), so /stats never depends on the tunnel being up.
async function publishStats() {
  try {
    if (!process.env.INGEST_SECRET) return;
    const r = await fetch("http://127.0.0.1:" + (process.env.APP_PORT || 3412) + "/api/stats", { signal: AbortSignal.timeout(40000) });
    const v = await r.json();
    if (!v || !v.totals || !v.ok) return; // only a fresh successful read is published
    const target = new URL("/api/ingest", process.env.PUBLISH_URL || "https://sweat-pmamm.vercel.app");
    const body = JSON.stringify({ stats: v });
    const ts = String(Date.now());
    const sig = crypto.createHmac("sha256", process.env.INGEST_SECRET).update(ts + ".POST." + target.pathname + target.search + "." + crypto.createHash("sha256").update(body).digest("hex")).digest("hex");
    const p = await fetch(target, { method: "POST", headers: { "content-type": "application/json", "x-sweat-ts": ts, "x-sweat-sig": sig }, body, signal: AbortSignal.timeout(20000) });
    if (p.ok) log("published stats", v.totals.wallets, "wallets", v.totals.trades, "trades"); else err("publish stats", "status " + p.status);
  } catch (e) { err("publish stats", e); }
}

// A quick tunnel can lose its registration at the edge ("Tunnel not found") and never recover by itself: restart it under launchd.
let tunnelKickedAt = 0;
function tunnelWatchdog() {
  try {
    const logf = path.join(STATE_DIR, "tunnel.log");
    if (!fs.existsSync(logf) || Date.now() - tunnelKickedAt < 120000) return;
    const lines = fs.readFileSync(logf, "utf8").trimEnd().split("\n");
    const tail = lines.slice(-4).join("\n");
    if (!/Tunnel not found|control stream error/.test(tail)) return;
    tunnelKickedAt = Date.now();
    log("tunnel lost its edge registration, restarting it");
    require("child_process").execFile("/bin/launchctl", ["kickstart", "-k", "gui/" + process.getuid() + "/com.sweat.tunnel"], (e) => { if (e) err("tunnel restart", e); });
  } catch (e) { err("tunnel watchdog", e); }
}

(async () => {
  setInterval(registerTunnel, 20000); registerTunnel();
  setInterval(tunnelWatchdog, 30000); tunnelWatchdog();
  setInterval(publishStats, 240000); setTimeout(publishStats, 20000);
  log("keeper up, operator", op.publicKey.toBase58(), "rpc", C.RPC, "port", PORT);
  server.listen(PORT, "0.0.0.0");
  try { await refreshMarkets(); balUsdc = await H.usdcBalance(conn, op.publicKey); } catch (e) { err("startup", e); } // retried by the loop
  lastMarkets = Date.now();
  setInterval(tick, LOOP_MS);
  tick();
})();
