// In-memory TTL cache with in-flight dedupe and stale-on-error. Survives dev HMR via globalThis.
type Entry = { at: number; vat: number; value: any; inflight?: Promise<any> };
const store: Map<string, Entry> = ((globalThis as any).__sweatCache ||= new Map());

function refresh<T>(key: string, ttlMs: number, fn: () => Promise<T>, maxStaleMs: number): Promise<T> {
  const e = store.get(key);
  const p = fn().then(
    (v) => {
      store.set(key, { at: Date.now(), vat: Date.now(), value: v });
      return v;
    },
    (err) => {
      const cur = store.get(key);
      if (cur && cur.value !== undefined && Date.now() - cur.vat < maxStaleMs) {
        store.set(key, { at: Date.now() - ttlMs + 1500, vat: cur.vat, value: cur.value });
        return cur.value as T;
      }
      store.delete(key);
      throw err;
    },
  );
  store.set(key, { at: e ? e.at : 0, vat: e ? e.vat : 0, value: e ? e.value : undefined, inflight: p });
  return p;
}

/**
 * Cached value. With swr, a stale value is returned at once and refreshed in the background,
 * so a slow or rate-limited upstream never blocks a page render once it has answered once.
 * On a failed refresh the last value is served for up to maxStaleMs, then the error propagates.
 */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>, swr = false, maxStaleMs = Infinity): Promise<T> {
  const e = store.get(key);
  const now = Date.now();
  if (e && e.value !== undefined && now - e.at < ttlMs) return e.value as T;
  if (e && e.inflight) return swr && e.value !== undefined ? (e.value as T) : (e.inflight as Promise<T>);
  if (swr && e && e.value !== undefined) {
    refresh(key, ttlMs, fn, maxStaleMs).catch(() => {});
    return e.value as T;
  }
  return refresh(key, ttlMs, fn, maxStaleMs);
}
