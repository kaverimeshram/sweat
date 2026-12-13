export const cents = (p: number) => {
  const c = Math.round(p * 100);
  return Math.min(99, Math.max(1, c)) + "\u00A2";
};
export const pct = (p: number) => Math.min(99, Math.max(1, Math.round(p * 100)));
export const usd = (n: number, d = 2) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const microUsd = (m: number, d = 2) => usd(m / 1e6, d);
export const short = (s: string, a = 4, b = 4) => (s && s.length > a + b + 1 ? s.slice(0, a) + "\u2026" + s.slice(-b) : s);

const TZ = "America/New_York";
export const timeET = (ts: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(ts * 1000);
export const dayET = (ts: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(ts * 1000);
export const ymdET = (ts: number) => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(ts * 1000);
  return p;
};
export const LEAGUE_NAME: Record<string, string> = { cfb: "College football", nba: "NBA", nfl: "NFL" };
export const PERIOD = (league: string, p: number) => {
  if (league === "nba") return p <= 4 ? "Q" + p : "OT" + (p - 4 > 1 ? p - 4 : "");
  return p <= 4 ? "Q" + p : "OT" + (p - 4 > 1 ? p - 4 : "");
};

/** Raw receipt download path: the keeper-reported file name, never rebuilt from eventId-kind (e2e files carry a suffix). */
export const receiptHref = (r: { file?: string; eventId: string; kind: string }) => "/api/keeper/receipts/" + (r.file || r.eventId + "-" + r.kind + ".json");
export const isE2eReceipt = (r: { file?: string; question: string }) => /^e2e-/.test(r.file || "") || /^E2E /.test(r.question);
/** Receipt for a game's market: the settled live one if present, else the E2E proof. */
export function pickReceipt<T extends { file?: string; question: string; eventId: string; kind: string }>(rows: T[], eventId: string, kind: string): T | null {
  const m = rows.filter((x) => x.eventId === eventId && x.kind === kind);
  return m.find((x) => !isE2eReceipt(x)) || m[0] || null;
}
