// The one featured game: the home page hero and the keeper's depth top-up must pick the same one.
const score = (g) => (g.state === "in" ? 100 : g.state === "post" ? -60 : 0) + (/championship|cup|final|bowl|playoff/i.test(g.note || "") ? 20 : 0) - g.startTs / 1e10;
/** Pass only games that have a real (non-e2e) market. */
const pickFeatured = (games) => [...games].sort((a, b) => score(b) - score(a) || String(a.eventId).localeCompare(String(b.eventId)))[0] || null;
module.exports = { pickFeatured };
