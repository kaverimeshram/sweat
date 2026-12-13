# sweat: tools that put us ahead

swept: 2026-12-05

What shipped recently (SDKs, protocol features, precompiles, papers, APIs, models) that teams on the
default stack are not using. Each entry ends adopted, spiked, rejected with a reason, or candidate.

### @pm-amm/sdk 0.2.0 (Paradigm dynamic pm-AMM on Solana, time-decaying liquidity L_eff = L0 * sqrt(T - t))
https://registry.npmjs.org/@pm-amm/sdk
released: 2026-09-24
edge: each game line quotes from a small seed and its depth shrinks toward the final whistle, so one late basket moves the price while the LP loss stays uniform over the game; no order book or market maker online
competitors: GitHub code search "@pm-amm/sdk" returned 15 files across hackathon entries (crypto price strikes, perp insurance, attention indexes); none priced a live sports score
status: adopted core/chain.cjs

### Paradigm pm-AMM: a uniform AMM for prediction markets
https://www.paradigm.xyz/2024/11/pm-amm
released: 2024-11-05
edge: the paper uses the score difference of a basketball game as its worked example, so Winner (margin above zero at the buzzer) and Half (margin above zero at the half) are the same Gaussian walk at two clock times; core/model.cjs derives the Half seed from the Winner price with z / sqrt(2)
competitors: dr hn "pm-amm" -> 4 hits; gh search repos "pm-amm" listed hackathon entries on crypto strikes and perp insurance
status: adopted core/model.cjs

### Uniform-Loss Automated Market Making for Prediction Markets (Moallemi, Robinson, Zhu)
https://arxiv.org/abs/2607.17428
released: 2026-07-19
edge: extends pm-AMM with dynamic liquidity schedules that target a chosen expected cumulative loss over time, the tool for deciding seed size per league and clock length
competitors: gh search repos "uniform-loss amm prediction" returned 0 repos
status: candidate

### Volatility in Prediction Markets: A Structural Approach (Wright-Fisher deadline resolution)
https://arxiv.org/abs/2607.08199
released: 2026-07-09
edge: a deadline-resolution variance model for binary contracts on Kalshi data: volatility peaks near fifty-fifty and rises near resolution, which is the shape the keeper reprice cadence should follow late in a game
competitors: none found: arxiv query "prediction market" AND "in-play" surfaced only this and the NBA arbitrage paper
status: candidate

### Arbitrage Analysis in Polymarket NBA Markets (173 games, 75 million order book snapshots)
https://arxiv.org/abs/2605.00864
released: 2026-04-22
edge: measures in-game Polymarket NBA depth: 7 executable single-market episodes of median 3.6 seconds and depth-limited combinatorial gaps; the benchmark Sweat quotes against
competitors: none cite a pm-AMM; arxiv query "prediction market" AND "in-play" -> 5 hits
status: rejected evidence only, no component to adopt; used as a DEMAND source

### ParlayMarket: AMM for parlay-style joint contracts
https://arxiv.org/abs/2603.22596
released: 2026-03-23
edge: joint-contract pricing for sports parlays on a shared belief state
competitors: Jupiter Combos ships parlays on Polymarket order books
status: rejected Sweat prices one Winner line and one Half line per game, no joint contracts

### Jupiter Predict Combos (Polymarket-sourced sports and esports parlays)
https://x.com/JupiterExchange/status/2118707212168130560
released: 2026-11-06
edge: competitor feature: stack multiple picks into one trade, all-or-nothing, pregame-heavy order books
competitors: this is the default Solana sports stack; read from the Jupiter post and docs.jup.ag
status: rejected the default stack, not an edge: no live per-game line and no pm-AMM

### Jupiter Predict and World Game Day (sports bets grouped under each game)
https://x.com/CryptGrowth/status/2127866677379665951
released: 2026-12-01
edge: competitor feature: every Jupiter Predict and World sports bet under its game with live scores and odds
competitors: read from the CryptGrowth post; aggregates existing Polymarket markets
status: rejected an aggregator view; Sweat creates the live line itself from the ESPN schedule

### Closer live in-play sports markets on Solana
https://polymart.app/closer
released: 2026-10-15
edge: competitor: five-minute football windows and over-by-over cricket markets settled in USDC about 3 minutes after each window
competitors: house pool, not a pm-AMM; read from the PolyMart page
status: rejected short windows and a house pool; Sweat is full-game and half lines on a pm-AMM

## Sweep log

- social "live betting cash out" -> 20 hits, live sweat posts from bettors
- social "Jupiter Predict sports live" -> 14 hits, Combos launch and Game Day
- social "Kalshi live NFL in-game" -> 20 hits, @kaneco and @justseels on in-game speed and accuracy
- social "pm-AMM Paradigm" -> 5 hits, Solana pm-AMM builders
- dr "pm-amm" hn -> 4 hits, the Paradigm paper thread
- dr "prediction market live sports in-play" hn -> 0 hits
- arxiv "prediction market" AND "in-play" -> 5 hits, NBA arbitrage and volatility papers
- arxiv "prediction market" AND "market maker" AND dynamic -> 5 hits, uniform-loss AMM and ParlayMarket
- gh "uniform-loss amm prediction" repos -> 0 hits
- npm "@pm-amm/sdk" time -> 2 hits, versions 0.1.0 and 0.2.0
- gh "pm-amm" repos created after 2026-06-08 -> 8 hits, hackathon entries
- gh "@pm-amm/sdk" code -> 15 hits, none priced live sports
