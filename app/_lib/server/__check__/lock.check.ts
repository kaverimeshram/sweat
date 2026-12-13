// node --experimental-strip-types app/_lib/server/__check__/lock.check.ts
// Trading locks only when ESPN says the question is decided (or the market is settled/expired). A price near 0 or 1 never locks it.
import assert from "node:assert/strict";
import { tradeLock } from "../../pm.ts";

const market: any = { resolved: false, endTs: 2_000_000_000, winningSide: 0 };
const live: any = { state: "in", period: 2, displayClock: "1:18", statusName: "STATUS_IN_PROGRESS" };
for (const price of [0.5, 0.97, 0.995, 0.999, 0.005, 0.001]) {
  assert.equal(tradeLock(live, market, 1_000_000_000, price), null, "live game, price " + price + " must stay open");
}
assert.equal(tradeLock({ ...live, state: "post", statusName: "STATUS_FINAL" }, market, 1_000_000_000, 0.5)?.why, "decided", "final locks");
assert.equal(tradeLock(live, { ...market, resolved: true, winningSide: 1 }, 1_000_000_000, 0.99)?.why, "settled", "settled locks");
assert.equal(tradeLock(live, market, 2_000_000_001, 0.5)?.why, "closed", "past endTs locks");
console.log("lock check ok");
