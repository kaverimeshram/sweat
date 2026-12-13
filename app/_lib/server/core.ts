// One instance of the shared CommonJS config per process, whatever number of route bundles require it.
// core/config.cjs owns the RPC limiter (max 3 parallel, 429 backoff), so every server-side RPC call must go through it.
export const core = (): any => ((globalThis as any).__sweatCore ||= require("../../../core/config.cjs"));
