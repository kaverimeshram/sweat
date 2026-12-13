// Pricing model: devig, seeds, fair value. Pure functions, no IO.
const { capitalPhi, phiInv } = require("@pm-amm/sdk/math");
const { SIGMA } = require("./config.cjs");

const mlToImplied = (ml) => (ml > 0 ? 100 / (ml + 100) : -ml / (-ml + 100));
/** Devigged home win probability from two American moneylines. */
function devig(homeMl, awayMl) {
  const ih = mlToImplied(homeMl), ia = mlToImplied(awayMl);
  return ih / (ih + ia);
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Half-time lead probability from the full-game probability: Brownian score difference, z halves by sqrt(2). */
const halfFromWin = (p) => capitalPhi(phiInv(p) / Math.SQRT2);
/** probability -> on-chain seed bps: clamp 100..9900, round to 100. */
const toSeedBps = (p) => clamp(Math.round((p * 10000) / 100) * 100, 100, 9900);

/**
 * Fallback fair value for the home side when ESPN has no win-probability rows.
 * m: home margin now. mu: pregame expected home margin over the whole horizon.
 * f: fraction of the horizon left (0..1). sigma: full-horizon score dispersion.
 */
function fairFromScore(m, mu, f, sigma) {
  if (f <= 0) return m > 0 ? 1 : m < 0 ? 0 : 0.5;
  return capitalPhi((m + mu * f) / (sigma * Math.sqrt(f)));
}
/** Expected home margin implied by pregame home win prob p and sigma (inverse of the model). */
const muFromWin = (p, league) => phiInv(p) * SIGMA[league];

module.exports = { mlToImplied, devig, halfFromWin, toSeedBps, clamp, fairFromScore, muFromWin };
