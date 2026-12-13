// Shared pm-AMM maths for the browser and the server (pure, no Node APIs).
import { priceFromReserves, estimateSwapOutput, phi, capitalPhi, phiInv } from "@pm-amm/sdk/math";
import type { GameView, MarketView } from "./types";

export const FEE = 0.02;

export const nowSecs = () => Date.now() / 1000;

export function lEffAt(m: MarketView, t: number) {
  return m.lZero * Math.sqrt(Math.max(m.endTs - t, 1));
}

function gCurve(z: number) {
  return z * capitalPhi(z) + phi(z);
}

const clampP = (p: number) => Math.min(0.9999, Math.max(0.0001, p));

/**
 * The program accrues before every swap (accrual.rs): the price stays constant while L_eff shrinks, so the
 * stored reserves are on the curve of L_eff at lastAccrualTs and the pool price is Phi((y - x) / L_eff(lastAccrualTs)).
 * Reserves at time t are the same price on the curve of L_eff(t). Swap quotes must start from those reserves.
 */
export function accrued(m: MarketView, t: number) {
  const last = m.lastAccrualTs || m.startTs;
  const lOld = m.lZero * Math.sqrt(Math.max(m.endTs - last, 1));
  const P = clampP(priceFromReserves(m.x, m.y, lOld));
  if (t <= last) return { x: m.x, y: m.y, L: lOld, P };
  const L = lEffAt(m, t);
  const u = phiInv(P);
  const y = L * gCurve(u);
  return { x: y - L * u, y, L, P };
}

/** Live YES (home) price: constant between trades, moved only by swaps (users and keeper reprices). */
export function marketPrice(m: MarketView, t: number): number {
  if (m.resolved) return m.winningSide === 1 ? 1 : 0;
  const last = m.lastAccrualTs || m.startTs;
  return clampP(priceFromReserves(m.x, m.y, m.lZero * Math.sqrt(Math.max(m.endTs - last, 1))));
}

export type Lock = null | { why: "settled" | "closed" | "decided"; text: string };

export function tradeLock(g: GameView, m: MarketView, t: number, price: number): Lock {
  if (m.resolved) return { why: "settled", text: "Settled" };
  if (t >= m.endTs) return { why: "closed", text: "Closed, settling" };
  // Lock only when ESPN says the market's question is decided (final whistle). A price near 0 or 1 never locks trading.
  if (g.state === "post") return { why: "decided", text: "Decided, settling" };
  return null;
}

/** Buy quote: raw micro USDC in, fee taken off the USDC leg first (SPEC section 4). */
export function quoteBuy(m: MarketView, side: "yes" | "no", amountMicro: number, t: number) {
  const s = accrued(m, t);
  const e = estimateSwapOutput(s.x, s.y, s.L, amountMicro * (1 - FEE), side);
  const priceBefore = s.P;
  return {
    tokens: e.output,
    minOut: Math.floor(e.output * 0.99),
    priceAfterYes: e.priceAfter,
    priceBefore,
    avgPrice: e.output > 0 ? amountMicro / e.output : 0,
    impact: e.priceImpact,
  };
}

/**
 * Cash-out quote for selling `tokens` raw micro tokens of one side back to USDC.
 * Inverse of estimateSwapOutput: from (x0,y0) a sell of a YES for u USDC lands on
 * (x0 + a - u, y0 - u), which must sit on the pm-AMM curve y = L (z Phi(z) + phi(z)), z = (y-x)/L.
 * NO is the mirror: (x0 - u, y0 + a - u). Bisection on u; fee comes off the USDC leg.
 */
export function quoteSell(m: MarketView, side: "yes" | "no", tokens: number, t: number) {
  if (tokens <= 0) return { gross: 0, net: 0, minOut: 0, priceAfterYes: marketPrice(m, t) };
  const s = accrued(m, t);
  const L = s.L;
  const resid = (u: number) => {
    const x1 = side === "yes" ? s.x + tokens - u : s.x - u;
    const y1 = side === "yes" ? s.y - u : s.y + tokens - u;
    const z = (y1 - x1) / L;
    return y1 - L * gCurve(z);
  };
  let lo = 0;
  let hi = tokens;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (resid(mid) > 0) lo = mid;
    else hi = mid;
  }
  const gross = (lo + hi) / 2;
  const x1 = side === "yes" ? s.x + tokens - gross : s.x - gross;
  const y1 = side === "yes" ? s.y - gross : s.y + tokens - gross;
  const net = gross * (1 - FEE);
  return { gross, net, minOut: Math.floor(net * 0.99), priceAfterYes: priceFromReserves(x1, y1, L) };
}

/** Settled winning shares still in the wallet (claiming burns them), each paying 1 mUSDC. */
export function unclaimed(markets: MarketView[], holdings: Map<string, number>) {
  let count = 0, raw = 0;
  for (const m of markets) {
    if (!m.resolved || m.e2e) continue;
    const held = holdings.get(m.winningSide === 1 ? m.yesMint : m.noMint) || 0;
    if (held > 0) { count++; raw += held; }
  }
  return { count, usdc: raw / 1e6 };
}

export function teamForSide(g: GameView, side: "yes" | "no") {
  return side === "yes" ? g.home : g.away;
}

/** Price of the side's token (YES = home). */
export const sidePrice = (yesPrice: number, side: "yes" | "no") => (side === "yes" ? yesPrice : 1 - yesPrice);
