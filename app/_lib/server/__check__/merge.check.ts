// node --experimental-strip-types app/_lib/server/__check__/merge.check.ts
import assert from "node:assert/strict";
import { applyAccounts, applyList, type Row } from "../merge.ts";

const acct = (endTs: number, resolved: boolean) => ({ endTs, resolved });
const item = (pda: string, endTs: number, resolved: boolean) => ({ pda, marketId: pda.charCodeAt(0), meta: { name: pda }, account: acct(endTs, resolved) });

// store knows A (live) and C (settled), sorted by pubkey
let rows: Map<string, Row<any>> = applyList(new Map(), [item("A", 100, false), item("C", 300, true)], 1);
// a fast refresh is issued for [A, C] ...
const requested = Array.from(rows.keys());
// ... while the 30 s list refresh adds market B between them
rows = applyList(rows, [item("A", 100, false), item("B", 200, false), item("C", 300, true)], 2);
// the fast refresh answers for [A, C], index-aligned with what was requested
const n = applyAccounts(rows, requested, [acct(101, false), acct(301, true)], 3);
assert.equal(n, 2);
assert.deepEqual([...rows.keys()], ["A", "B", "C"]);
assert.deepEqual(rows.get("A")!.account, acct(101, false));
assert.deepEqual(rows.get("B")!.account, acct(200, false), "B must keep its own account");
assert.deepEqual(rows.get("C")!.account, acct(301, true));
// a pubkey the store no longer knows is ignored, never shifted onto a neighbour
rows = applyList(rows, [item("A", 100, false), item("C", 300, true)], 4);
applyAccounts(rows, ["A", "B", "C"], [acct(102, false), acct(999, true), acct(302, true)], 5);
assert.equal(rows.has("B"), false);
assert.deepEqual(rows.get("C")!.account, acct(302, true));
// a read that started before the row's account is dropped
applyAccounts(rows, ["A"], [acct(1, true)], 2);
assert.deepEqual(rows.get("A")!.account, acct(102, false));
for (const [k, r] of rows) console.log(k, JSON.stringify(r.account));
console.log("merge check ok");
