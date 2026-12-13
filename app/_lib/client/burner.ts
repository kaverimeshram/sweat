// Burner wallet kit for pm-AMM devnet apps (adapted from the pm-AMM burner-wallet example).
// The key lives in localStorage and signs without popups.
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { FAUCET_URL, PROGRAM_ID, USDC_MINT } from "../env";

const KEY = "sweat-burner";
export const programId = new PublicKey(PROGRAM_ID);
export const usdcMint = new PublicKey(USDC_MINT);

export function loadOrCreateBurner(): Keypair {
  const saved = localStorage.getItem(KEY);
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      /* replaced below */
    }
  }
  const kp = Keypair.generate();
  localStorage.setItem(KEY, bs58.encode(kp.secretKey));
  return kp;
}
export const exportBurner = () => localStorage.getItem(KEY);
export function importBurner(secret: string): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secret.trim()));
  localStorage.setItem(KEY, bs58.encode(kp.secretKey));
  return kp;
}

export interface Balances {
  sol: number;
  usdc: number;
}
export async function getBalances(conn: Connection, owner: PublicKey): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(usdcMint, owner);
  const [lamports, usdc] = await Promise.all([
    conn.getBalance(owner),
    conn.getTokenAccountBalance(ata).then((b) => Number(b.value.uiAmount ?? 0)).catch((e) => {
      // a missing token account is a real zero; anything else (rate limit, network) must not read as an empty wallet
      if (/could not find account|Invalid param/i.test(String(e && e.message))) return 0;
      throw e;
    }),
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc };
}

export type FundResult = { funded: true; signature: string; usdc: number } | { funded: false; reason: string; retryAfterSecs?: number };

export async function fundWallet(conn: Connection, owner: PublicKey): Promise<FundResult> {
  try {
    const res = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { funded: false, reason: body.error ?? "faucet " + res.status, retryAfterSecs: Number(res.headers.get("Retry-After")) || undefined };
    await conn.confirmTransaction(body.signature, "confirmed").catch(() => {});
    return { funded: true, signature: body.signature, usdc: body.amount };
  } catch (e) {
    return { funded: false, reason: "faucet unreachable" };
  }
}

export function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else (tx as Transaction).partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs.map(sign),
  };
}

/** A pm-AMM client that signs with whichever wallet object is given (burner keypair wallet or wallet-adapter wallet). */
export function clientFor(conn: Connection, wallet: any): PmAmmClient {
  const provider = new AnchorProvider(conn, wallet, { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, programId, usdcMint);
}
