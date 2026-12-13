import { NextResponse } from "next/server";
import { core } from "../../_lib/server/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// JSON-RPC proxy for the browser. The public devnet RPC 429s under load, so the browser never talks to it: every call lands here,
// is allowlisted, cached for a few seconds, coalesced with identical in-flight calls and forwarded through core's limiter (rpcPost).
const TTL: Record<string, number> = {
  getLatestBlockhash: 2000,
  getAccountInfo: 3000,
  getMultipleAccounts: 3000,
  getTokenAccountBalance: 3000,
  getBalance: 3000,
  getTokenAccountsByOwner: 3000,
  getSignatureStatuses: 1000,
  isBlockhashValid: 2000,
  getSignaturesForAddress: 5000,
  getTransaction: 5000,
  getSlot: 5000,
  getBlockHeight: 5000,
  getMinimumBalanceForRentExemption: 5000,
  getRecentPrioritizationFees: 5000,
  getFeeForMessage: 5000,
};
const WRITE = new Set(["sendTransaction", "simulateTransaction"]); // forwarded, never cached
const ACCOUNT_READS = new Set(["getAccountInfo", "getMultipleAccounts", "getTokenAccountBalance", "getBalance", "getTokenAccountsByOwner", "getSignatureStatuses"]);
const STALE_MAX = 60000; // on upstream failure a cached answer up to this old is served
const STALE_MAX_BLOCKHASH = 20000; // a blockhash lives ~60 s: never hand out one that is close to dead
const MAX_BODY = 256 * 1024;
const MAX_BATCH = 50;

type Hit = { at: number; res: any };
const G: any = globalThis as any;
const hits: Map<string, Hit> = (G.__sweatRpcCache ||= new Map());
const inflight: Map<string, Promise<any>> = (G.__sweatRpcInflight ||= new Map());

const rpcError = (id: any, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

async function upstream(method: string, params: any): Promise<{ res: any; ok: boolean }> {
  try {
    const { status, text } = await core().rpcPost(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
    let res: any;
    try {
      res = JSON.parse(text);
    } catch {
      return { res: rpcError(1, -32603, "upstream returned status " + status), ok: false };
    }
    const throttled = status === 429 || status >= 500 || (res.error && (res.error.code === -32005 || res.error.code === 429));
    return { res, ok: !throttled };
  } catch (e: any) {
    return { res: rpcError(1, -32603, "upstream unreachable: " + String((e && e.message) || e).slice(0, 80)), ok: false };
  }
}

async function one(req: any): Promise<any> {
  const id = req && req.id !== undefined ? req.id : null;
  const method = req && req.method;
  if (!req || typeof method !== "string" || req.jsonrpc !== "2.0" || (req.params !== undefined && !Array.isArray(req.params)))
    return rpcError(id, -32600, "invalid request");
  if (!(method in TTL) && !WRITE.has(method)) return rpcError(id, -32601, "method not allowed: " + method.slice(0, 40));
  const params = req.params || [];
  if (WRITE.has(method)) {
    const { res } = await upstream(method, params);
    if (method === "sendTransaction" && !res.error) for (const k of hits.keys()) if (ACCOUNT_READS.has(k.slice(0, k.indexOf("|")))) hits.delete(k);
    return { ...res, id };
  }
  const key = method + "|" + JSON.stringify(params);
  const now = Date.now();
  const hit = hits.get(key);
  if (hit && now - hit.at < TTL[method]) return { ...hit.res, id };
  let p = inflight.get(key);
  if (!p) {
    p = upstream(method, params)
      .then(({ res, ok }) => {
        if (ok && !res.error) {
          hits.set(key, { at: Date.now(), res });
          if (hits.size > 3000) for (const [k, v] of hits) if (Date.now() - v.at > STALE_MAX) hits.delete(k);
          return res;
        }
        const old = hits.get(key);
        const maxAge = method === "getLatestBlockhash" ? STALE_MAX_BLOCKHASH : STALE_MAX;
        if (old && Date.now() - old.at < maxAge) return old.res; // stale on upstream 429/5xx
        return res;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return { ...(await p), id };
}

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > MAX_BODY) return NextResponse.json(rpcError(null, -32600, "body too large"), { status: 413 });
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json(rpcError(null, -32700, "parse error"), { status: 400 });
  }
  const headers = { "cache-control": "no-store" };
  if (Array.isArray(body)) {
    if (!body.length || body.length > MAX_BATCH) return NextResponse.json(rpcError(null, -32600, "bad batch size"), { status: 400 });
    return NextResponse.json(await Promise.all(body.map(one)), { headers });
  }
  return NextResponse.json(await one(body), { headers });
}
