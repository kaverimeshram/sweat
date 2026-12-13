// Chain helpers: market naming, live price, discovery by authority, memo, faucet.
const { PublicKey, Transaction, TransactionInstruction } = require("@solana/web3.js");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput, phi, capitalPhi, phiInv } = require("@pm-amm/sdk/math");
const { MEMO_PROGRAM, USDC_MINT, FAUCET } = require("./config.cjs");

/** Market name carries the ESPN event id so the chain is the registry: "<question> #<eventId>" (<= 64 bytes). */
const WIN_Q = (home, away) => home + " beats " + away + "?";
const HALF_Q = (home, away) => home + " leads " + away + " at half?";
function marketName(kind, home, away, eventId) {
  const q = kind === "half" ? HALF_Q(home, away) : WIN_Q(home, away);
  const name = q + " #" + eventId;
  if (Buffer.byteLength(name) > 64) throw new Error("market name over 64 bytes: " + name);
  return name;
}
function parseName(bytes) {
  const raw = Buffer.from(bytes).toString("utf8").replace(/\0+$/, "");
  const m = raw.match(/^(.*?)\s*#(\d{6,12})$/);
  if (!m) return null;
  const q = m[1];
  const kind = / at half\?$/.test(q) ? "half" : "winner";
  const e2e = /^E2E /.test(q);
  return { question: q.replace(/^E2E /, ""), kind, eventId: m[2], e2e, raw };
}

function nowSecs() { return Math.floor(Date.now() / 1000); }

/** Live state of a decoded market account at time t (secs). */
function marketState(m, t = nowSecs()) {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const x0 = i80f48ToNumber(m.reserveYes), y0 = i80f48ToNumber(m.reserveNo);
  const last = m.lastAccrualTs.toNumber();
  // Stored reserves are as of lastAccrualTs. The program accrues at constant price, so the price is
  // read at the accrual time's L_eff and the reserves are rescaled to the current L_eff.
  const price = priceFromReserves(x0, y0, lZero * Math.sqrt(Math.max(endTs - last, 1)));
  const lEff = lZero * Math.sqrt(Math.max(endTs - t, 1));
  let x = x0, y = y0;
  if (t > last && !m.resolved) {
    const p = Math.min(Math.max(price, 1e-6), 1 - 1e-6);
    const u = phiInv(p);
    const base = u * capitalPhi(u) + phi(u);
    x = lEff * (base - u);
    y = lEff * base;
  }
  const expired = t >= endTs;
  return { x, y, lEff, price, endTs, expired, resolved: m.resolved, winningSide: m.winningSide };
}

/** All markets created by authority (chain is the registry): [{pda, account, id, meta}] */
async function listAuthorityMarkets(client, authority) {
  let rows;
  for (let i = 0; ; i++) {
    try {
      rows = await client.program.account.market.all([
        { dataSize: 443 },
        { memcmp: { offset: 8, bytes: new PublicKey(authority).toBase58() } },
      ]);
      break;
    } catch (e) { // public RPC rate limit: back off and retry
      if (i >= 6 || !/429|rate limit|Too Many/i.test(String(e.message))) throw e;
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  return rows
    .map((r) => ({ pda: r.publicKey, account: r.account, marketId: Number(r.account.marketId), meta: parseName(r.account.name) }))
    .filter((r) => r.meta);
}

function memoIx(text, signer) {
  return new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });
}
async function sendMemo(client, text) {
  const p = client.requireProvider();
  return p.sendAndConfirm(new Transaction().add(memoIx(text, p.wallet.publicKey)), []);
}

const noAccount = (e) => /could not find account|Invalid param: could not find/i.test(String(e && e.message)); // missing ATA = zero balance; any other error (rate limit) propagates
async function tokenBalance(conn, mint, owner) {
  try { return Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, new PublicKey(owner)))).value.amount); } catch (e) { if (noAccount(e)) return 0; throw e; }
}
async function usdcBalance(conn, owner) { return (await tokenBalance(conn, USDC_MINT, owner)) / 1e6; }
/** Faucet claim. role "builder" drips SOL for rent, "player" drips a little SOL. */
async function claimFaucet(conn, wallet, role) {
  const r = await fetch(FAUCET, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: wallet.toBase58 ? wallet.toBase58() : String(wallet), role }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("faucet " + r.status + " " + (body.error || ""));
  await conn.confirmTransaction(body.signature, "confirmed");
  return body;
}

/** Quote a buy of amountMicro raw USDC on a decoded market: tokens out + price after (fee-aware on 98%). */
function quoteBuy(m, side, amountMicro, t = nowSecs()) {
  const s = marketState(m, t);
  const e = estimateSwapOutput(s.x, s.y, s.lEff, amountMicro * 0.98, side);
  return { output: e.output, priceAfter: e.priceAfter, minOut: Math.floor(e.output * 0.99), priceBefore: s.price };
}

/**
 * Ask the program itself what a swap pays: simulate it with minOutput 1 and diff the signer's output token account.
 * Exact for the current chain clock and accrual state, so it is the reference for minOut (client formulas drift on stale markets).
 */
async function simulateSwap(client, marketPda, direction, amountIn, signer) {
  const { ComputeBudgetProgram } = require("@solana/web3.js");
  const { createAssociatedTokenAccountIdempotentInstruction } = require("@solana/spl-token");
  const conn = client.connection;
  const market = new PublicKey(marketPda);
  const outMint = direction === "usdcToYes" ? client.yesMint(market) : direction === "usdcToNo" ? client.noMint(market) : USDC_MINT;
  const outAta = getAssociatedTokenAddressSync(outMint, signer);
  const before = await tokenBalance(conn, outMint, signer);
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1000000 }));
  for (const mint of [USDC_MINT, client.yesMint(market), client.noMint(market)]) tx.add(createAssociatedTokenAccountIdempotentInstruction(signer, getAssociatedTokenAddressSync(mint, signer), signer, mint));
  tx.add(await client.ix.swap({ signer, market, direction, amountIn, minOutput: 1 }));
  tx.feePayer = signer;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  const sim = await conn.simulateTransaction(tx, undefined, [outAta]);
  if (sim.value.err) throw new Error("swap simulation failed: " + JSON.stringify(sim.value.err) + " " + (sim.value.logs || []).slice(-3).join(" | "));
  const data = Buffer.from(sim.value.accounts[0].data[0], "base64");
  const after = Number(data.readBigUInt64LE(64));
  return { out: after - before, outAta };
}

module.exports = { simulateSwap, marketName, parseName, marketState, listAuthorityMarkets, memoIx, sendMemo, usdcBalance, tokenBalance, claimFaucet, quoteBuy, nowSecs };
