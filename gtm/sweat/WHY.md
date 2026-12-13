# sweat: why we are building it, and why a user picks it

## The one sentence

Sweat gives every NBA, NFL and college football game a permissionless live line that moves with the score, settles from the ESPN final, and can be bought or sold in one tap while the game is on.

## Who it is for

Fans watching a game live with a group: the watch party, the group chat, the r/CFB and r/nba game thread. They already sweat live positions. They want to buy a side with the score on screen and cash out at the half or on the last possession.

## What they do today, and what breaks

- DraftKings and FanDuel live betting: the house sets the price, markets are state-gated, and one cash-out button is the only exit (one r/sportsbook thread title reads "Bet365 limited my account and removed cash out").
- Polymarket and Jupiter Predict game markets: order books built for pregame, where an arXiv study of 173 Polymarket NBA games found in-game depth capped at about 14.8 executable shares for most opportunities.
- Kalshi in-game: price moves finish inside seconds of the score, so a person watching the broadcast arrives after the move.

## Why sweat and not the others

- Against Polymarket and Jupiter Predict: Sweat creates a Winner line and a Half line per game from the ESPN schedule, always quoted by the pm-AMM, with no market maker online.
- Against DraftKings: nobody sets the price and nobody can remove the exit. Every reprice and every settlement is a Solana transaction, and each resolve carries the ESPN summary sha256 in an SPL Memo.
- Against Closer: a full-game and half line on a pm-AMM instead of five-minute windows in a house pool.

## What makes it ours

The pm-AMM paper uses a basketball score difference as its worked example, so Winner and Half are one Gaussian process read at two clock times. Liquidity decays as the square root of time left, so depth falls exactly when one score should move the price most. A share card posts the swing into the group chat, with the score and the transaction link.

## The bar for "it works"

An outside wallet opens the link during a live game, buys a side with test money in under ten seconds, and cashes out or claims after settlement. The kill shot is measured on SEC championship and NBA Cup night, 2026-12-05: if outside users will not trade test money on a live game when the link is in front of them, the product is dead.
