"use client";
import { useEffect, useState } from "react";

export interface TradeRec {
  id: string;
  ts: number;
  wallet: string;
  type: "buy" | "sell" | "claim";
  market: string;
  eventId: string;
  kind: "winner" | "half";
  side: "yes" | "no";
  usdc: number; // human USDC paid (buy) or received (sell / claim)
  tokens: number; // human tokens
  priceYesBefore: number;
  sig: string;
  team: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  clock: string;
}

const KEY = "sweat-trades-v1";
const EVT = "sweat:trades";

function read(): TradeRec[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}
export function addTrade(r: TradeRec) {
  const all = read();
  all.push(r);
  localStorage.setItem(KEY, JSON.stringify(all.slice(-500)));
  window.dispatchEvent(new Event(EVT));
}
export function useTrades(wallet: string | null): TradeRec[] {
  const [rows, setRows] = useState<TradeRec[]>([]);
  useEffect(() => {
    const load = () => setRows(read().filter((r) => r.wallet === wallet));
    load();
    window.addEventListener(EVT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(EVT, load);
      window.removeEventListener("storage", load);
    };
  }, [wallet]);
  return rows;
}

const STAKE = "sweat-stake";
export function loadStake(): number {
  const v = Number(typeof localStorage !== "undefined" ? localStorage.getItem(STAKE) : 10);
  return [5, 10, 25].includes(v) ? v : 10;
}
export function saveStake(v: number) {
  localStorage.setItem(STAKE, String(v));
}

export interface Pnl {
  spent: number;
  received: number;
  netTokens: number;
  avgEntry: number | null;
  covers: boolean; // recorded trades on this device account for every token held
}
export function positionBasis(trades: TradeRec[], market: string, side: "yes" | "no", heldTokens: number): Pnl {
  let spent = 0, received = 0, bought = 0, boughtTokens = 0, out = 0;
  for (const t of trades) {
    if (t.market !== market || t.side !== side) continue;
    if (t.type === "buy") {
      spent += t.usdc;
      boughtTokens += t.tokens;
    } else {
      received += t.usdc;
      out += t.tokens;
    }
    bought = boughtTokens;
  }
  const net = boughtTokens - out;
  return { spent, received, netTokens: net, avgEntry: boughtTokens > 0 ? spent / boughtTokens : null, covers: net >= heldTokens * 0.98 - 1e-6 && boughtTokens > 0 };
}
