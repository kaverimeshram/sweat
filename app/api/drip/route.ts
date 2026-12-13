import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { core } from "../../_lib/server/core";
import { blobDel, blobGetJson, blobPutJson } from "../../_lib/server/pointer";
import { USDC_MINT } from "../../_lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A fresh visitor's wallet is funded here, from a dedicated devnet sponsor keypair (SPONSOR_SECRET, base64), with no dependency on any
// external faucet or on the keeper: 50 mUSDC to trade with and 0.01 SOL for fees, in one transaction.
const USDC_DRIP = Number(process.env.DRIP_MUSDC || 30);
const SOL_DRIP = 0.01;
const SOL_RESERVE = 0.02;
const PER_IP_HOUR = Number(process.env.DRIP_IP_PER_HOUR || 25); // a watch party shares one network
const PER_DAY = Number(process.env.DRIP_PER_DAY || 300);

const G: any = globalThis as any;
const inflight: Map<string, Promise<Response>> = (G.__sweatDripInflight ||= new Map());
let conn: Connection | null = G.__sweatDripConn || null;
function connection() {
  if (conn) return conn;
  const cfg = core();
  conn = G.__sweatDripConn = new Connection(cfg.RPC, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: async (_u: any, init: any) => {
      const r = await cfg.rpcPost(String(init.body));
      return new Response(r.text, { status: r.status, headers: { "content-type": "application/json" } });
    },
  });
  return conn;
}
const sponsor = () => {
  const s = process.env.SPONSOR_SECRET;
  if (!s) return null;
  return Keypair.fromSecretKey(Uint8Array.from(Buffer.from(s, "base64")));
};
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

async function serve(pk: PublicKey, ip: string): Promise<Response> {
  const kp = sponsor();
  if (!kp) return json({ error: "drip paused" }, 503);
  const c = connection();
  const mint = new PublicKey(USDC_MINT);
  const wallet = pk.toBase58();
  // already funded on chain: nothing to send
  const dest = getAssociatedTokenAddressSync(mint, pk);
  const [lamports, have] = await Promise.all([
    c.getBalance(pk),
    c.getTokenAccountBalance(dest).then((b) => Number(b.value.uiAmount || 0)).catch(() => 0),
  ]);
  if (lamports >= 5_000_000 && have >= 1) return json({ ok: true, skipped: "funded", lamports, usdc: have });
  // per-wallet cap: one top-up per wallet
  if (await blobGetJson("sweat/drip/w-" + wallet)) return json({ error: "already topped up" }, 429);
  const hour = Math.floor(Date.now() / 3600e3), day = Math.floor(Date.now() / 86400e3);
  const ipKey = "sweat/drip/ip-" + createHash("sha256").update(ip).digest("hex").slice(0, 16) + "-" + hour;
  const dayKey = "sweat/drip/day-" + day;
  const [ipN, dayN] = await Promise.all([blobGetJson<{ n: number }>(ipKey), blobGetJson<{ n: number }>(dayKey)]);
  if ((ipN?.n || 0) >= PER_IP_HOUR) return json({ error: "too many top-ups from this network, try again later" }, 429);
  if ((dayN?.n || 0) >= PER_DAY) return json({ error: "daily drip limit reached" }, 429);
  const [sol, sponsorUsdc] = await Promise.all([
    c.getBalance(kp.publicKey),
    c.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, kp.publicKey)).then((b) => Number(b.value.uiAmount || 0)).catch(() => 0),
  ]);
  if (sol / 1e9 < SOL_RESERVE + SOL_DRIP || sponsorUsdc < USDC_DRIP) return json({ error: "drip paused" }, 503);
  await blobPutJson("sweat/drip/w-" + wallet, { at: new Date().toISOString() }); // reserve before sending: a retry cannot pay twice
  try {
    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, dest, pk, mint),
      createTransferInstruction(getAssociatedTokenAddressSync(mint, kp.publicKey), dest, kp.publicKey, USDC_DRIP * 1e6),
      SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: pk, lamports: Math.round(SOL_DRIP * 1e9) }),
    );
    tx.feePayer = kp.publicKey;
    const bh = await c.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash;
    tx.sign(kp);
    const signature = await c.sendRawTransaction(tx.serialize(), { skipPreflight: false });
    const deadline = Date.now() + 40000;
    for (;;) {
      const st = (await c.getSignatureStatuses([signature])).value[0];
      if (st && st.err) throw new Error("transfer failed on chain");
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) break;
      if (Date.now() > deadline) return json({ error: "top-up still being sent, check your balance in a moment", signature }, 202);
      await new Promise((r) => setTimeout(r, 800));
    }
    await Promise.all([blobPutJson(ipKey, { n: (ipN?.n || 0) + 1 }), blobPutJson(dayKey, { n: (dayN?.n || 0) + 1 })]);
    return json({ ok: true, signature, usdc: USDC_DRIP, lamports: Math.round(SOL_DRIP * 1e9) });
  } catch (e: any) {
    await blobDel("sweat/drip/w-" + wallet); // nothing was paid: release the reservation
    return json({ error: "drip unavailable: " + String((e && e.message) || e).slice(0, 80) }, 503);
  }
}

export async function POST(req: Request) {
  let wallet = "";
  try {
    wallet = String((await req.json()).wallet || "");
  } catch {}
  let pk: PublicKey;
  try {
    pk = new PublicKey(wallet);
  } catch {
    return json({ error: "bad wallet" }, 400);
  }
  const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
  const key = pk.toBase58();
  let p = inflight.get(key);
  if (!p) {
    p = serve(pk, ip).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return (await p).clone();
}
