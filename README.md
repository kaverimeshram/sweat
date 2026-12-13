# Sweat

The watch-party line: one featured game a night, deep enough that a $10 tap fills near the shown price, with a settlement receipt no sportsbook gives.

Share the link in the group chat during the game. Each fan gets a funded wallet in seconds, taps a side, and cashes out or holds to the final. Every game on the NBA, NFL and college-football schedule carries an always-quoted live Winner line and Half line that move with the score, with no market maker online. Each market settles from the ESPN final score, and the resolve transaction writes the sha256 of the ESPN summary JSON into an SPL Memo.

Live at https://sweatparty.vercel.app (devnet).

Built on the pm-AMM program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (Solana devnet, test mUSDC) through `@pm-amm/sdk`.

## What a fan gets

- **Home** (`/`): tonight's featured game as a live card with score, countdown, the moving line and buy buttons that open the game, then a replayed game, live fill quotes, a verifiable settlement receipt, chain numbers and the pm-AMM depth curve.
- **Tonight** (`/live`): every game grouped by league and kickoff, with the ESPN score and clock, the Winner and Half prices as big percentages, and one-tap buy buttons per side.
- **Game** (`/g/[eventId]`): the on-chain price against the ESPN win probability, score-change ticks, keeper reprice dots that open Solscan, Buy and Cash out with a live quote, a Half tab.
- **Me** (`/me`): positions, cash-out value, claim after settlement, and a share card that carries the entry price, the current price and the transaction link.
- **Receipts** (`/receipts`): every settled market with the final score, ESPN event id, the stored ESPN JSON and its sha256, the resolve transaction and the memo.
- **Stats** (`/stats`): unique outside wallets, trades, volume and creator fees read from chain.

Tap play instantly: the page creates a burner wallet in the browser, and the app's own sponsor wallet funds it in one transaction with test mUSDC and devnet SOL for fees, with per-network and per-wallet limits and no external faucet. Every buy and cash out is a real devnet transaction with a Solscan link.

## Why pm-AMM

The pm-AMM paper models an outcome as a Gaussian random walk ending above a level at a known time, and uses a basketball score difference as its example. A game winner is "home margin above zero at the buzzer", the half market is the same walk stopped at the half. Liquidity shrinks as `L0 * sqrt(T - t)`, so depth is thickest at tip-off and thinnest when one basket moves the true probability the most. Each market is always quoted with no market maker online. The featured game of the night is seeded deep and topped up by the keeper, so a $10 buy moves its price by at most 2 cents.

## How it settles

A keeper reads ESPN scoreboards and summaries every two seconds for live games, moves each pool to the fair price (ESPN win probability, falling back to a score model calibrated per league), and resolves from the final score after two agreeing reads 30 seconds apart. The resolve transaction carries an SPL Memo: `sweat v1|event=<id>|market=<pda>|side=<yes|no>|score=<h>-<a>|sha256=<hash>`, and the raw ESPN JSON that was hashed is stored under `receipts/`.

- Winner: YES when ESPN marks the home team winner at `STATUS_FINAL` (overtime counts).
- Half: YES when the home team leads after the first two periods, a tie is NO.
- Sweat is the creator of every market and earns half of the 2% fee on each trade.

## Evidence

`proof/e2e-stale-2026-12-04.log` and the stale step of every `pnpm e2e` run swap on a market untouched for 30 to 90 minutes: the accrual-aware quote and the program agree to a few tokens (1,947,515 vs 1,947,510) while the textbook quote is 12x off and its minOut reverts with SlippageExceeded. 

## Run

```bash
pnpm install
cp .env.example .env.local     # OPERATOR_KEYPAIR=<path to the authority keypair file>, RPC_URL
pnpm check                     # settlement and pricing checks on live ESPN data
pnpm e2e                       # devnet proof run
pnpm keeper                    # scheduler, repricer, resolver, state server on :8787
pnpm build && pnpm start       # web app
```

Layout: `core/` shared ESPN, pricing and chain code, `keeper/` the service, `scripts/` checks and e2e, `app/` and `components/` the Next.js app, `receipts/` settlement evidence, `gtm/sweat/` users, demand and edge.
