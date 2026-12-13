// Keeper/e2e operations: create, reprice, resolve + receipt, claim.
const fs = require("fs");
const path = require("path");
const { ComputeBudgetProgram, Transaction, PublicKey } = require("@solana/web3.js");
const { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { estimateSwapOutput } = require("@pm-amm/sdk/math");
const { ROOT, USDC_MINT } = require("./config.cjs");
const H = require("./chain.cjs");

/** Binary-search the raw USDC amount so priceAfter lands within tol of fair. Returns {direction, amountMicro, priceAfter} or null if already close. */
function planReprice(account, fair, { capUsdc = 50, tol = 0.005, minGap = 0.03 } = {}) {
  const s = H.marketState(account);
  if (s.expired) return null;
  if (Math.abs(fair - s.price) <= minGap) return null;
  const up = fair > s.price;
  const side = up ? "yes" : "no";
  const target = up ? fair : 1 - fair; // priceAfter of the bought side's complement is symmetric: compare on YES price
  const priceAfter = (amt) => {
    const e = estimateSwapOutput(s.x, s.y, s.lEff, amt * 0.98, side);
    return e.priceAfter;
  };
  let lo = 0, hi = capUsdc * 1e6;
  const reaches = (amt) => (up ? priceAfter(amt) >= fair : priceAfter(amt) <= fair);
  if (!reaches(hi)) return { direction: up ? "usdcToYes" : "usdcToNo", amountMicro: hi, priceAfter: priceAfter(hi), capped: true };
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (reaches(mid)) hi = mid; else lo = mid;
    if (Math.abs(priceAfter(hi) - fair) <= tol) break;
  }
  const amountMicro = Math.max(1_000_000, Math.ceil(hi));
  return { direction: up ? "usdcToYes" : "usdcToNo", amountMicro, priceAfter: priceAfter(amountMicro), capped: false };
}

/**
 * Liquidity needed so a $10 buy of either side moves the price at most `target`. s = H.marketState(account).
 * A deposit scales reserves and L_eff together, and the pool is worth L_eff * phi(z), so the top-up is (k - 1) times that.
 * Returns null while the move is within `trigger`. The keeper re-reads the pool after each deposit, so a short top-up is followed by another.
 */
function planDeepen(s, { stakeMicro = 10e6, trigger = 0.018, target = 0.015 } = {}) {
  const move = (k) => Math.max(...["yes", "no"].map((side) => Math.abs(estimateSwapOutput(s.x * k, s.y * k, s.lEff * k, stakeMicro * 0.98, side).priceAfter - s.price)));
  const now = move(1);
  if (now <= trigger) return null;
  let lo = 1, hi = 2;
  while (move(hi) > target && hi < 4096) { lo = hi; hi *= 2; }
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (move(mid) > target) lo = mid; else hi = mid; }
  const valueUsdc = (s.price * s.x + (1 - s.price) * s.y) / 1e6;
  return { move: now, usdc: Math.ceil((hi - 1) * valueUsdc) };
}

/** Send one swap tx with an optional memo. Returns signature. */
async function swapWithMemo(client, marketPda, direction, amountMicro, minOut, memo) {
  const provider = client.requireProvider();
  const signer = provider.wallet.publicKey;
  const market = new PublicKey(marketPda);
  const ix = await client.ix.swap({ signer, market, direction, amountIn: amountMicro, minOutput: minOut, creatorAuthority: signer });
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1000000 }));
  for (const mint of [USDC_MINT, client.yesMint(market), client.noMint(market)]) {
    tx.add(createAssociatedTokenAccountIdempotentInstruction(signer, getAssociatedTokenAddressSync(mint, signer), signer, mint));
  }
  tx.add(ix);
  if (memo) tx.add(H.memoIx(memo, signer));
  return provider.sendAndConfirm(tx, []);
}

/** Move the pool price toward fair. Returns {sig, plan, before, after} or null when no move is needed. */
async function reprice(client, marketPda, fair, memo, opts) {
  const market = new PublicKey(marketPda);
  const acc = await client.fetchMarket(market);
  const plan = planReprice(acc, fair, opts);
  if (!plan) return null;
  const s = H.marketState(acc);
  const side = plan.direction === "usdcToYes" ? "yes" : "no";
  const e = estimateSwapOutput(s.x, s.y, s.lEff, plan.amountMicro * 0.98, side);
  let minOut = Math.floor(e.output * 0.99);
  try { minOut = Math.floor((await H.simulateSwap(client, marketPda, plan.direction, plan.amountMicro, client.requireProvider().wallet.publicKey)).out * 0.99); } catch { /* simulation unavailable: keep the accrual-aware formula bound */ }
  const sig = await swapWithMemo(client, marketPda, plan.direction, plan.amountMicro, minOut, memo);
  const after = H.marketState(await client.fetchMarket(market));
  return { sig, plan, before: s.price, after: after.price };
}

function writeReceipt(r, rawText) {
  const dir = path.join(ROOT, "receipts");
  fs.mkdirSync(dir, { recursive: true });
  // e2e proof markets reuse a finished game's event id: key their files by market so they never overwrite real receipts
  const base = r.e2e ? "e2e-" + r.eventId + "-" + r.kind + "-" + r.marketPda.slice(0, 6) : r.eventId + "-" + r.kind;
  r.file = base + ".json";
  fs.writeFileSync(path.join(dir, base + ".json"), rawText);
  fs.writeFileSync(path.join(dir, base + ".receipt.json"), JSON.stringify(r, null, 2));
  return base;
}

/** Resolve a market from an ESPN summary result and write the receipt. One tx: resolve ix + SPL Memo with the hash. */
async function resolveWithReceipt(client, { marketPda, marketId, meta, league, sum, side, score, source }) {
  const provider = client.requireProvider();
  const signer = provider.wallet.publicKey;
  const market = new PublicKey(marketPda);
  const memo = "sweat v1|event=" + meta.eventId + "|market=" + marketPda + "|side=" + side + "|score=" + score + "|sha256=" + sum.sha256;
  const ix = await client.ix.resolveMarket({ signer, market, side });
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }), ix, H.memoIx(memo, signer));
  const resolveSig = await provider.sendAndConfirm(tx, []);
  const receipt = {
    eventId: meta.eventId, league, kind: meta.kind, marketPda, marketId, question: meta.question, side, score,
    source, sha256: sum.sha256, resolveSig, memo, resolvedAt: new Date().toISOString(), claimers: 0, e2e: !!meta.e2e,
  };
  writeReceipt(receipt, sum.text);
  return receipt;
}

/** After resolution: claim the operator's own winning tokens, LP residuals, and withdraw seed liquidity. Returns the steps done. */
async function recycle(client, marketPda) {
  const provider = client.requireProvider();
  const owner = provider.wallet.publicKey;
  const market = new PublicKey(marketPda);
  const conn = client.connection;
  const acc = await client.fetchMarket(market);
  if (!acc.resolved) throw new Error("recycle: market not resolved");
  const steps = {};
  // At expiry the accrual releases all reserves to LPs as YES+NO; the winning side redeems 1:1 for USDC.
  const lp = await client.fetchLpPosition(market, owner);
  if (lp && !lp.shares.isZero()) {
    try { steps.claimLpResiduals = await client.send.claimLpResiduals(market); } catch (e) {
      if (!/NoResidualsToClaim|0x177b/.test((e.message || "") + JSON.stringify(e.logs || e.transactionLogs || ""))) throw e; // already claimed
      steps.claimLpResiduals = "already claimed";
    }
  }
  const winMint = acc.winningSide === 1 ? client.yesMint(market) : client.noMint(market);
  if ((await H.tokenBalance(conn, winMint, owner)) > 0) steps.claimWinnings = await client.send.claimWinnings(market);
  return steps;
}

module.exports = { planDeepen, planReprice, swapWithMemo, reprice, writeReceipt, resolveWithReceipt, recycle };
