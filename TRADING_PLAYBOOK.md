# Trading Playbook

Standing rules for Robby and any AI session doing research or trade ideas for Dallin. Read this before posting an
idea. It sits beside the dashboard's hard limits (see `docs/robby-api.md`); where the two disagree, the code's limits win.

Last updated: Thu, Dec 24, 2026. Rules take effect Week 3, Mon, Dec 28, 2026.

## Accounts

- `alpaca_paper` ($100k paper book) and `alpaca_paper_1k` ($1k paper book) are the only accounts the dashboard can trade.
  Per-order caps live in Vercel env vars (`ALPACA_PAPER_MAX_ORDER_USD`, `ALPACA_PAPER_1K_MAX_ORDER_USD`).
- The Robinhood accounts (`mcp`, `individual`) are advice only. Ideas for them are never executed.
- Every order still needs Dallin's confirm tap. Nothing in this playbook changes that.

## 1. Strategy rules (from Week 3)

- **Cash only, no margin.** Both paper books deploy free cash down toward ~$0, never below. Alpaca paper accounts are
  margin accounts by default, so sizing must check `cash`, not `buying_power`.
- **$1k day trading:** watchlist of liquid $30–$60 names plus `TQQQ`. Day trades are strictly intraday and flat by
  the close; `TQQQ` is never held overnight.
- **$1k swing sleeve:** 2–3 higher-momentum leaders at most.
- **Intraday risk on $1k:** $10–$15 per trade, only on high-volume catalyst setups.
- **Swing sizing:** size stock swings for 1.3–1.5× normal overnight gap risk, or use defined-risk options
  (long calls/puts, debit spreads) so the loss floor is hard.
- **Options:** defined risk only. Max loss is the premium paid.

## 2. Research discipline (every new stock, swing or options call)

1. **Multi-source check.** Alpha Vantage is a lead and signal source, never the single source of truth. Cross-check
   against Alpaca market data and news, earnings and filings, WSJ, Barron's, MarketWatch, IBD, and sentiment.
2. **Pre-mortem.** Write the bear case and the specific early signal that invalidates the thesis.
3. **Source and date stamps** on every key figure (price, EPS, rating, buy point).
4. **Correlation and beta check** against current holdings before adding correlated exposure.
5. **No blind price-only signals.** Mechanical breakout and pullback rules lost money out of sample (see section 3).

## 3. What the backtests showed (Week 2)

Walk-forward backtester, Yahoo Finance data, 60/40 chronological in-sample / out-of-sample split, slippage 5 bps on
swings and 10 bps intraday, cash-only sizing, hard stops, flat at end of day. The code lives in Dallin's other
workspace (`/workspace/robby/backtester/`), not in this repo.

**Swing, out of sample, Mar 12 – Dec 24, 2026** (SPY +11.40%, QQQ +13.42%)

| Strategy | Return | With regime filter |
|---|---|---|
| Price-only breakouts | -6.17% | -5.73% |
| Pullbacks | -6.23% | -4.50% |

8 of 27 breakout exits gapped through their stops overnight.

**Intraday, out of sample, Nov 20 – Dec 24, 2026, 15-minute bars** (SPY +3.97%, QQQ +6.65%)

| Strategy | Result |
|---|---|
| $1k VWAP pullback | +0.81% (+0.24R, 25 trades); lost -0.18R in sample, so treat as noise |
| Opening range breakout, $1k | -0.70% |
| Opening range breakout, broad leaders | -0.52% |

**Takeaway:** no strategy tested so far beats buy-and-hold SPY. Until one does out of sample, treat full deployment
as a learning exercise on paper, not as a plan for real money.

## 4. Portfolio risk snapshot (Dec 24, 2026)

From `portfolio_risk.py` (other workspace).

- **1-year beta vs SPY:** $100k stock/ETF sleeve 1.18 (about 1.29 counting options); $1k sleeve 1.78 (about 1.94
  counting options).
- **Tech weight:** $100k at 24.3%, right at the 25% cap. $1k at 42.2%.
- **High-correlation clusters, 90-day r ≥ 0.70:** Semis/AI/Space (`NVDA`, `AVGO`, `TSM`, `AMD`, `RKLB`);
  Crypto/Fintech (`COIN`, `HOOD`, `SOFI`). Treat each cluster as one position for sizing.
- **Independent movers:** `TSLA`, `VST`, `ORCL`, `HNGE`, `PLTR`, `META`, `MSFT`.
- **Week 3 factor scores:** Tier A `AVGO` 0.74, `PLTR` 0.69, `HNGE` 0.68. Tier B `META` 0.65, `VST` 0.57,
  `MSFT` 0.55, `TSM` 0.54. Use the score to rank and filter, not to time entries.

## 5. Tools: adopted and skipped

- **Market-data APIs** (NB Data overview): keep multiple sources and cache in Supabase so free tiers last.
- **LSTM price prediction** (Alpha Vantage tutorial): skipped. Predicting tomorrow's close from recent closes mostly
  echoes today's price; it looks accurate on a chart and gives no directional edge.
- **Alpha Academy:** adopted the key quantitative factors (momentum, quality, valuation, size, beta) for the scorecard.
- **TauricResearch/TradingAgents:** CLI not installed (needs a Tauric API key). Borrowed the pre-mortem, source
  stamps and correlation math.
- **alpacahq CLI:** not installed (alpha preview, no trade guardrails, raw keys on disk). Its option-chain and
  screener data are served read-only by the dashboard instead (PR #59: `/api/robby/v1/alpaca/options`,
  `/api/robby/v1/alpaca/screener`).

## 6. Review notes (Claude, Dec 24, 2026)

Points to settle before any of this moves to real money:

- **Pattern day trader rule.** Under $25k equity, a margin account is limited to 3 day trades in any 5 business days,
  and Alpaca enforces it on paper too. Strict intraday `TQQQ` trading on the $1k book will hit it quickly. A cash
  account avoids the PDT rule but must wait for funds to settle before reusing them.
- **`TQQQ` is 3× QQQ.** Count it as three times QQQ exposure in the beta and correlation checks. On a sleeve already
  at 1.78 beta and 42% tech, it concentrates the book further.
- **Full deployment vs. the evidence.** Every mechanical strategy tested lost to SPY out of sample. Before live money,
  keep a 10–20% cash buffer until a strategy beats SPY out of sample.
- **Live money stays small** at first, and every live order still goes through the confirm tap and per-order cap.
