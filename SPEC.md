# Sweat

**Promise:** Trade the game you are sweating. Every college-football championship, NBA Cup and NFL game this weekend has a live pm-AMM line that moves with the score, one tap to buy, settled from the final score.

Name: picked with the product-naming skill. "Sweat" is what bettors call watching a live position ("sweating the game", "the sweat"). Filter run 2026-12-04: no DefiLlama clash, 0 GitHub repos in context (Clutch, Juice, Momentum, Overtime, Swing failed the DefiLlama clash filter).

Slot: C5 (live sports markets repriced as the score moves). Hackathon: Solana Perps and Prediction Markets, closes 2026-12-08 16:00 ET. Bounty: Best use of the PREDICT pm-AMM.

Builder: before writing product code, add the product to the progress ledger with `--product` (named user, buyer, direct alternative, new capability, kill shot, 3 evidence items) and create `gtm/sweat/` (USERS, DEMAND, EDGE). `git init` is yours. Every commit inside the hackathon window.

---

## 1. Who it is for

**Named segment:** fans watching a game live with a group (watch party, group chat, game thread) who already "sweat" bets and want an in-play line they can enter and exit any second. Concretely, for this weekend:

- College-football fans on conference championship Saturday 12-05 (SEC: Texas at Georgia, Big Ten: UCLA at Indiana, ACC: Wake Forest at Miami). r/CFB game threads, team Discords.
- NBA fans on NBA Cup quarterfinal night 12-05 (Boston at Detroit, Memphis at Portland). r/nba game threads.
- NFL Sunday 12-06 crowd (13 games including Buffalo at New England, Houston at Pittsburgh on SNF) and MNF Dallas at Seattle 12-07.
- Solana-native traders already doing sports on Jupiter Predict (Polymarket-powered sports and esports combos, see `perps-hack/research/x-key-posts.md`).

**Direct alternative:** Polymarket / Jupiter Predict game markets (order book, pregame-heavy), DraftKings live betting (state-gated, house sets the price). **New capability:** a permissionless, always-quoted live line per game and per half, created automatically from the schedule, with every reprice and every settlement provable on Solana, shareable as a card into the chat.

**Kill shot (state it in the ledger):** if outside users will not trade test money on a live game when the link is in front of them during the game, the product is dead. Measured on 12-05 SEC + NBA Cup night.

## 2. Data sources (all curled live 2026-12-04 20:13 to 20:40 UTC)

| Purpose | URL | Verified fields |
|---|---|---|
| Schedule, status, clock, linescores | `https://site.api.espn.com/apis/site/v2/sports/{basketball/nba, football/nfl, football/college-football}/scoreboard?dates=YYYYMMDD` (CFB add `&groups=80`) | HTTP 200 in 0.07 s, keyless. `events[].id/date/shortName`, `competitions[0].competitors[].homeAway/score/linescores[].value/winner`, `status.period/clock/displayClock/type.name` (`STATUS_SCHEDULED`, `STATUS_HALFTIME`, `STATUS_FINAL`), `competitions[0].notes[].headline` ("SEC Championship", "NBA Cup - Quarterfinals") |
| Seed odds + live fair value | `https://site.api.espn.com/apis/site/v2/sports/{sport}/summary?event={id}` | `pickcenter[0]` = DraftKings `homeTeamOdds.moneyLine` / `awayTeamOdds.moneyLine` / `details` / `spread`; `predictor.homeTeam.gameProjection` (ESPN BPI); `winprobability[]` = per-play `{homeWinPercentage, playId}`; `plays[].wallclock` |
| Settlement | same scoreboard + summary | Finished games checked: NBA 401910086 WSH@MIA FINAL, MIA 28,23,32,42 = 125 vs WSH 25,37,26,33 = 121, `winner:true` on MIA, `winprobability` 504 rows ending 0.868 at the last logged play; NFL 401873094 CAR@TB FINAL (184 WP rows); CFB 401856760 GT@UGA FINAL (159 WP rows) |

Live win probability exists for all three leagues (WP rows on finished NBA, NFL and CFB games above). Pregame predictor exists for NBA games whose moneylines are not yet posted.

**Settlement rule (written on every market page):**
- Winner market: YES if `competitors[home].winner === true` once `status.type.name === "STATUS_FINAL"` (overtime counts).
- Half market: YES if sum of home `linescores[0..1]` > sum of away `linescores[0..1]` once `status.period >= 3` or `STATUS_HALFTIME`. Tie at half = NO.
- `STATUS_POSTPONED` / `STATUS_CANCELED`: the market is not resolved until the game is played (pm-AMM binary markets have no void instruction). Banner on the page.
- Two reads 30 s apart must agree before resolving. The resolver stores the raw summary JSON, its sha256, and writes it in an SPL Memo with the resolve tx: `sweat v1|event=<id>|market=<pda>|side=<yes|no>|score=<h>-<a>|sha256=<hash>`.

**Measured game timing** (scheduled start to last play `wallclock`, finished games 2026-11-28 to 12-03): NBA 139 to 163 min (median 151, 9 games), 2nd half first play at about 82 min; NFL 179 to 202 min (median 186, 6 Sunday games), 2nd half at about 104 min; CFB 198 to 227 min (median 205, 6 games), 2nd half at about 120 min. Half decided about 15 min (NBA), 14 min (NFL), 20 min (CFB) before the 2nd-half first play.

**Score-dispersion calibration** from tonight's slate: σ = expected home margin / Φ⁻¹(devigged home win prob). Medians: NFL 11.2 (13 games), CFB 13.3 (5), NBA 14.7 (only 2 games: re-fit at build time over every NBA game with a posted line). Stored in `catalogue.json`.

## 3. Market catalogue (devnet, create now)

Two binary markets per game:

- **A. Winner:** "HOME beats AWAY?". Seed = devigged DraftKings moneyline `p = ih/(ih+ia)`, `i = 100/(ml+100)` for plus, `-ml/(-ml+100)` for minus. Where no moneyline is posted yet (NBA 12-06, 12-07), seed from ESPN BPI and re-read `pickcenter` when the market is created (T minus 3 h). `endTs = scheduled start + median game length` (NBA 151, NFL 186, CFB 205 min).
- **B. Half:** "HOME leads AWAY at half?". Seed = Φ(Φ⁻¹(p)/√2) (Brownian score difference: half the drift, √½ the variance, so z halves by √2). `endTs = scheduled start + 67 (NBA) / 90 (NFL) / 100 (CFB) min`.

Clamp seeds to 100..9900 bps, round to 100. Market names are under 64 bytes as written. `*` = headline game (bigger seed, X/Telegram posts). Full data with model inputs in `catalogue.json` next to this file.

| # | Lg | ESPN id | Start (UTC / ET) | Game | Line (DK) | Home ML/Away ML | Seed source | Market A: Winner | A seed | A endTs (UTC) | Market B: Half | B seed | B endTs (UTC) | Seed mUSDC A/B |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | CFB * | 401858318 | 2026-12-05 17:00Z / 12-05 12:00 ET | WAKE @ MIA (ACC Championship) | MIA -3 | -155/130 | devig ML | MIA beats WAKE? | 5800 | 2026-12-05 20:25Z | MIA leads WAKE at half? | 5600 | 2026-12-05 18:40Z | 250/100 |
| 2 | CFB | 401869536 | 2026-12-05 17:00Z / 12-05 12:00 ET | TOL @ BUFF (MAC Championship) | TOL -7.5 | 235/-290 | devig ML | BUFF beats TOL? | 2900 | 2026-12-05 20:25Z | BUFF leads TOL at half? | 3500 | 2026-12-05 18:40Z | 100/50 |
| 3 | CFB * | 401869545 | 2026-12-05 21:00Z / 12-05 16:00 ET | TEX @ UGA (SEC Championship) | UGA -7.5 | -345/275 | devig ML | UGA beats TEX? | 7400 | 2026-12-06 00:25Z | UGA leads TEX at half? | 6800 | 2026-12-05 22:40Z | 250/100 |
| 4 | NBA * | 401909452 | 2026-12-06 00:30Z / 12-05 19:30 ET | BOS @ DET (NBA Cup - Quarterfinals) | BOS -2.5 | 124/-148 | devig ML | DET beats BOS? | 4300 | 2026-12-06 03:01Z | DET leads BOS at half? | 4500 | 2026-12-06 01:37Z | 250/100 |
| 5 | CFB * | 401869534 | 2026-12-06 01:00Z / 12-05 20:00 ET | UCLA @ IU (Big Ten Championship) | IU -14 | -650/470 | devig ML | IU beats UCLA? | 8300 | 2026-12-06 04:25Z | IU leads UCLA at half? | 7500 | 2026-12-06 02:40Z | 250/100 |
| 6 | CFB | 401869532 | 2026-12-06 01:00Z / 12-05 20:00 ET | UNT @ UTSA (American Championship) | UTSA -4.5 | -205/170 | devig ML | UTSA beats UNT? | 6400 | 2026-12-06 04:25Z | UTSA leads UNT at half? | 6000 | 2026-12-06 02:40Z | 100/50 |
| 7 | NBA * | 401909453 | 2026-12-06 03:00Z / 12-05 22:00 ET | MEM @ POR (NBA Cup - Quarterfinals) | POR -5.5 | -205/171 | devig ML | POR beats MEM? | 6500 | 2026-12-06 05:31Z | POR leads MEM at half? | 6000 | 2026-12-06 04:07Z | 250/100 |
| 8 | NFL * | 401873098 | 2026-12-06 18:00Z / 12-06 13:00 ET | DET @ ATL | DET -6.5 | 254/-317 | devig ML | ATL beats DET? | 2700 | 2026-12-06 21:06Z | ATL leads DET at half? | 3300 | 2026-12-06 19:30Z | 250/100 |
| 9 | NFL | 401873100 | 2026-12-06 18:00Z / 12-06 13:00 ET | JAX @ CHI | CHI -3 | -166/140 | devig ML | CHI beats JAX? | 6000 | 2026-12-06 21:06Z | CHI leads JAX at half? | 5700 | 2026-12-06 19:30Z | 100/50 |
| 10 | NFL | 401873097 | 2026-12-06 18:00Z / 12-06 13:00 ET | CIN @ CLE | CIN -7 | 289/-361 | devig ML | CLE beats CIN? | 2500 | 2026-12-06 21:06Z | CLE leads CIN at half? | 3100 | 2026-12-06 19:30Z | 100/50 |
| 11 | NFL | 401873102 | 2026-12-06 18:00Z / 12-06 13:00 ET | WSH @ TEN | WSH -3.5 | 169/-202 | devig ML | TEN beats WSH? | 3600 | 2026-12-06 21:06Z | TEN leads WSH at half? | 4000 | 2026-12-06 19:30Z | 100/50 |
| 12 | NFL | 401873099 | 2026-12-06 18:00Z / 12-06 13:00 ET | GB @ NO | GB -5.5 | 222/-270 | devig ML | NO beats GB? | 3000 | 2026-12-06 21:06Z | NO leads GB at half? | 3500 | 2026-12-06 19:30Z | 100/50 |
| 13 | NFL | 401873095 | 2026-12-06 18:00Z / 12-06 13:00 ET | SF @ NYG | SF -7 | 262/-324 | devig ML | NYG beats SF? | 2700 | 2026-12-06 21:06Z | NYG leads SF at half? | 3300 | 2026-12-06 19:30Z | 100/50 |
| 14 | NFL | 401873101 | 2026-12-06 18:00Z / 12-06 13:00 ET | LAC @ TB | TB -6 | -304/247 | devig ML | TB beats LAC? | 7200 | 2026-12-06 21:06Z | TB leads LAC at half? | 6600 | 2026-12-06 19:30Z | 100/50 |
| 15 | NBA | 401937096 | 2026-12-06 20:30Z / 12-06 15:30 ET | PHX @ HOU | - | - | ESPN BPI (re-read ML at T-3h) | HOU beats PHX? | 7700 | 2026-12-06 23:01Z | HOU leads PHX at half? | 7000 | 2026-12-06 21:37Z | 100/50 |
| 16 | NFL | 401873103 | 2026-12-06 21:05Z / 12-06 16:05 ET | MIA @ DEN | DEN -16.5 | -1560/890 | devig ML | DEN beats MIA? | 9000 | 2026-12-07 00:11Z | DEN leads MIA at half? | 8200 | 2026-12-06 22:35Z | 100/50 |
| 17 | NFL | 401873104 | 2026-12-06 21:05Z / 12-06 16:05 ET | PHI @ ARI | PHI -4.5 | 177/-212 | devig ML | ARI beats PHI? | 3500 | 2026-12-07 00:11Z | ARI leads PHI at half? | 3900 | 2026-12-06 22:35Z | 100/50 |
| 18 | NFL | 401873106 | 2026-12-06 21:25Z / 12-06 16:25 ET | CAR @ MIN | MIN -7 | -315/255 | devig ML | MIN beats CAR? | 7300 | 2026-12-07 00:31Z | MIN leads CAR at half? | 6700 | 2026-12-06 22:55Z | 100/50 |
| 19 | NFL * | 401873105 | 2026-12-06 21:25Z / 12-06 16:25 ET | BUF @ NE | BUF -8.5 | 398/-523 | devig ML | NE beats BUF? | 1900 | 2026-12-07 00:31Z | NE leads BUF at half? | 2700 | 2026-12-06 22:55Z | 250/100 |
| 20 | NBA | 401937097 | 2026-12-06 22:00Z / 12-06 17:00 ET | MIL @ UTAH | - | - | ESPN BPI (re-read ML at T-3h) | UTAH beats MIL? | 6200 | 2026-12-07 00:31Z | UTAH leads MIL at half? | 5900 | 2026-12-06 23:07Z | 100/50 |
| 21 | NBA | 401937098 | 2026-12-06 23:00Z / 12-06 18:00 ET | ORL @ CLE | - | - | ESPN BPI (re-read ML at T-3h) | CLE beats ORL? | 6100 | 2026-12-07 01:31Z | CLE leads ORL at half? | 5800 | 2026-12-07 00:07Z | 100/50 |
| 22 | NBA | 401937099 | 2026-12-06 23:00Z / 12-06 18:00 ET | WSH @ NY | - | - | ESPN BPI (re-read ML at T-3h) | NY beats WSH? | 8000 | 2026-12-07 01:31Z | NY leads WSH at half? | 7200 | 2026-12-07 00:07Z | 100/50 |
| 23 | NBA | 401937100 | 2026-12-07 00:00Z / 12-06 19:00 ET | LAC @ MIN | - | - | ESPN BPI (re-read ML at T-3h) | MIN beats LAC? | 8500 | 2026-12-07 02:31Z | MIN leads LAC at half? | 7600 | 2026-12-07 01:07Z | 100/50 |
| 24 | NBA * | 401937101 | 2026-12-07 00:00Z / 12-06 19:00 ET | LAL @ OKC | - | - | ESPN BPI (re-read ML at T-3h) | OKC beats LAL? | 5100 | 2026-12-07 02:31Z | OKC leads LAL at half? | 5100 | 2026-12-07 01:07Z | 250/100 |
| 25 | NFL * | 401873107 | 2026-12-07 01:20Z / 12-06 20:20 ET | HOU @ PIT | HOU -2.5 | 114/-134 | devig ML | PIT beats HOU? | 4500 | 2026-12-07 04:26Z | PIT leads HOU at half? | 4600 | 2026-12-07 02:50Z | 250/100 |
| 26 | NBA | 401937102 | 2026-12-07 02:00Z / 12-06 21:00 ET | SAC @ DEN | - | - | ESPN BPI (re-read ML at T-3h) | DEN beats SAC? | 8800 | 2026-12-07 04:31Z | DEN leads SAC at half? | 7900 | 2026-12-07 03:07Z | 100/50 |
| 27 | NBA | 401937103 | 2026-12-08 00:00Z / 12-07 19:00 ET | MIA @ IND | - | - | ESPN BPI (re-read ML at T-3h) | IND beats MIA? | 4700 | 2026-12-08 02:31Z | IND leads MIA at half? | 4800 | 2026-12-08 01:07Z | 100/50 |
| 28 | NBA | 401937104 | 2026-12-08 00:30Z / 12-07 19:30 ET | CHA @ TOR | - | - | ESPN BPI (re-read ML at T-3h) | TOR beats CHA? | 6900 | 2026-12-08 03:01Z | TOR leads CHA at half? | 6400 | 2026-12-08 01:37Z | 100/50 |
| 29 | NBA | 401937105 | 2026-12-08 01:00Z / 12-07 20:00 ET | BKN @ CHI | - | - | ESPN BPI (re-read ML at T-3h) | CHI beats BKN? | 6300 | 2026-12-08 03:31Z | CHI leads BKN at half? | 6000 | 2026-12-08 02:07Z | 100/50 |
| 30 | NBA | 401937106 | 2026-12-08 01:00Z / 12-07 20:00 ET | GS @ NO | - | - | ESPN BPI (re-read ML at T-3h) | NO beats GS? | 4700 | 2026-12-08 03:31Z | NO leads GS at half? | 4800 | 2026-12-08 02:07Z | 100/50 |
| 31 | NFL * | 401873108 | 2026-12-08 01:15Z / 12-07 20:15 ET | DAL @ SEA | SEA -6.5 | -293/239 | devig ML | SEA beats DAL? | 7200 | 2026-12-08 04:21Z | SEA leads DAL at half? | 6600 | 2026-12-08 02:45Z | 250/100 |

Before kickoff the keeper re-reads `pickcenter`; if the devigged line moved more than 3 pp from the seed it reprices (section 6). Friday 12-04 CFB championships (Big 12 TTU vs UTAH 401869533 at 01:00Z, Pac-12 SDSU at BOIS 401869542, MWC 401874049) are the dry run if the keeper is up in time; not in the launch set.

**After 12-07 the catalogue is not hand-written:** the scheduler creates A and B for every game on the next 24 h of NBA and NFL scoreboards, so judges after the deadline always find open markets.

Budget: 62 markets at about 0.04 SOL each = about 2.5 devnet SOL; seeds about 6,300 mUSDC (faucet 1,000 per wallet per hour; ask @mathis_btc on Telegram for a bulk mUSDC/SOL grant on day 1, do not loop public airdrops).

## 4. pm-AMM usage, and why pm-AMM

Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet mUSDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, `@pm-amm/sdk@0.2.0` (CJS `require`; one copy of web3.js).

| Instruction (SDK) | Who | When |
|---|---|---|
| `send.createMarket({name, durationSecs: endTs - now, initialPriceBps, depositUsdc})` | keeper (authority wallet) | T minus 3 h for each catalogue row |
| `send.swap(market, "usdcToYes" / "usdcToNo" / "yesToUsdc" / "noToUsdc", amountMicro, minOutMicro)` | users (burner) and keeper reprice | any time before `endTs` |
| `send.resolveMarket(market, "yes" / "no")` | resolver (same authority) | after `endTs` and after ESPN final/half, two agreeing reads |
| `send.claimWinnings(market)` | users, from `/me` | after resolve |
| `send.claimLpResiduals`, `withdrawLiquidity` | keeper | after resolve, recycles seed into next markets |
| `fetchMarket`, `fetchAllMarkets(443)`, `@pm-amm/sdk/math` (`priceFromReserves`, `estimateSwapOutput`, `i80f48ToNumber`) | app and keeper | quoting; price = `priceFromReserves(x, y, lZero·√(endTs − now))` |

Fee: 2% of the USDC leg, half to the market creator. Sweat is the creator of every market, so it earns 1% of every buy and sell: the revenue line, shown on `/stats`.

**Why pm-AMM beats the alternatives here:**
- **The paper is this product.** pm-AMM assumes the outcome is whether a Gaussian random walk ends above a level at a known time; its worked example is the score difference in a basketball game. Winner = "home margin > 0 at the buzzer", Half = "home margin > 0 at the half". Same process, two levels in time.
- **Order book:** 62 markets across three days, many at 22:00 ET on a Saturday (MEM at POR). Nobody quotes an empty book in-play on devnet; a live line needs a quote on every possession. pm-AMM quotes from a 50 mUSDC seed with no market maker online.
- **CPMM:** liquidity is constant in time, so the LP's loss to informed flow explodes as the game clock runs out and every late basket moves the true probability by 20+ pp. pm-AMM shrinks liquidity as `L0·√(T−t)`, which makes expected LVR uniform over the game (`E[LVR] = V0/(2T)`). Setting `endTs` to the measured game length makes T the real game end.
- **LMSR:** fixed `b` means the same price sensitivity at tip-off and with 30 s left; the operator eats a fixed subsidy and there is no outside LP. pm-AMM's depth falls exactly when one score should move the price most.
- **Parimutuel:** no price until the end and no exit. The whole point of sweating is cashing out at the half.

## 5. Screens and the judge's 60 seconds

Stack: Next.js app on Vercel, burner wallet kit (`curl -sO https://predict-pm-amm.dev/burner/burner.ts` and `useBurnerWallet.ts`), keeper/resolver as one Node process (CJS) on the Mac mini under launchd, state in a JSON file or SQLite next to it, app reads chain directly plus a small `/api/feed` that proxies ESPN (cached 2 s).

1. **`/` Tonight.** Games grouped by league and start time. Each card: ESPN score + clock, Winner price and Half price as big percentages, a sparkline of on-chain price with the ESPN WP line under it, two buttons "HOME 58c" / "AWAY 42c". Top bar: burner status and mUSDC balance (auto-funded 1,000 mUSDC). Settled cards collapse to "Final 27-24, YES paid".
2. **`/g/[eventId]` Game.** Big chart: on-chain price (solid), ESPN win probability (dotted), vertical ticks at each score change, keeper reprice txs as dots (click = solscan). Trade panel: Buy HOME / Buy AWAY with $5/$10/$25 chips, Sell (cash out) with live cash-out value, slippage from `estimateSwapOutput` on 98% of input. Half market tab. When ESPN says decided but `endTs` not reached: trade buttons disabled, "Decided, settling at HH:MM".
3. **`/me`.** Positions, P&L, Claim buttons after resolve, **Share sweat card** (OG image via `next/og`: "Bought DET at 31c down 12 in Q3. Now 78c." with the score and the tx link). The card is the growth loop: it is what gets posted in the group chat.
4. **`/receipts`.** Every resolved market: final score, ESPN event id, sha256 of the stored summary JSON (downloadable), resolve tx, memo, number of claimers.
5. **`/stats`.** From chain only (`getSignaturesForAddress` on each market PDA, parse swaps): unique non-team wallets, trades, volume, fees to creator, markets resolved on time. Team wallets listed in a config file and excluded. This page is the bounty's traction evidence.

**Judge's 60-second path** (works whether or not a game is live):
0:00 open the URL, wallet appears funded (1,000 mUSDC). 0:10 tap the headline card (live game if one is on, otherwise the next pregame market). 0:20 tap "Buy DET $10", toast with solscan link, position shows with cash-out value. 0:35 open the game chart: price line tracking ESPN WP through a real finished game (SEC Championship) with keeper reprice dots at each score. 0:45 `/receipts`: that game settled from the ESPN final, memo hash matches the downloadable JSON, winners claimed. 0:55 `/stats`: outside wallets, trades, volume, fees.

## 6. Keeper and resolver

One process, one authority keypair (`keeper.json`, gitignored), loop every 2 s:

1. **Schedule:** every 10 min read scoreboards for today and tomorrow; for each game without markets and starting within 3 h, `createMarket` A and B (seed per section 3). Record `{eventId, kind, marketPda, marketId, seedBps, endTs}`.
2. **Fair value:** for games `in` state poll `summary?event=` every 2 s (only live games; ESPN answers in under 0.1 s).
   - Winner: last `winprobability[].homeWinPercentage`. Fallback if empty: `Φ((m + μ·f) / (σ·√f))` with home margin `m`, fraction of regulation left `f`, pregame expected margin `μ = −homeSpread`, `σ` from calibration.
   - Half: same formula with `f` = fraction of the first half left, `μ` scaled to that fraction. Before tip it equals the seed formula (consistency check in the e2e).
3. **Reprice:** if `|fair − poolPrice| > 0.03` and the last keeper trade on that market is over 3 s old: binary-search the USDC amount so `estimateSwapOutput(...).priceAfter` lands within 0.005 of fair (direction `usdcToYes` if fair above pool, else `usdcToNo`), cap 50 mUSDC per tx, send with `minOutput` at 1% slippage, add a memo `sweat v1|reprice|event=<id>|fair=<p>|play=<playId>`. The keeper is the creator, so it pays 1% net fee. It is the only way price follows the score: the AMM has no oracle input.
4. **Decided before endTs:** set fair to 0.99/0.01 and reprice (the "closing sweep"); the app locks trading. After this, buying the winner at 99c costs 2% fee, so there is nothing left to snipe.
5. **Resolve:** when `now > endTs` and the checkpoint is decided (two reads 30 s apart agree), `resolveMarket` plus memo; store the JSON snapshot and hash under `receipts/`; then `claimLpResiduals` / `withdrawLiquidity` to recycle seed.
6. **Health:** write `status.json` (last loop time, markets open, last error); the app shows a red dot if the keeper is over 30 s stale. Every failed tx logged with the error code; `MarketExpired` on a reprice is expected and ignored.

Late-feed risk: ESPN lags TV by seconds, so a TV watcher can beat the keeper on a score. The 2% fee and the 3 s reprice cadence bound it; `/stats` reports keeper capture vs loss per game so the number is measured, not guessed.

## 7. E2E proof script (`scripts/e2e.cjs`, devnet, about 7 minutes)

Uses a real finished game: NBA 401910086 WSH at MIA, 2026-12-03, MIA won 125-121, WSH led at half 62-51.

1. **Pure checks (no chain), `scripts/check-model.cjs`:** settlement parser on the live summary JSON returns Winner = YES ("MIA beats WSH?") and Half = NO ("MIA leads WSH at half?"); devig of -148/+124 gives 0.572 for the favourite (148/248 vs 100/224, normalised); Φ(Φ⁻¹(p)/√2) seed formula equals the fallback model at `f = 0.5`, `m = 0`. **Must-fail:** swap `linescores[0..1]` to `[2..3]` (WSH 26+33=59 vs MIA 32+42=74 flips Half to YES) and confirm the check goes red, then restore and confirm green. Report both.
2. **Chain:** authority creates "E2E MIA beats WSH?" with `durationSecs: 360`, seed 5700 bps, 50 mUSDC. A fresh burner (faucet `role: "player"`) buys YES for 5 mUSDC. Keeper reprices to fair 0.80 (pretend ESPN WP). **Assert** on-chain price within 0.02 of 0.80.
3. Wait for `endTs`. Resolver reads the real summary for 401910086 twice, resolves YES with memo. **Assert** `market.resolved === true && winningSide === 1` and the memo contains the sha256 of the stored JSON.
4. Burner `claimWinnings`. **Assert** burner mUSDC rose by its YES token balance (minus nothing: claim is fee-free) and YES balance is 0. A 200 or a signature is not a pass; only these post-conditions are.
5. Print market PDA, every signature, final balances. Save output to `proof/e2e-<date>.log`.

Blind spot to state with the result: the e2e uses a finished game, so it proves settlement and repricing mechanics, not live-feed latency. Live proof = the first real game on 12-05 (ACC 17:00Z) settled on time with its receipt.

## 8. Traction plan: outside wallets by 2026-12-08 16:00 ET

Goal: 40+ non-team wallets, 300+ trades, every market settled on time, numbers from `/stats`.

| When (ET) | Where | What |
|---|---|---|
| Sat 12-05 11:00 | X (owner account via `social`), Telegram public channel `t.me/<sweat channel>` | "Live line on every conference championship, one tap, no wallet" with the ACC and SEC game links |
| Sat 12-05 12:00 to 23:30 | r/CFB game threads for ACC, SEC, Big Ten (check each sub's link rules first; post only where allowed, from the owner's own account) | Sweat card at the half: "UGA leads at half was 68c pregame, now 91c" with the link |
| Sat 12-05 19:30 / 22:00 | r/nba NBA Cup quarterfinal game threads, Pistons and Blazers team subs | Same, Winner line as the score swings |
| Sun 12-06 13:00 to 23:30 | r/nfl, r/sportsbook (daily discussion thread), team subs for BUF/NE, DET/ATL, HOU/PIT | One post per window (13:00, 16:05, 20:20) listing all open games |
| Every scoring run (bot) | Telegram channel bot | Auto-post when a Winner price moves 10+ pp in under 3 min: score, old price, new price, link |
| 12-05 onward | Solana devs: Superteam Discord / Telegram, @Predict_PM_AMM and @JustSparkIdeas (quote-post our live stats, own account), Telegram @mathis_btc | Ask Spark to share the live board during the games; it is their pm-AMM's showcase case |
| Mon 12-07 | X thread | Weekend recap from `/stats`: wallets, trades, volume, fees, markets settled on time, best sweat card |

Rules: posts and replies only from the owner's own accounts; DMs or replies to strangers need the owner's go-ahead. No real-money language: devnet test USDC.

## 9. Build order (one day)

1. Morning: `check-model.cjs` + e2e green on devnet (section 7). Commit.
2. Keeper schedule + create for the 12-05 CFB rows (first kick 17:00Z). Commit.
3. App `/` and `/g/[id]` with burner trading. Deploy to Vercel. Commit.
4. Reprice + resolver live on ACC/MAC at 17:00Z; watch the first settlement, fix, commit.
5. `/me` with claim + sweat card, `/receipts`, `/stats`. Commit.
6. Telegram channel bot. Traction posts from section 8.
