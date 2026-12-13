"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Feed, GameView, HistoryPoint, KeeperStatus } from "../types";

const FeedCtx = createContext<Feed | null>(null);
export const useFeed = () => useContext(FeedCtx)!;

function useVisibleInterval(fn: () => void, ms: number, deps: any[] = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    ref.current();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") ref.current();
    }, ms);
    const vis = () => document.visibilityState === "visible" && ref.current();
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps]);
}

export function FeedProvider({ initial, children }: { initial: Feed; children: React.ReactNode }) {
  const [feed, setFeed] = useState<Feed>(initial);
  useVisibleInterval(async () => {
    try {
      const r = await fetch("/api/feed", { cache: "no-store" });
      if (r.ok) setFeed(await r.json());
    } catch {
      /* keep last feed */
    }
  }, 2000);
  return <FeedCtx.Provider value={feed}>{children}</FeedCtx.Provider>;
}

/** Poll one game (works for games outside the scoreboard window too). */
export function useGame(eventId: string, initial: GameView | null): GameView | null {
  const [g, setG] = useState<GameView | null>(initial);
  useVisibleInterval(async () => {
    try {
      const r = await fetch("/api/game/" + eventId, { cache: "no-store" });
      if (r.ok) setG(await r.json());
    } catch {
      /* keep */
    }
  }, 2000, [eventId]);
  return g;
}

export type KeeperState = "wait" | "ok" | "slow" | "off";

/**
 * Keeper liveness for the top bar. Green while the loop is under 30 s old. Amber while it is 30-45 s old or the status call failed
 * fewer than 3 polls in a row. Red only when the loop has been stale for 45 s or 3 polls in a row failed.
 */
export function useKeeper(): { status: KeeperStatus | null; online: boolean; state: KeeperState; checked: boolean } {
  const [status, setStatus] = useState<KeeperStatus | null>(null);
  const [fails, setFails] = useState(0);
  const [checked, setChecked] = useState(false);
  const [tick, setTick] = useState(0);
  useVisibleInterval(async () => {
    try {
      const r = await fetch("/api/keeper/status", { cache: "no-store" });
      if (!r.ok) throw new Error("status " + r.status);
      setStatus(await r.json());
      setFails(0);
    } catch {
      setFails((f) => f + 1); // the last good status is kept: it ages instead of vanishing
    }
    setChecked(true);
    setTick((t) => t + 1);
  }, 5000);
  void tick;
  let state: KeeperState = checked ? "off" : "wait";
  if (checked) {
    let age = 0; // no status yet: only consecutive failures can turn the dot red
    if (status && status.loopAt) age = Date.now() - (status.loopAt < 1e12 ? status.loopAt * 1000 : status.loopAt);
    if (fails >= 3 || age >= 45000) state = "off";
    else if (fails > 0 || age >= 30000) state = "slow";
    else state = "ok";
  }
  return { status, online: state === "ok", state, checked };
}

/** Keeper price history for one or many games. null = keeper unreachable, [] = no points yet. */
export function useHistories(ids: string[], ms = 6000): Record<string, HistoryPoint[] | null> {
  const [hist, setHist] = useState<Record<string, HistoryPoint[] | null>>({});
  const lastMs = useRef<Record<string, number>>({}); // newest point (ms) seen per game: later polls ask only for what is newer
  const key = ids.join(",");
  useVisibleInterval(async () => {
    if (!ids.length) return;
    const res = await Promise.all(
      ids.map(async (id) => {
        try {
          const since = lastMs.current[id];
          const r = await fetch("/api/keeper/history/" + id + (since ? "?since=" + since : ""), { cache: "no-store" });
          if (!r.ok) return [id, null, false] as const;
          const rows = ((await r.json()) as HistoryPoint[]).map((p) => ({ ...p, t: p.t > 1e12 ? p.t / 1000 : p.t }));
          if (rows.length) lastMs.current[id] = Math.round(rows[rows.length - 1].t * 1000);
          return [id, rows, !!since] as const;
        } catch {
          return [id, null, false] as const;
        }
      }),
    );
    setHist((h) => {
      const n = { ...h };
      for (const [id, rows, incremental] of res) n[id] = rows === null ? (h[id] === undefined ? null : h[id]) : incremental ? [...(h[id] || []), ...rows] : rows;
      return n;
    });
  }, ms, [key]);
  return hist;
}
