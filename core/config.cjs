// Shared constants + loaders for keeper, scripts and the Next app (CommonJS).
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const ROOT = path.join(__dirname, "..");

function loadEnvFile() {
  for (const name of [".env.local", ".env"]) {
    const f = path.join(ROOT, name);
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadEnvFile();

const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const RPC = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
const FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

const SPORTS = { nba: "basketball/nba", nfl: "football/nfl", cfb: "football/college-football" };
// minutes after scheduled start: half checkpoint and regulation end (measured medians, SPEC section 2)
const OFFSETS_MIN = { nba: { half: 67, fin: 151 }, nfl: { half: 90, fin: 186 }, cfb: { half: 100, fin: 205 } };
const SIGMA = { nba: 14.7, nfl: 11.2, cfb: 13.3 };

function loadKeypair(file) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
}
function operatorKeypair() {
  const p = process.env.OPERATOR_KEYPAIR;
  if (!p) throw new Error("OPERATOR_KEYPAIR not set (path to the authority keypair file)");
  return loadKeypair(p);
}
// One place for upstream RPC access. The shared public devnet RPC 429s under load, so every call in this process (keeper,
// Next server routes, the /api/rpc proxy) goes through one concurrency limiter with backoff on 429.
// Order: SOLANA_RPC (keyed, primary), SOLANA_RPC_FALLBACKS (comma list), RPC_URLS, then the public devnet endpoint as the last resort.
// An endpoint that answers 429 or 5xx is benched for 15 s and the next one serves the call.
const ENDPOINTS = Array.from(new Set([
  process.env.SOLANA_RPC,
  ...(process.env.SOLANA_RPC_FALLBACKS || "").split(","),
  ...(process.env.RPC_URLS || "").split(","),
  RPC,
].map((s) => (s || "").trim()).filter(Boolean)));
const KEYED = !!process.env.SOLANA_RPC;
const MAX_PARALLEL = Number(process.env.RPC_MAX_PARALLEL || (KEYED ? 8 : 3));
const benched = new Map();
let active = 0;
const waiters = [];
const acquire = () => (active < MAX_PARALLEL ? (active++, Promise.resolve()) : new Promise((r) => waiters.push(r)));
const release = () => { const n = waiters.shift(); if (n) n(); else active--; };
async function rotatingFetch(_url, init, fetchFn) {
  await acquire();
  try {
    let last;
    // getProgramAccounts is not served on free keyed tiers: those calls prefer the public endpoint, everything else prefers the keyed one
    const order = typeof init.body === "string" && init.body.includes("getProgramAccounts") ? [...ENDPOINTS].reverse() : ENDPOINTS;
    for (let i = 0; i < 12; i++) {
      const live = order.filter((u) => (benched.get(u) || 0) < Date.now());
      const u = (live.length ? live : ENDPOINTS)[0];
      try {
        last = await fetchFn(u, init);
      } catch (e) {
        benched.set(u, Date.now() + 15000);
        if (i >= ENDPOINTS.length * 2) throw e;
        continue;
      }
      if (last.status !== 429 && last.status < 500) return last;
      if (ENDPOINTS.length > 1) benched.set(u, Date.now() + 15000);
      else await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
    return last;
  } finally { release(); }
}
/** Raw JSON-RPC POST (string body) through the limiter. Returns {status, text}. */
async function rpcPost(bodyText) {
  const r = await rotatingFetch(null, { method: "POST", headers: { "content-type": "application/json" }, body: bodyText }, fetch);
  return { status: r.status, text: await r.text() };
}
// confirmations subscribe over websocket: always the public devnet socket, because keyed HTTP providers do not serve signatureSubscribe
function connection() { return new Connection(ENDPOINTS[0], { commitment: "confirmed", wsEndpoint: process.env.SOLANA_WS || "wss://api.devnet.solana.com", fetch: (url, init) => rotatingFetch(url, init, fetch) }); }
function signingClient(kp, conn = connection()) {
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
}
function readClient(conn = connection()) {
  return PmAmmClient.readOnly(conn, PROGRAM_ID, USDC_MINT);
}

module.exports = { rpcPost, ROOT, PROGRAM_ID, USDC_MINT, RPC, FAUCET, MEMO_PROGRAM, SPORTS, OFFSETS_MIN, SIGMA, loadKeypair, operatorKeypair, connection, signingClient, readClient };
