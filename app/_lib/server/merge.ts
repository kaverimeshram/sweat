// Pure market-store merge. Every account is keyed by its market pubkey; arrays are never zipped by position
// against anything but the exact list of pubkeys that was requested.
export interface Row<A> {
  pda: string;
  marketId: number;
  meta: any;
  account: A;
  at: number; // when the read that produced `account` started
}
export interface ListItem<A> {
  pda: string;
  marketId: number;
  meta: any;
  account: A;
}

/** New row map in the order of the fresh list. An existing row keeps its account when that read started later than the list read. */
export function applyList<A>(rows: Map<string, Row<A>>, list: ListItem<A>[], at: number): Map<string, Row<A>> {
  const next = new Map<string, Row<A>>();
  for (const it of list) {
    const cur = rows.get(it.pda);
    next.set(it.pda, cur && cur.at > at ? { ...cur, marketId: it.marketId, meta: it.meta } : { pda: it.pda, marketId: it.marketId, meta: it.meta, account: it.account, at });
  }
  return next;
}

/**
 * Write a fetchMultiple result into the store. `requested` is the pubkey list the fetch was issued with, so accounts[i] belongs to
 * requested[i] no matter how the store changed while the request was in flight. Unknown pubkeys are ignored, null accounts keep the old value.
 */
export function applyAccounts<A>(rows: Map<string, Row<A>>, requested: string[], accounts: (A | null)[], at: number): number {
  if (accounts.length !== requested.length) throw new Error("accounts/requested length mismatch");
  let n = 0;
  for (let i = 0; i < requested.length; i++) {
    const r = rows.get(requested[i]);
    const a = accounts[i];
    if (!r || !a || at < r.at) continue;
    r.account = a;
    r.at = at;
    n++;
  }
  return n;
}
