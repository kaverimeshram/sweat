import { ComputeBudgetProgram, PublicKey, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { PmAmmClient } from "@pm-amm/sdk";
import { USDC_MINT as USDC_MINT_STR } from "../env";

const USDC_MINT = new PublicKey(USDC_MINT_STR);

type Direction = "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc";

/**
 * What the program pays for this swap right now, by simulating it (exact chain clock and accrual state).
 * Returns raw micro units received, or null when the simulation cannot run (the caller falls back to the formula).
 */
export async function simulateOut(client: PmAmmClient, market: PublicKey, direction: Direction, amountIn: number, signer: PublicKey): Promise<number | null> {
  try {
    const conn = client.connection;
    const outMint = direction === "usdcToYes" ? client.yesMint(market) : direction === "usdcToNo" ? client.noMint(market) : USDC_MINT;
    const outAta = getAssociatedTokenAddressSync(outMint, signer);
    let before = 0;
    try { before = Number((await conn.getTokenAccountBalance(outAta)).value.amount); } catch { before = 0; }
    const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }));
    for (const mint of [USDC_MINT, client.yesMint(market), client.noMint(market)]) {
      tx.add(createAssociatedTokenAccountIdempotentInstruction(signer, getAssociatedTokenAddressSync(mint, signer), signer, mint));
    }
    tx.add(await client.ix.swap({ signer, market, direction, amountIn, minOutput: 1 }));
    tx.feePayer = signer;
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    const sim = await conn.simulateTransaction(tx, undefined, [outAta]);
    if (sim.value.err || !sim.value.accounts?.[0]) return null;
    const data = Uint8Array.from(atob(sim.value.accounts[0].data[0]), (c) => c.charCodeAt(0));
    const after = Number(new DataView(data.buffer).getBigUint64(64, true));
    return after - before;
  } catch {
    return null;
  }
}

const isSlippage = (e: unknown) => /SlippageExceeded|0x1777|below minimum/i.test(String((e as any)?.message || e) + JSON.stringify((e as any)?.logs || ""));

/**
 * Swap with a minOut taken from the program's own simulation (1% under it), falling back to the formula minOut.
 * One retry on slippage with a fresh simulation and 2% tolerance.
 */
export async function guardedSwap(client: PmAmmClient, market: PublicKey, direction: Direction, amountIn: number, formulaMinOut: number, signer: PublicKey): Promise<string> {
  const sim = await simulateOut(client, market, direction, amountIn, signer);
  const minOut = sim != null ? Math.max(1, Math.floor(sim * 0.99)) : formulaMinOut;
  try {
    return await client.send.swap(market, direction, amountIn, minOut);
  } catch (e) {
    if (!isSlippage(e)) throw e;
    const again = await simulateOut(client, market, direction, amountIn, signer);
    return client.send.swap(market, direction, amountIn, again != null ? Math.max(1, Math.floor(again * 0.98)) : Math.floor(formulaMinOut * 0.98));
  }
}
