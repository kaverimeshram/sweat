// Scheduler: create Winner + Half markets for games starting soon, seeded from the live DraftKings line (or ESPN BPI).
const fs = require("fs");
const path = require("path");
const C = require("../core/config.cjs");
const H = require("../core/chain.cjs");
const E = require("../core/espn.cjs");
const M = require("../core/model.cjs");

const HEADLINE_RE = /championship|nba cup|sunday night|monday night|thursday night|thanksgiving|army|navy/i;
let catalogueHeadlines = new Set();
try {
  const cat = JSON.parse(fs.readFileSync(path.join(C.ROOT, "catalogue.json"), "utf8"));
  catalogueHeadlines = new Set(cat.markets.filter((m) => m.headline).map((m) => m.id));
} catch {}

const etDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d).replace(/-/g, "");
const etDays = (offsets = [0, 1]) => offsets.map((o) => etDate(new Date(Date.now() + o * 86400000)));

/** All upcoming/live games across leagues for today and tomorrow (ET). */
async function loadGames(offsets = [0, 1]) {
  const out = [];
  for (const lg of Object.keys(C.SPORTS)) {
    for (const d of etDays(offsets)) {
      try { out.push(...(await E.scoreboard(lg, d))); } catch (e) { console.error("scoreboard", lg, d, e.message); }
    }
  }
  const seen = new Set();
  return out.filter((g) => (seen.has(g.eventId) ? false : seen.add(g.eventId)));
}

const isHeadline = (g) => catalogueHeadlines.has(g.eventId) || HEADLINE_RE.test(g.note || "");

/** Seed probability (home win) for a game: DraftKings devig, else ESPN BPI, else null (never invented). */
async function seedProbability(g) {
  const sum = await E.summary(g.league, g.eventId);
  const pc = E.pickcenter(sum.json);
  if (pc && pc.homeMl != null && pc.awayMl != null) return { p: M.devig(pc.homeMl, pc.awayMl), src: "draftkings " + pc.homeMl + "/" + pc.awayMl };
  const bpi = E.bpiHomeWin(sum.json);
  if (bpi != null) return { p: bpi, src: "espn bpi" };
  return null;
}

/** Create the missing markets for one game. Returns [{kind, marketPda, ...}] */
async function createForGame(client, g, deposits, only = new Set(["winner", "half"]), canAfford = async () => true) {
  const sp = await seedProbability(g);
  if (!sp) return { skipped: "no line or BPI for " + g.eventId };
  const o = C.OFFSETS_MIN[g.league];
  const now = H.nowSecs();
  const created = [];
  for (const kind of ["winner", "half"]) {
    if (!only.has(kind)) continue;
    const p = kind === "winner" ? sp.p : M.halfFromWin(sp.p);
    const endTs = g.startTs + (kind === "winner" ? o.fin : o.half) * 60;
    if (endTs - now < 600) continue; // too late to be a market
    if (!(await canAfford())) { created.push({ stopped: "operator SOL at reserve" }); break; }
    const name = H.marketName(kind, g.home.abbr, g.away.abbr, g.eventId);
    const dep = kind === "winner" ? deposits.winner : deposits.half;
    const r = await client.send.createMarket({ name, durationSecs: endTs - now, initialPriceBps: M.toSeedBps(p), depositUsdc: dep });
    created.push({ kind, name, marketPda: r.marketPda, marketId: r.marketId, seedBps: M.toSeedBps(p), endTs, signature: r.signature, src: sp.src });
  }
  return { created };
}

module.exports = { loadGames, createForGame, isHeadline, etDays, seedProbabilityFor: seedProbability };
