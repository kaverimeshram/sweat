// ESPN public API reads and settlement parsing. Keyless.
const crypto = require("crypto");
const { SPORTS } = require("./config.cjs");

const BASE = "https://site.api.espn.com/apis/site/v2/sports";

async function getJson(url) {
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error("ESPN " + r.status + " " + url);
  const text = await r.text();
  return { json: JSON.parse(text), text };
}

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, "");

/** Scoreboard for a league and yyyymmdd (UTC-keyed by ESPN, which uses US Eastern days). */
async function scoreboard(league, dateYmd) {
  const extra = league === "cfb" ? "&groups=80" : "";
  const { json } = await getJson(BASE + "/" + SPORTS[league] + "/scoreboard?dates=" + dateYmd + extra);
  return (json.events || []).map((e) => normalizeEvent(league, e));
}

function normalizeEvent(league, e) {
  const comp = e.competitions[0];
  const side = (ha) => {
    const c = comp.competitors.find((x) => x.homeAway === ha);
    return {
      abbr: c.team.abbreviation,
      name: c.team.displayName || c.team.shortDisplayName,
      logo: c.team.logo || null,
      color: c.team.color || null,
      score: Number(c.score || 0),
      winner: c.winner === true,
      linescores: (c.linescores || []).map((l) => Number(l.value != null ? l.value : l.displayValue)),
    };
  };
  const st = e.status || comp.status;
  return {
    eventId: e.id,
    league,
    startTs: Math.floor(new Date(e.date).getTime() / 1000),
    state: st.type.state, // pre | in | post
    statusName: st.type.name,
    period: st.period || 0,
    displayClock: st.displayClock || "",
    detail: st.type.shortDetail || st.type.detail || "",
    note: (comp.notes && comp.notes[0] && comp.notes[0].headline) || null,
    home: side("home"),
    away: side("away"),
  };
}

/** Summary: win probability rows, DraftKings moneylines, spread, raw text for hashing. */
async function summary(league, eventId) {
  const { json, text } = await getJson(BASE + "/" + SPORTS[league] + "/summary?event=" + eventId);
  return { json, text, sha256: crypto.createHash("sha256").update(text).digest("hex") };
}

function pickcenter(sum) {
  const p = sum.pickcenter && sum.pickcenter[0];
  if (!p) return null;
  const home = p.homeTeamOdds && p.homeTeamOdds.moneyLine;
  const away = p.awayTeamOdds && p.awayTeamOdds.moneyLine;
  return { homeMl: home == null ? null : Number(home), awayMl: away == null ? null : Number(away), spread: p.spread == null ? null : Number(p.spread), details: p.details || null };
}
const bpiHomeWin = (sum) => {
  const g = sum.predictor && sum.predictor.homeTeam && sum.predictor.homeTeam.gameProjection;
  return g == null ? null : Number(g) / 100;
};
const lastHomeWp = (sum) => {
  const w = sum.winprobability;
  return w && w.length ? { p: Number(w[w.length - 1].homeWinPercentage), playId: w[w.length - 1].playId, n: w.length } : null;
};

/** Settlement from the summary JSON (header.competitions[0]): authoritative final state and linescores. */
function readResult(sum) {
  const comp = sum.header.competitions[0];
  const st = comp.status.type;
  const side = (ha) => {
    const c = comp.competitors.find((x) => x.homeAway === ha);
    return { abbr: c.team.abbreviation, score: Number(c.score), winner: c.winner === true, linescores: (c.linescores || []).map((l) => Number(l.displayValue)) };
  };
  return { statusName: st.name, state: st.state, completed: st.completed === true, home: side("home"), away: side("away") };
}

/** Winner market: decided once STATUS_FINAL. Returns {decided, side} */
function settleWinner(res) {
  if (res.statusName !== "STATUS_FINAL") return { decided: false };
  const side = res.home.winner ? "yes" : res.away.winner ? "no" : null;
  if (!side) return { decided: false };
  return { decided: true, side, score: res.home.score + "-" + res.away.score };
}

/** Half market: home leads after the first two periods. Tie = NO. Needs both periods recorded and the game past halftime. */
function settleHalf(res, lines = [0, 1]) {
  const h = res.home.linescores, a = res.away.linescores;
  const periodsDone = Math.min(h.length, a.length);
  const past = res.statusName === "STATUS_FINAL" || res.statusName === "STATUS_HALFTIME" || periodsDone >= 3;
  if (!past || periodsDone < 2) return { decided: false };
  const hs = lines.reduce((s, i) => s + h[i], 0), as = lines.reduce((s, i) => s + a[i], 0);
  return { decided: true, side: hs > as ? "yes" : "no", score: hs + "-" + as };
}

module.exports = { ymd, scoreboard, summary, pickcenter, bpiHomeWin, lastHomeWp, readResult, settleWinner, settleHalf, normalizeEvent };
