import { Connection } from "@solana/web3.js";

/**
 * Connection that confirms transactions by polling getSignatureStatuses over HTTP.
 * The public devnet RPC rate-limits websocket subscriptions, which is what the stock confirmTransaction uses,
 * so a trade could land on chain while the app waited on a throttled socket.
 */
export class PollConnection extends Connection {
  async confirmTransaction(strategy: any, commitment?: any): Promise<any> {
    const signature: string = typeof strategy === "string" ? strategy : strategy.signature;
    const want: string = commitment || (this as any).commitment || "confirmed";
    const t0 = Date.now();
    while (Date.now() - t0 < 75000) {
      let status: any = null;
      try {
        const r = await this.getSignatureStatuses([signature]);
        status = r.value[0];
      } catch {
        /* rate limited, poll again */
      }
      if (status) {
        if (status.err) return { context: { slot: status.slot }, value: { err: status.err } };
        const s = status.confirmationStatus;
        const ok = want === "processed" || s === "finalized" || (want === "confirmed" && s === "confirmed");
        if (ok) return { context: { slot: status.slot }, value: { err: null } };
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
    throw new Error("Transaction not confirmed after 75 s. Check Solscan for " + signature);
  }
}
