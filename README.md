# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/CYan0914/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/CYan0914/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for protocols that record no token. Every eligible candidate in the sealed DefiLlama snapshot is priced from its own TVL and the multiples of token-bearing peers in the same category, then shown with the model's held-out error band and a costed farm plan.

## The model

- **Peer multiple.** The category median market-cap/TVL multiple, shrunk toward the universe median so a thin category cannot set the rank.
- **Scale effect.** Within a category, bigger TVL carries a smaller multiple. The slope is fitted across peers, capped at ±0.6 dex so a single peer cannot extrapolate the board.
- **Growth, maturity and chain reach.** Seven-day TVL change, tokenless age and chain count are bounded tilts on the fitted multiple, shown in every valuation bridge and editable in the sandbox.
- **Validation.** Five-fold cross-validation on the token-bearing peers, folds assigned by a stable slug hash. The dashboard reports the held-out median error, its constant-multiple baseline, rank correlation, and the out-of-sample coverage of the P10–P90 band.
- **Token base rate.** The share of records in the category that carry a token, shrunk toward the universe rate, with the raw count beside it. A base rate, not a launch forecast.

## The dashboard

Static and offline: ranked board with sortable columns, chain and category filters, watchlist and TVL floors, CSV export, pinning, hash deep links, side-by-side compare, a model sandbox, the full 758-record coverage audit, and a detail drawer with the valuation bridge, fitted-model notes, token base rate and a farm plan with test capital, gas, time and an unwind rule.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

Open `out/dashboard/index.html` after the program writes `out/data.js`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=5zzmpgda&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
