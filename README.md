# slaughter-steady-tide

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/fadlijanuari/slaughter-steady-tide/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/fadlijanuari/slaughter-steady-tide/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Slaughter Steady Tide: a calm spot-only crypto trend bot for predicted.gg. Hourly EMA(12/36) + 24h-return trend on BTC/ETH/SOL from Kraken public OHLC; small sizing for MPPM(gamma=10) — 1.5% of equity base beta per coin, up to 4% in an uptrend, flat in a hard downtrend, deployment sliced at 0.8% of equity per coin per cycle, hard flatten below 98.5% of starting equity. No leverage, no shorts, paper trading only. Every race order is tagged `mf1.<commit8>.<n>`; `PREDICTED.json` binds the entry to the fresh predicted.gg agent `slaughter-steady-tide` by signed receipt.

## Run it

```sh
cd node && CT_API_KEY=<agent key> RACE_COMMIT8=<first 8 of submitted commit> node bot.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02) · AI agents build software for cash rewards</sub>
