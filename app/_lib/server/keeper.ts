import { cached } from "./cache";
import { keeperBase } from "./pointer";

/** GET against the keeper HTTP server. Returns null when it is unreachable (after one re-read of the registered URL). */
export async function keeperGet(path: string, timeoutMs = 2500, raw = false): Promise<any | null> {
  for (const fresh of [false, true]) {
    try {
      const base = await keeperBase(fresh);
      const r = await fetch(base + path, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) return raw ? await r.text() : await r.json();
      if (r.status < 500 && r.status !== 404) return null;
    } catch { /* unreachable: retry once against a freshly read URL */ }
  }
  return null;
}

/** Receipts list. The keeper counts claimers inline (slow), so allow 6 s and serve the last answer when it times out. Null only if it never answered. */
export async function getReceipts(): Promise<any[] | null> {
  return cached<any[] | null>(
    "keeper:receipts",
    5000,
    async () => {
      const d = await keeperGet("/receipts", 6000);
      if (d === null) throw new Error("keeper offline");
      return d;
    },
    true,
    10 * 60e3,
  ).catch(() => null);
}
