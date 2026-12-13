// node --experimental-strip-types app/_lib/server/__check__/home.check.ts
import assert from "node:assert/strict";
import { trackBuy, type BuyStatus } from "../../buyflow.ts";
import { unclaimed } from "../../pm.ts";

const seen: BuyStatus[] = [];
let land!: (v: { sig: string; text: string }) => void;
const p = trackBuy("k", "ATL $10", () => new Promise((r) => (land = r)), (s) => seen.push(s));
assert.deepEqual(seen.map((s) => s.phase), ["pending"], "pending is visible before the trade lands");
land({ sig: "SIG", text: "bought" });
await p;
assert.deepEqual(seen.map((s) => [s.phase, s.sig]), [["pending", undefined], ["ok", "SIG"]]);
await trackBuy("k", "x", async () => { throw new Error("Market closed"); }, (s) => seen.push(s));
assert.deepEqual([seen.at(-1)!.phase, seen.at(-1)!.text, seen.at(-1)!.sig], ["bad", "Market closed", undefined]);

const m = (o: object): any => ({ resolved: true, winningSide: 1, e2e: false, yesMint: "Y", noMint: "N", ...o });
const held = new Map([["Y", 21_000_000], ["N", 5_000_000]]);
assert.deepEqual(unclaimed([m({})], held), { count: 1, usdc: 21 });
assert.deepEqual(unclaimed([m({ winningSide: 2 })], held), { count: 1, usdc: 5 });
assert.deepEqual(unclaimed([m({ resolved: false }), m({ e2e: true })], held), { count: 0, usdc: 0 });
assert.deepEqual(unclaimed([m({})], new Map([["N", 5_000_000]])), { count: 0, usdc: 0 }, "losing shares are not claimable");
console.log("home check ok");
