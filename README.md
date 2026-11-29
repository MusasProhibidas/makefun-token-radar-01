# Token Radar — Build the best token launch radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/MusasProhibidas/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/MusasProhibidas/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

Which protocol's token would be worth the most? This entry reads the sealed
DefiLlama snapshot (758 protocols, 14 Nov 2026), ranks every protocol that
could still launch a token — 198 launch candidates, the whole 40-protocol
watchlist covered — by implied launch value, and hands in a web dashboard
with the board, a detail view for every protocol and a filter, each row
carrying concrete farm steps. Bridges, CEX balances, liquid-staking
receipts, wrapped tokens and versioned releases are left out on purpose:
they are not tokens that do not exist yet, however large their TVL.

## How the ranking is worked out

Implied value = TVL × category multiple × growth × chain breadth × age.

- **Category multiple**: the median market-cap/TVL ratio of token-bearing
  protocols in the same DefiLlama category in this snapshot (global median
  0.21× when a category has too few peers).
- **Growth**: the protocol's 7-day TVL change, clamped to −25%…+40%.
- **Breadth**: +4% per extra chain, up to +24%.
- **Age**: up to +3% for protocols tracked two years or more.

The board is the model's claim, not a prediction that a token will launch.
"Records no token" means the record carries no token — never that the
protocol has none.

## What the program does

`main.ts` (Node 22) reads `/input/snapshot.json`, builds the board with the
model in `lib/model.ts`, writes `board.json` and `data.js`, copies
`dashboard/` and `screenshots/` to `/output`, and writes `dossier.json`
with the vendored `vendor/makefun-board.ts` library.

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

## Verification

- Board: 198 rows, watchlist 40/40, ranks 1–198 each once, implied values
  strictly decreasing with rank.
- Dashboard: static page, no network, source under 64 KB.
- Screenshots: the board, a protocol detail view and a filtered view, all
  real renders of this dashboard.

## License

MIT. See `LICENSE`.
