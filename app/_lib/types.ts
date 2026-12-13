export type Kind = "winner" | "half";
export type League = "nba" | "nfl" | "cfb";

export interface TeamSide {
  abbr: string;
  name: string;
  logo: string | null;
  color: string | null;
  score: number;
  winner: boolean;
  linescores: number[];
}

export interface MarketView {
  pda: string;
  marketId: number;
  kind: Kind;
  eventId: string;
  e2e: boolean;
  question: string;
  name: string;
  x: number;
  y: number;
  lZero: number;
  startTs: number;
  endTs: number;
  lastAccrualTs: number;
  resolved: boolean;
  winningSide: number;
  yesMint: string;
  noMint: string;
}

export interface GameView {
  eventId: string;
  league: League;
  startTs: number;
  state: "pre" | "in" | "post";
  statusName: string;
  period: number;
  displayClock: string;
  detail: string;
  note: string | null;
  home: TeamSide;
  away: TeamSide;
  markets: { winner?: MarketView; half?: MarketView };
}

export interface Feed {
  ts: number;
  games: GameView[];
  markets: MarketView[];
  chainOk: boolean;
  chainAt?: number;
  espnOk: boolean;
}

export interface HistoryPoint {
  t: number;
  kind: Kind;
  poolPrice: number;
  fair: number | null;
  wp: number | null;
  homeScore: number;
  awayScore: number;
  period: number;
  clock: string;
  sig: string | null;
}

export interface KeeperStatus {
  loopAt: number;
  openMarkets: number;
  lastError: string | null;
  games: any[];
}

export interface Receipt {
  file?: string;
  eventId: string;
  league: League;
  kind: Kind;
  marketPda: string;
  marketId: number;
  question: string;
  side: "yes" | "no";
  score: string;
  source: string;
  sha256: string;
  resolveSig: string;
  memo: string;
  resolvedAt: string;
  claimers: number;
}
