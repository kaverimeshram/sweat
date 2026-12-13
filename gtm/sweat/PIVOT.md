# sweat: PIVOT (idea-gauntlet, 2026-12-07)

Verdict: RESHAPE. Keep the build, change the claim and the next 24 hours: from "a live line on every game" to "the watch-party line: one featured game a night, deep enough that a $10 tap fills near the shown price, with a settlement receipt no sportsbook gives". Section 5 forced it: on liquidity the "it is just Kalshi" dismissal holds, the measured gap is provenance and a permissionless always-quoted pool, not depth.

Flip fact: 20 or more outside wallets trading one live game tonight (DAL at SEA, 2026-12-07 8:15 PM ET, or the NBA slate) through a group link. That would make the watch-party wedge measured, not believed.

## 1. Payer and job

- Payer today: no one pays; the bounty buyer is PREDICT and Spark, who "judge real, on-chain results... Show us the numbers" (hackathon page payload, read in /tmp/pmhack-judge/field-brief.md section 3).
- User: fans sweating a live game in a group. Verbatim, 2026-12-03: "If I get lucky each team will lead at some point in the game, at that time I will cash out." @BigOUniversity, https://x.com/BigOUniversity/status/2128630032209744361 (rs run sweat-https-sweat-pmamm-vercel-app-alway-1796660408, step 3).
- Live trading is where the money is, 2026-10-27, r/Kalshi: "89.5% of all volume ($2.67 billion) traded live after kickoff. Nearly half of the entire game's volume ($1.40 billion, or 46.7%) traded in the final hour" https://www.reddit.com/r/Kalshi/comments/1xh42yz/ (rs verify step 3: quote numbers found on page, only the post date missing).
- Exit pain, 2026-10-19, r/Polymarket: "Couldn't get a quote. Try again." OR "A cash-out offer of approximately $0.11." https://www.reddit.com/r/Polymarket/comments/1x9egxn/ (rs verify step 3, numbers found).
- Execution pain, 2026-12-07: "Had a live trade opened which was a live match... my order didn't go through" @RashfordArt https://x.com/RashfordArt/status/2129879808263794758 (rs verify step 3).
- What they use today: Kalshi in-game markets, Polymarket sports, Jupiter Predict (Polymarket books on Solana), DraftKings live.

## 2. Field (13 rows)

| rival | what it ships | payer | overlap | source |
|---|---|---|---|---|
| Vantline | live sports pm-AMM, score write and reprice in one tx, 1,202 verified score updates, 11-game replay, cash-out, pitch video | bounty | same | https://vantline.vercel.app, https://github.com/angelraph/vantline (field-brief s6) |
| Sparta Markets | social sports venue on pm-AMM, live match centre, 13-tool MCP, claims $112.5k devnet vol | bounty | same | https://x.com/davidpereIsHIM/status/2129941909103608230 (field-brief, claim MODEL) |
| Swoobz | NBA pm-AMM markets with ESPN lineups, Kelly sizing | bounty | partial | https://x.com/primenic_eth/status/2129636167167471976 |
| Rivals | FPL league markets, 26 wallets, 99 trades | bounty | partial | https://x.com/francis_codex/status/2129578651578491197 |
| Hunch | Blink markets from X, 27 outside wallets, 90 trades, $698 fees | bounty | partial (traction bar) | https://github.com/Alafedoyinsola/hunch |
| Kalshi | regulated in-game game markets; JVST vs LIB (2026-12-04) traded 8.1M contracts lifetime; tonight DAL at SEA book yes 0.69/0.70, 459 contracts at best level (independent check) | traders | same | curl api.elections.kalshi.com/trade-api/v2/markets?event_ticker=KXNCAAFGAME-26DEC04JVSTLIB, volume_fp 6077398.93 + 2022718.94 |
| DFlow | Kalshi markets tokenized on Solana | traders | same | https://dflow.net (independent check, not fetched) |
| Fliff | free-to-play social sportsbook, the zero-setup group rival | fans | partial | https://www.getfliff.com (independent check) |
| Novig, ProphetX | sports prediction exchanges | bettors | same | https://novig.us, https://prophetx.co |
| Robinhood, Crypto.com, FanDuel Predicts | sports event contracts inside apps fans already hold | traders | same | https://robinhood.com/us/en/prediction-markets/ |
| Triad | Solana prediction markets | traders | partial | https://triadfi.co |
| Polymarket sports | order-book game markets, live | traders | same | https://polymarket.com/sports |
| Jupiter Predict | Solana prediction front end (book source unverified: Polymarket per rs step 2, Kalshi per independent check), sell before result | traders | same | https://docs.jup.ag/user-docs/trade/predict |
| DraftKings live | house-priced live betting | bettors | same | https://www.draftkings.com/ |
| SX Bet | p2p sports exchange, cash-out by opposing bet | bettors | partial | https://sx.bet/ (rs step 2) |
| Overtime | onchain sports AMM, live markets | bettors | partial | https://overtimemarkets.xyz/ (rs step 2) |
| BetDEX | Solana sports exchange, matching moved off chain | bettors | partial | https://betdex.com/ (rs step 7, MODEL) |
| Pencils Launch | pm-AMM market-creation and pooled liquidity infra | apps | partial | https://x.com/ClashedResearch/status/2129967160600481898 |

## 3. Dead predecessors

- Drift BET (Solana prediction markets): halted after the Drift exploit of 2026-04-01; relaunch as Velocity DEX (2026-07) excludes BET. Cause: protocol security, not demand. Source: rs step 7 (grokweb, MODEL; AgentBets review cited). What changed: pm-AMM markets are isolated per market PDA with a single authority; no shared vault.
- Azuro (onchain sports liquidity, live odds): operations paused after a 2026-10-07 incident draining about $250k from an LP pool; docs still show pause in Nov 2026. Source: rs steps 2 and 7 (MODEL). What changed: per-market seeded pools with L0*sqrt(T-t) decay bound LP loss per game; no shared LP pool.
- Monaco Protocol / BetDEX: onchain matching abandoned for off-chain matching "for speed/UX"; Monaco program near-zero use by Nov 2026. Source: rs step 7 (MODEL). What changed: an AMM needs no matching and no market maker online; the measured cost is price impact (29.6% on $10 on /g/401937103, cold-judge read 2026-12-07).
- Hedgehog Markets (Solana prediction markets): dormant, thin activity. Source: rs step 7 (MODEL).

## 4. What would have to be true

1. Fans will trade test money on a live game when the link is in front of them. Believed false so far: /stats shows 1 outside wallet, 1 trade, $10 (https://sweat-pmamm.vercel.app/api/stats, lastGoodAt 1796434956140 = 2026-12-05 01:42Z). Doubted.
2. A fresh visitor gets funded and trades inside 60 s. False at 16:31 to 16:37Z today: fresh burner HX6B stayed at 0.00 mUSDC for over 5 minutes, header "Keeper offline"; keeper loopAt stuck at 16:23:25Z, keeper.err.log full of RPC 429. Passed in quiet conditions on 2026-12-05 (21 s, verify-sweat-report.md). Cheapest test run now; see verdict file.
3. Pool depth makes a $10 tap fill near the shown price. False: impact 29.6% to 39% (cold judge, verify-sweat-report.md).
4. The keeper stays up through a game. False today: Cloudflare quick tunnel returned "Unauthorized: Tunnel not found" until restarted at 16:22Z; the keeper process predates commit 465cf66 (started 2026-12-05 06:47 IST, commit 06:58 IST), and .env.local sets no SOLANA_RPC, so it runs on public devnet RPC.
5. pm-AMM is the right curve for a game line. Verified: the paper's Gaussian score-difference model with known end time is the game winner case; two blind rs judges scored why_pm_amm 7 and 8 of 10 (rs steps 4 and 5).
6. Settlement provenance matters to a judge. Unknown; cold judge called the memo receipt the one thing "none of the three comparators shows" but "buried three clicks deep".

## 5. Dismissal inverted

Dismissal, as its holder would sign it: "This is Kalshi's game market on devnet with play money and a pool a $10 tap moves by 30 cents."

Measured gap at the fan's bar:
1. Liquidity: Kalshi JVST vs LIB traded 8.1M contracts lifetime (curl above) and tonight's DAL at SEA book quotes a 1-cent spread with 459 contracts at the best level; Sweat's pools are seeded with 20 to 60 mUSDC. Gap against us. Devnet mUSDC is mintable, so this depth is a setup choice we can change today.
2. Fill: $10 buy impact 29.6% on Sweat; on Kalshi the same $10 moves a liquid book about a cent (cold judge). Gap against us.
3. Availability: Sweat is always quoted with no market maker online; Kalshi and Polymarket depend on makers, and r/Polymarket users report "Couldn't get a quote" on exit. Gap for us, only where books are empty (combos, small games late).
4. Settlement proof: Sweat writes the ESPN JSON sha256 in an SPL Memo on the resolve tx (74 settled, 69 with receipt on /receipts). None of the comparators publish a hash on chain, though Kalshi names its settlement sources. The hash proves the ESPN JSON was not changed after Sweat recorded it, not that it came from ESPN. Small gap for us.
5. Setup: burner wallet plus faucet, no KYC, no app install; Kalshi needs US KYC. Gap for us, for non-US fans and for a group link.
Conclusion: depth is lost; provenance, availability and zero-setup are real but small. RESHAPE toward the group-link watch-party moment where zero setup and always-quoted matter more than depth.

## 6. Money layer

Commoditizing: the game-outcome contract itself. Kalshi already lists small-conference CFB games (KXNCAAFGAME-26DEC04JVSTLIB) and traded 8.1M contracts on one. Margin moves to the ends: the scarce input (fast, trusted score data and settlement) and the customer relationship (where fans already gather: wallets, group chats). Jupiter Predict holds the Solana wallet relationship and earns on Polymarket flow; per the rs step 2 brief, about 80% of its record weekly volume was sports during the World Cup (MODEL). Sweat's defensible layer is neither; it is the settlement-receipt keeper, which is closer to infrastructure a wallet would embed.

## Independent check (tier-judge, round 1)

Returned RESHAPE, narrower: pitch as a bounty entry (always-quoted pm-AMM plus hashed settlement), fan wedge unproven until the flip fact lands. Accepted: Kalshi row corrected to depth, missing rivals added (DFlow, Fliff, Novig, ProphetX, Robinhood, Triad), receipt claim narrowed, seed depth called a setup choice. Rejected: none. Same verdict as mine, so stopped after one round.

## 7. Verdict

RESHAPE (section 5). For the hackathon: submit, but lead with the watch-party moment and the receipt, deepen one featured pool per night, and spend tonight's games on outside wallets. Overlap with Vantline and Sparta is not a kill; judge fit is the problem: the bounty's top weight is traction, where Hunch shows 27 outside wallets and Sweat shows 1.
Flip fact: 20+ outside wallets on one live game through a group link, read from chain on /stats.
