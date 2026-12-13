export const AUTHORITY = process.env.NEXT_PUBLIC_AUTHORITY || "E1DFNaf9FutV6goqF95MckgLxQqwUbPsj5PziVvzK8Gd";
// the authority, the builders' devnet test wallets, and anything listed in NEXT_PUBLIC_TEAM_WALLETS are never counted as players
const BUILDER_TEST_WALLETS = ["F3rprDWaiSohXoGSjKfppf9kJHZaQMeMNuKzQmQKBY2x"];
export const TEAM_WALLETS: string[] = Array.from(
  new Set([AUTHORITY, ...BUILDER_TEST_WALLETS, ...(process.env.NEXT_PUBLIC_TEAM_WALLETS || "").split(",").map((s) => s.trim()).filter(Boolean)]),
);
// The browser never talks to the public devnet RPC: it goes through the same-origin /api/rpc proxy (allowlist, cache, limiter).
// The placeholder origin only exists so server-side rendering can construct a Connection; no call is made there.
export const browserRpc = () => (typeof window !== "undefined" ? window.location.origin : "http://localhost") + "/api/rpc";
export const PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const USDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const SOLSCAN_TX = (sig: string) => "https://solscan.io/tx/" + sig + "?cluster=devnet";
export const SOLSCAN_ACCOUNT = (a: string) => "https://solscan.io/account/" + a + "?cluster=devnet";
export const RULES_WINNER =
  "Winner: YES if the home team is marked winner by ESPN at STATUS_FINAL (overtime counts).";
export const RULES_HALF = "Half: YES if home leads after the first two periods, tie = NO.";
export const RULES_COMMON =
  "Two reads 30 s apart must agree; the raw ESPN JSON and its sha256 go on chain in an SPL Memo with the resolve tx.";
export const KEEPER_URL = process.env.KEEPER_URL || "http://127.0.0.1:8787";
