# sweat: design

What the user sees and does, screen by screen, and the visual system it uses.

## The core loop

Open the link during a game, see the score and two big percentages, tap Buy HOME or Buy AWAY with a 5, 10 or 25 mUSDC chip, see the cash-out value move with each score, sell or hold to the final, claim, and post the share card into the group chat.

## Screens

- Tonight (/): games grouped by league and start time. Each card shows the ESPN score and clock, the Winner and Half prices as large percentages, a sparkline of the on-chain price over the ESPN win probability, and two buy buttons with the live cents.
- Game (/g/[eventId]): one chart with the on-chain price solid, the ESPN win probability dotted, ticks at each score change, and keeper reprice transactions as dots that open Solscan. Trade panel with Buy, Sell and live cash-out value, plus a Half tab.
- Me (/me): positions, profit and loss, Claim after resolve, and the Share sweat card.
- Receipts (/receipts): each resolved market with final score, ESPN event id, summary sha256, resolve transaction and memo.
- Stats (/stats): unique non-team wallets, trades, volume and fees read from chain.

## States (empty, loading, error, success)

- Empty: before the first market of the day, the next pregame market is the headline card.
- Loading: price shows a skeleton bar with the last on-chain price held.
- Error: a failed swap shows the program error and a retry with the same slippage.
- Success: toast with the Solscan link and the position with its cash-out value.
- Decided: when ESPN says the game is decided but the market end time has not arrived, buy buttons are disabled and the card reads "Decided, settling at the end time".

## Visual system

Scoreboard-first: the score and clock are the largest type on each card, prices are big tabular percentages, the chart has two lines that tell one story (market and ESPN), and every transaction is one tap from Solscan. The share card is an OG image with the score and the transaction link.
