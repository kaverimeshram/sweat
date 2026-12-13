// Pure checks on live ESPN data (no chain). Also proves the check can fail: a mutated half-window must go red.
const assert = require("assert");
const E = require("../core/espn.cjs");
const M = require("../core/model.cjs");
const { capitalPhi, phiInv, phi, estimateSwapOutput } = require("@pm-amm/sdk/math");
const { planDeepen } = require("../core/ops.cjs");
const { pickFeatured } = require("../core/featured.cjs");
const { SIGMA } = require("../core/config.cjs");

const EVENT = "401910086"; // NBA WSH @ MIA, 2026-12-03, MIA 125-121, WSH led 62-51 at half

function checks(res, halfLines) {
  const w = E.settleWinner(res);
  assert.strictEqual(w.decided, true, "winner decided");
  assert.strictEqual(w.side, "yes", "MIA beats WSH settles YES");
  const h = E.settleHalf(res, halfLines);
  assert.strictEqual(h.decided, true, "half decided");
  assert.strictEqual(h.side, "no", "MIA leads WSH at half settles NO (score " + h.score + ")");
  return { winner: w, half: h };
}

(async () => {
  const sum = await E.summary("nba", EVENT);
  const res = E.readResult(sum.json);
  console.log("source https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=" + EVENT, "sha256", sha(sum));
  console.log("MIA", res.home.linescores.join("+"), "=", res.home.score, "| WSH", res.away.linescores.join("+"), "=", res.away.score, res.statusName);

  const ok = checks(res, [0, 1]);
  console.log("PASS settlement: winner", ok.winner.side, ok.winner.score, "| half", ok.half.side, ok.half.score);

  // devig of -148 / +124
  const p = M.devig(-148, 124);
  assert(Math.abs(p - 0.572) < 0.001, "devig " + p);
  console.log("PASS devig(-148,+124) =", p.toFixed(4));

  // half seed formula equals the score-model fallback at f=0.5, m=0 (mu from the same win prob)
  for (const lg of Object.keys(SIGMA)) {
    const mu = M.muFromWin(p, lg);
    const full = M.fairFromScore(0, mu, 1, SIGMA[lg]);
    assert(Math.abs(full - p) < 1e-4, "full-game consistency " + lg + " " + full + " vs " + p);
    // first half: horizon fraction 0.5, drift mu*0.5, margin target is half-time margin
    const half = M.fairFromScore(0, mu, 0.5, SIGMA[lg]);
    assert(Math.abs(half - M.halfFromWin(p)) < 1e-4, "half consistency " + lg + " " + half + " vs " + M.halfFromWin(p));
  }
  console.log("PASS halfFromWin == fairFromScore(m=0,f=0.5) for nba/nfl/cfb");
  assert.strictEqual(M.toSeedBps(0.5723), 5700);
  assert.strictEqual(M.toSeedBps(0.001), 100);
  assert.strictEqual(M.toSeedBps(0.9995), 9900);
  console.log("PASS seed rounding and clamp");

  // featured depth: a thin pool is topped up until a $10 buy of either side moves at most 2 cents; the thin pool itself fails that bar
  const move10 = (s, k) => Math.max(...["yes", "no"].map((side) => Math.abs(estimateSwapOutput(s.x * k, s.y * k, s.lEff * k, 9.8e6, side).priceAfter - s.price)));
  for (const price of [0.05, 0.37, 0.6, 0.93]) {
    const u = phiInv(price), lEff = 100e6, y = lEff * (u * capitalPhi(u) + phi(u));
    const s = { x: y - lEff * u, y, lEff, price };
    const plan = planDeepen(s);
    if (!plan) { assert(move10(s, 1) <= 0.02, "no plan but move " + move10(s, 1)); continue; }
    const k = 1 + plan.usdc / ((price * s.x + (1 - price) * s.y) / 1e6);
    assert(move10(s, 1) > 0.018 && move10(s, k) <= 0.02, "deepen at " + price + ": " + move10(s, 1) + " -> " + move10(s, k));
    assert.strictEqual(planDeepen({ x: s.x * k, y: s.y * k, lEff: lEff * k, price }), null, "deep pool asks for more");
    console.log("PASS depth at", price, "$10 move", move10(s, 1).toFixed(4), "->", move10(s, k).toFixed(4), "with +" + plan.usdc, "mUSDC");
  }
  const g = (eventId, state, startTs, note) => ({ eventId, state, startTs, note });
  assert.strictEqual(pickFeatured([g("a", "pre", 100, null), g("b", "pre", 200, "NBA Cup - Semifinals")]).eventId, "b");
  assert.strictEqual(pickFeatured([g("b", "pre", 200, "NBA Cup"), g("c", "in", 300, null)]).eventId, "c");
  assert.strictEqual(pickFeatured([g("d", "post", 50, "Final"), g("a", "pre", 100, null)]).eventId, "a");
  console.log("PASS featured pick");

  // MUST-FAIL: mutate the half window to Q3+Q4, the check has to go red.
  let red = false;
  try { checks(res, [2, 3]); } catch (e) { red = true; console.log("RED (expected) with halfLines [2,3]:", e.message); }
  assert(red, "mutated check did not fail: the check cannot fail");
  console.log("PASS must-fail: mutated half window went red, original green");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });

function sha(s) { return s.sha256.slice(0, 16) + "..."; }
