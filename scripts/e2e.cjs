// Devnet end-to-end proof: create -> trade from a second wallet -> reprice to fair -> resolve from the real ESPN final -> claim -> recycle.
// A 200 or a signature is not a pass: every step asserts a post-condition only completion can produce.
// Resumable: state lives in .keys/e2e-state.json because each market costs devnet SOL; a crashed run continues the same market.
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");
const { Keypair, PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const C = require("../core/config.cjs");
const H = require("../core/chain.cjs");
const E = require("../core/espn.cjs");
const O = require("../core/ops.cjs");

const EVENT = "401910086", LEAGUE = "nba";
const SRC = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=" + EVENT;
const FAIR = 0.8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATE = path.join(C.ROOT, ".keys", "e2e-state.json");
fs.mkdirSync(path.dirname(STATE), { recursive: true });
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { lines: [] };
const lines = state.lines;
const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
const log = (...a) => { const l = a.join(" "); console.log(l); lines.push(l); save(); };
const retry = async (f, n = 10) => { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= n || !/429|rate limit|fetch failed|timeout/i.test(String(e.message))) throw e; await sleep(2000 * (i + 1)); } } };
const sol = (lam) => (lam / LAMPORTS_PER_SOL).toFixed(4);
async function chainNow(conn) { return retry(async () => { const slot = await conn.getSlot(); return (await conn.getBlockTime(slot)) || H.nowSecs(); }); }

(async () => {
  const stamp = new Date().toISOString();
  if (!state.startedAt) state.startedAt = stamp;
  log("sweat e2e", stamp, "program", C.PROGRAM_ID.toBase58(), "rpc", C.RPC);

  // 0. pure checks first (settlement parser, devig, seed formula, must-fail mutation)
  const chk = spawnSync(process.execPath, [path.join(__dirname, "check-model.cjs")], { encoding: "utf8" });
  assert.strictEqual(chk.status, 0, "check-model failed: " + chk.stderr);
  if (!state.checked) { log(chk.stdout.trim()); state.checked = true; save(); }

  const conn = C.connection();
  const op = C.operatorKeypair();
  const opClient = C.signingClient(op, conn);
  const keyFile = path.join(C.ROOT, ".keys", "trader.json"); // second wallet, gitignored
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  const trader = C.loadKeypair(keyFile);
  const trClient = C.signingClient(trader, conn);
  // the stats page excludes every keypair under .keys/ automatically: the e2e may only trade from one of them
  assert(fs.readdirSync(path.join(C.ROOT, ".keys")).includes("trader.json"), "e2e trader must live under .keys/ so /stats excludes it");
  log("operator", op.publicKey.toBase58(), "trader", trader.publicKey.toBase58());

  // 1. fund (trader gets at most 0.01 SOL)
  if ((await retry(() => H.usdcBalance(conn, op.publicKey))) < 60) { const r = await H.claimFaucet(conn, op.publicKey, "builder"); log("operator faucet", r.signature); }
  if ((await retry(() => conn.getBalance(trader.publicKey))) < 0.006 * LAMPORTS_PER_SOL) {
    const t = new Transaction().add(SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: trader.publicKey, lamports: 0.01 * LAMPORTS_PER_SOL }));
    log("fund trader 0.01 SOL", await opClient.requireProvider().sendAndConfirm(t, []));
  }
  if ((await retry(() => H.usdcBalance(conn, trader.publicKey))) < 10) { const r = await H.claimFaucet(conn, trader.publicKey, "player"); log("trader faucet", r.signature); }

  // 2. create (once)
  if (!state.market) {
    const bal = await conn.getBalance(op.publicKey);
    assert(bal / LAMPORTS_PER_SOL > 0.06, "operator SOL too low to create the e2e market: " + sol(bal));
    const name = "E2E " + H.marketName("winner", "MIA", "WSH", EVENT);
    const created = await opClient.send.createMarket({ name, durationSecs: 360, initialPriceBps: 5700, depositUsdc: 50 });
    state.market = created.marketPda; state.marketId = created.marketId; state.name = name;
    log("create", name, "market", created.marketPda, "id", created.marketId, "sig", created.signature, "SOL spent", sol(bal - (await conn.getBalance(op.publicKey))));
  }
  const market = new PublicKey(state.market);
  let acc = await retry(() => opClient.fetchMarket(market));
  const endTs = acc.endTs.toNumber();
  const yesMint = opClient.yesMint(market);

  // 3. trader buys YES for 5 mUSDC
  if (!state.bought) {
    const p0 = H.marketState(acc).price;
    assert(Math.abs(p0 - 0.57) < 0.01, "seed price " + p0);
    const q = H.quoteBuy(acc, "yes", 5_000_000);
    const buySig = await trClient.send.swap(market, "usdcToYes", 5_000_000, q.minOut);
    acc = await retry(() => opClient.fetchMarket(market));
    const p1 = H.marketState(acc).price;
    const traderYes = await H.tokenBalance(conn, yesMint, trader.publicKey);
    log("trader buy 5 mUSDC sig", buySig, "YES tokens", traderYes / 1e6, "price", p0.toFixed(4), "->", p1.toFixed(4));
    assert(p1 > p0, "price did not move up after YES buy");
    assert(traderYes > 0, "trader holds no YES");
    state.bought = true; save();
  }

  // 4. keeper reprices to fair 0.80 (stand-in WP, mechanics proof)
  if (!state.repriced) {
    const rp = await O.reprice(opClient, state.market, FAIR, "sweat v1|reprice|event=" + EVENT + "|fair=" + FAIR + "|play=e2e", { minGap: 0.0 });
    assert(rp, "no reprice plan");
    log("reprice sig", rp.sig, "price", rp.before.toFixed(4), "->", rp.after.toFixed(4), "fair", FAIR, "tx amount", rp.plan.amountMicro / 1e6, "mUSDC");
    assert(Math.abs(rp.after - FAIR) <= 0.02, "pool price " + rp.after + " not within 0.02 of fair " + FAIR);
    state.repriced = true; save();
  }

  // 5. resolver: two ESPN reads 30 s apart must agree, then wait for endTs
  if (!acc.resolved) {
    const read = async () => { const s = await E.summary(LEAGUE, EVENT); const res = E.readResult(s.json); return { s, res, w: E.settleWinner(res) }; };
    const r1 = await retry(read);
    log("ESPN read 1", r1.res.statusName, r1.w.score, "sha256", r1.s.sha256);
    await sleep(30000);
    const r2 = await retry(read);
    log("ESPN read 2", r2.res.statusName, r2.w.score, "sha256", r2.s.sha256);
    assert(r1.w.decided && r2.w.decided && r1.w.side === r2.w.side, "two reads disagree");
    while ((await chainNow(conn)) <= endTs + 2) { await sleep(15000); }
    const rec = await retry(() => O.resolveWithReceipt(opClient, {
      marketPda: state.market, marketId: state.marketId, meta: { eventId: EVENT, kind: "winner", question: "MIA beats WSH?", e2e: true },
      league: LEAGUE, sum: r2.s, side: r2.w.side, score: r2.w.score, source: SRC,
    }));
    log("resolve sig", rec.resolveSig, "memo", rec.memo);
    const tx = await retry(() => conn.getTransaction(rec.resolveSig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
    assert((tx.meta.logMessages || []).join("\n").includes("sweat v1|event=" + EVENT), "memo not in tx logs");
    assert(rec.memo.includes(r2.s.sha256), "memo lacks sha256");
    const stored = fs.readFileSync(path.join(C.ROOT, "receipts", rec.file), "utf8");
    assert(require("crypto").createHash("sha256").update(stored).digest("hex") === r2.s.sha256, "stored JSON hash mismatch");
  }
  acc = await retry(() => opClient.fetchMarket(market));
  assert(acc.resolved === true && acc.winningSide === 1, "market not resolved YES: " + acc.resolved + " " + acc.winningSide);

  // 6. claim
  if (!state.claimed) {
    const usdcBefore = await H.usdcBalance(conn, trader.publicKey);
    const yesBefore = await H.tokenBalance(conn, yesMint, trader.publicKey);
    const claimSig = await retry(() => trClient.send.claimWinnings(market));
    const usdcAfter = await H.usdcBalance(conn, trader.publicKey);
    const yesAfter = await H.tokenBalance(conn, yesMint, trader.publicKey);
    log("claim sig", claimSig, "mUSDC", usdcBefore, "->", usdcAfter, "YES", yesBefore / 1e6, "->", yesAfter / 1e6);
    assert(yesAfter === 0, "YES balance not zero after claim");
    assert(Math.abs(usdcAfter - usdcBefore - yesBefore / 1e6) < 1e-6, "mUSDC rise " + (usdcAfter - usdcBefore) + " != YES held " + yesBefore / 1e6);
    state.claimed = true; save();
  }

  // 7. keeper recycles its seed: LP residuals + winning inventory back to mUSDC
  if (!state.recycled) {
    const opBefore = await H.usdcBalance(conn, op.publicKey);
    const steps = await retry(() => O.recycle(opClient, state.market));
    const opAfter = await H.usdcBalance(conn, op.publicKey);
    log("recycle", JSON.stringify(steps), "operator mUSDC", opBefore, "->", opAfter);
    assert(opAfter > opBefore + 30, "seed not recycled: " + (opAfter - opBefore));
    state.recycled = true; save();
  }

  // 8. stale market: quote vs program on a market untouched for 10+ minutes (stored reserves lag the clock)
  if (!state.stale) {
    const { estimateSwapOutput, i80f48ToNumber } = require("@pm-amm/sdk/math");
    const all = await H.listAuthorityMarkets(opClient, op.publicKey);
    const t0 = H.nowSecs();
    const stale = all.filter((m) => !m.meta.e2e && !m.account.resolved && m.account.endTs.toNumber() - t0 > 900)
      .map((m) => ({ m, age: t0 - m.account.lastAccrualTs.toNumber() })).sort((a, b) => b.age - a.age)[0];
    assert(stale && stale.age >= 600, "no sweat market with last accrual older than 10 minutes: the stale case would be vacuous");
    const pda = stale.m.pda.toBase58();
    const a = await trClient.fetchMarket(stale.m.pda);
    const amt = 1_000_000;
    const q = H.quoteBuy(a, "yes", amt);
    const naive = (() => { // the textbook quote: stored reserves on the curve of L_eff(now)
      const x = i80f48ToNumber(a.reserveYes), y = i80f48ToNumber(a.reserveNo), L = i80f48ToNumber(a.lZero) * Math.sqrt(Math.max(a.endTs.toNumber() - H.nowSecs(), 1));
      return estimateSwapOutput(x, y, L, amt * 0.98, "yes").output;
    })();
    const sim = await H.simulateSwap(trClient, pda, "usdcToYes", amt, trader.publicKey);
    log("stale market", stale.m.meta.raw, pda, "last accrual", Math.round(stale.age / 60), "min ago | accrual-aware quote", Math.round(q.output), "program simulation", sim.out, "textbook quote", Math.round(naive));
    assert(Math.abs(q.output / sim.out - 1) < 0.005, "accrual-aware quote off by " + (q.output / sim.out - 1));
    // must-fail: the textbook minOut (1% under its quote) reverts when the textbook quote overshoots the program
    const naiveMin = Math.floor(naive * 0.99);
    if (naiveMin > sim.out) {
      let reverted = false;
      try { await trClient.send.swap(new PublicKey(pda), "usdcToYes", amt, naiveMin); } catch (e) { reverted = /SlippageExceeded|0x1777/.test(String(e.message) + JSON.stringify(e.logs || e.transactionLogs || "")); }
      assert(reverted, "textbook minOut " + naiveMin + " > program out " + sim.out + " but the swap did not revert");
      log("must-fail: textbook minOut", naiveMin, "> program out", sim.out, "reverted with SlippageExceeded");
    } else log("textbook minOut", naiveMin, "<= program out", sim.out, "(no revert on this market)");
    const yes = opClient.yesMint(new PublicKey(pda));
    const b0 = await H.tokenBalance(conn, yes, trader.publicKey);
    const sig = await trClient.send.swap(new PublicKey(pda), "usdcToYes", amt, q.minOut);
    const got = (await H.tokenBalance(conn, yes, trader.publicKey)) - b0;
    log("stale buy sig", sig, "minOut", q.minOut, "received", got);
    assert(got >= q.minOut, "received " + got + " below minOut " + q.minOut);
    assert(Math.abs(got / q.output - 1) < 0.005, "received " + got + " vs quote " + q.output);
    state.stale = true; save();
  }

  log("PASS e2e market", state.market, "operator SOL now", sol(await conn.getBalance(op.publicKey)));
  fs.mkdirSync(path.join(C.ROOT, "proof"), { recursive: true });
  fs.writeFileSync(path.join(C.ROOT, "proof", "e2e-" + state.startedAt.slice(0, 19).replace(/[:]/g, "") + ".log"), lines.join("\n") + "\n");
  fs.writeFileSync(STATE, JSON.stringify({ lines: [] })); // next run starts a fresh market
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
