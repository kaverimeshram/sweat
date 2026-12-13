export type BuyStatus = { key: string; phase: "pending" | "ok" | "bad"; text: string; sig?: string };

/** Pending is reported before the first await; confirmed only after `buy` resolves, which is after on-chain confirmation. */
export async function trackBuy(key: string, label: string, buy: () => Promise<{ sig: string; text: string }>, set: (s: BuyStatus) => void) {
  set({ key, phase: "pending", text: "Pending: " + label + ", confirming on Solana" });
  try {
    const r = await buy();
    set({ key, phase: "ok", text: "Confirmed: " + r.text, sig: r.sig });
  } catch (e: any) {
    set({ key, phase: "bad", text: e?.message || "Trade failed" });
  }
}
