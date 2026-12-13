import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import { del, get, put } from "@vercel/blob";

// The keeper runs on a laptop behind a tunnel whose hostname can change. The only durable fact the deployment needs is
// "where is the keeper right now": a tiny blob the keeper rewrites when (and only when) its tunnel URL changes.
// Writes are rare (Blob operations are metered), reads are cached for minutes, and a failed keeper call forces one re-read.
const PATH = "sweat/keeper-url.json";
const G: any = globalThis as any;
const S: { url: string | null; at: number; forcedAt: number } = (G.__sweatPtr ||= { url: null, at: 0, forcedAt: 0 });
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/;

let access: "private" | "public" | null = G.__sweatBlobAccess || null;
async function withAccess<T>(fn: (a: "private" | "public") => Promise<T>): Promise<T> {
  let last: any;
  for (const a of access ? [access, access === "private" ? "public" : "private"] as const : (["private", "public"] as const)) { // the cached mode is tried first, the other one second: a read that found nothing proves neither
    try {
      const r = await fn(a);
      access = G.__sweatBlobAccess = a;
      return r;
    } catch (e: any) {
      last = e;
      if (!/access|private|public/i.test(String(e && e.message))) throw e;
    }
  }
  throw last;
}

async function readPointer(): Promise<string | null> {
  const r = await withAccess(async (a) => {
    try { return await get(PATH, { access: a, useCache: false }); } catch { return get(PATH, { access: a }); } // origin read is stricter; the cached read is at most a minute old
  });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const j = JSON.parse(await new Response(r.stream).text());
  return typeof j.url === "string" ? j.url : null;
}

/** Base URL of the keeper HTTP server. Local dev: KEEPER_URL as given. Deployed: the registered pointer, falling back to KEEPER_URL. */
export async function keeperBase(forceFresh = false): Promise<string> {
  const env = (process.env.KEEPER_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
  if (LOCAL.test(env) || !process.env.BLOB_READ_WRITE_TOKEN) return env;
  const now = Date.now();
  const stale = !S.url || now - S.at > 10 * 60e3;
  const force = forceFresh && now - S.forcedAt > 20e3;
  if (stale || force) {
    if (force) S.forcedAt = now;
    try {
      const u = await readPointer();
      if (u) { S.url = u.replace(/\/$/, ""); S.at = now; }
    } catch { /* keep the last known URL */ }
  }
  return S.url || env;
}

/** Small JSON documents in Blob (drip ledger, stats snapshot). Null when absent. */
export async function blobGetJson<T = any>(path: string): Promise<T | null> {
  try {
    const r = await withAccess((a) => get(path, { access: a, useCache: false }));
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  } catch {
    return null;
  }
}
export async function blobPutJson(path: string, value: unknown) {
  await withAccess((a) => put(path, JSON.stringify(value), { access: a, allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" }));
}
export async function blobDel(path: string) {
  try {
    const r = await withAccess((a) => get(path, { access: a, useCache: false }));
    if (r && r.blob && r.blob.url) await del(r.blob.url);
  } catch { /* already gone */ }
}

export async function registerKeeperUrl(url: string) {
  const body = JSON.stringify({ url, at: new Date().toISOString() });
  await withAccess((a) => put(PATH, body, { access: a, allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" }));
  S.url = url.replace(/\/$/, "");
  S.at = Date.now();
}

// Requests between the app and the keeper are signed with a shared secret (INGEST_SECRET): HMAC over timestamp, method, path and body hash.
export function sign(secret: string, ts: string, method: string, pathAndQuery: string, body: string) {
  return createHmac("sha256", secret).update(ts + "." + method + "." + pathAndQuery + "." + createHash("sha256").update(body).digest("hex")).digest("hex");
}
export function verify(secret: string, ts: string, sig: string, method: string, pathAndQuery: string, body: string) {
  if (!secret || !ts || !sig || Math.abs(Date.now() - Number(ts)) > 300e3) return false;
  const a = Buffer.from(sign(secret, ts, method, pathAndQuery, body)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
