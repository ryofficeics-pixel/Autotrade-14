# AI Autonomous Trading System — Handover & Technical Blueprint

**Status:** Discovery / architecture agreed; implementation not yet authorized  
**Scope:** Binance Spot + USDⓈ-M Futures, Top-100 universe, Hybrid AI/ML, automatic paper trading  
**Document date:** 25 December 2026  
**Purpose:** Single source of truth for the next AI coding agent. Read this document before auditing or modifying the repository.

---

## 1. Executive Summary

Build an **AI-assisted autonomous crypto paper-trading system** by upgrading the existing Crypto Scanner repository where technically feasible. Do not create a new repository or rewrite working modules before auditing the current codebase.

The system must:
- Scan the top 100 eligible USDT markets independently for Spot and USDⓈ-M Futures.
- Use a hybrid decision stack: deterministic quantitative rules + ML prediction + selective LLM analysis.
- Simulate Spot and Futures execution automatically using live market data.
- Support configurable virtual capital and risk profiles.
- Record every prediction, decision, order, fill, fee, funding payment, position, and outcome.
- Prove performance through realistic backtesting, walk-forward validation, and continuous paper trading.
- Default to **NO TRADE** when data, model confidence, risk, or execution conditions are invalid.

**Critical distinction:** technical feasibility is high; profitable predictive edge is unproven. Do not market model scores as reliable probabilities until calibrated and validated out-of-sample.

## 2. Decisions Already Made

| Area | Decision |
|---|---|
| Product | AI Autonomous Trading System |
| Exchange | Binance first |
| Markets | Spot + USDⓈ-M Futures |
| Universe | Top 100 eligible pairs, selected separately for Spot and Futures |
| Universe ranking | Liquidity/quote volume with spread, depth, market status and data-quality filters; not market cap alone |
| Prediction approach | Hybrid: quantitative + ML + selective LLM |
| Trading mode | Automatic paper trading only |
| Virtual capital | Configurable by user |
| Initial example capital | 400 USDT |
| Initial allocation | 50% Spot / 50% Futures |
| Max open positions | 3 total, initially proposed allocation: up to 2 Spot + 1 Futures |
| Max Futures leverage | 2x |
| Baseline risk per trade | 0.75% of current equity |
| Aggregate open risk | 2.25% maximum, subject to portfolio/correlation checks |
| Daily loss stop | 3% proposed |
| Drawdown pause threshold | 10% proposed |
| Minimum reward/risk | 1.5 proposed |
| Futures margin mode | Isolated in simulator |
| Execution | Internal paper engine as primary; exchange demo/testnet only for integration checks |
| Architecture | Modular monolith first; avoid premature microservices |
| UI | Preserve existing functioning UI; mobile-first |
| Cost | Free-first; control LLM API usage |
| Development process | Waterfall for requirements/architecture/high-risk design; controlled Agile implementation sprints |

These are initial engineering parameters, not proven optimal trading settings. All must be configurable and tested.

## 3. Initial Paper Profiles and Risk Evaluation

### User's original example

- Capital: 400 USDT
- Risk per trade: 2% = 8 USDT
- Maximum positions: 3
- Maximum planned open risk: up to 24 USDT / 6% of initial capital if all three stop at planned risk
- Maximum leverage: 2x
- Spot allocation: 50% = 200 USDT
- Futures allocation: 50% = 200 USDT

Assessment: 2% risk per trade is aggressive for three simultaneous positions, especially where crypto assets are correlated.

### Recommended baseline for initial validation

| Parameter | Baseline |
|---|---:|
| Virtual capital | 400 USDT |
| Spot allocation | 50% / 200 USDT |
| Futures allocation | 50% / 200 USDT |
| Risk per trade | 0.75% of current equity = 3 USDT initially |
| Maximum open positions | 3 |
| Initial split | Up to 2 Spot + 1 Futures |
| Maximum Futures leverage | 2x |
| Aggregate planned open risk | 2.25% / 9 USDT initially |
| Daily loss limit | 3% |
| Drawdown pause | 10% |
| Minimum reward/risk | 1.5 |
| Futures margin mode | Isolated |

### Run three parallel shadow portfolios

Use identical market data, timestamps, candidate signals, and execution assumptions:

| Profile | Risk per trade | Purpose |
|---|---:|---|
| A — Conservative | 0.50% | Lower-volatility benchmark |
| B — Balanced | 0.75% | Recommended baseline |
| C — Aggressive | 2.00% | Compare risk/return; not default |

Do not let one profile influence another. Each needs its own ledger, capital, positions, fees, funding and risk controls.

### Risk-engine requirements

- Position size must derive from allowed monetary risk and stop distance, not AI confidence alone.
- Calculate risk on current equity and include estimated fees/slippage.
- Enforce aggregate portfolio risk, not only per-position risk.
- Detect correlation/concentration; three altcoin positions may represent one directional BTC exposure.
- Separate Spot cash accounting from Futures wallet/margin accounting.
- Do not treat Futures allocation as mandatory margin deployment.
- Implement daily loss stop, drawdown pause, cooldown, kill switch, stale-data protection and restart recovery.
- Simulated liquidation must use mark-price and exchange contract/margin rules as closely as practical.
- Define whether daily loss is measured from start-of-day equity and how unrealized P&L is treated.
- Risk controls must be deterministic and cannot be overridden by an LLM.

## 4. System Architecture

### Logical flow

1. **Binance Data Connectors**
   - Spot REST + WebSocket.
   - USDⓈ-M Futures REST + WebSocket.
   - Public market data first; no exchange trading credentials required for internal paper trading.
2. **Market Universe**
   - Build Spot and Futures lists independently.
   - Filter inactive, unsuitable, illiquid or invalid symbols.
   - Rank eligible USDT pairs by liquidity/quote volume.
   - Apply spread, order-book depth, minimum notional, data completeness and abnormal-volume checks.
   - Refresh on a controlled schedule; preserve historical universe membership for unbiased backtests.
3. **Market Data Normalization**
   - Canonical symbol/instrument identifiers.
   - UTC timestamps.
   - Candle finalization state.
   - Duplicate/out-of-order/stale data detection.
   - Gap detection and recovery.
4. **Feature Engineering**
   - OHLCV, returns, volatility, ATR, RSI, MACD, EMA structure, volume features, relative strength.
   - Futures: funding, open interest, mark price, basis and available positioning metrics.
   - Spread/depth/liquidity features where data quality permits.
5. **Market Regime**
   - Bull, bear, range/sideways, high-volatility, abnormal/event-risk.
   - Regime classifier must be measurable and backtested; avoid arbitrary labels.
6. **Prediction Stack**
   - Deterministic baseline.
   - ML classification: up/down/neutral or target/stop outcome.
   - ML regression/distribution: expected return and uncertainty.
   - Probability calibration.
   - Selective LLM context analysis: news, sentiment, event risk, explanation, contradiction review.
7. **Quant Decision Engine**
   - Candidate ranking.
   - Expected value net of estimated trading costs.
   - Reward/risk and trade horizon.
   - Eligibility checks and NO TRADE.
8. **Portfolio & Risk Engine**
   - Capital allocation, sizing, exposure, correlation, limits, SL/TP.
9. **Two Execution Engines**
   - Spot paper execution.
   - USDⓈ-M Futures paper execution.
10. **Unified Portfolio Ledger**
    - Shared dashboard, separate market accounting.
11. **Backtesting & Performance Lab**
    - Historical simulation, walk-forward, out-of-sample evaluation, profile comparison, model evaluation.
12. **Dashboard & Audit Trail**
    - Positions, equity, P&L, risk, model decisions, costs, errors and operational health.

### Architectural rule

Use a **modular monolith** initially. Do not add Kafka, Kubernetes, Redis, microservices, a second database, or a permanent worker until a measured requirement justifies it.

Vercel/serverless is not suitable for an always-on process by itself. Start with scheduled scans and bounded jobs if compatible with current deployment. Introduce one dedicated worker only when persistent WebSocket monitoring, execution continuity or scheduling requires it. Keep UI hosting separate from long-running worker concerns.

## 5. Market Universe and Data

### Top-100 definition

“Top 100” means the top 100 **eligible** instruments for each market, not necessarily the same 100 symbols.

Spot and USDⓈ-M Futures must have independent rankings and symbol validation. A symbol can qualify in one market but not the other.

Do not rank by market capitalization alone. Use:
- 24h quote volume / liquidity.
- Bid-ask spread.
- Order-book depth and estimated slippage.
- Market status and trading filters.
- Minimum notional and precision constraints.
- Data completeness and abnormal volume checks.

Backtests must use point-in-time universe membership or otherwise account for survivorship bias. Do not backtest today's surviving Top 100 as if those were the historical constituents.

### Data priorities

**Required initially**
- OHLCV at 15m, 1h, 4h.
- Ticker/last price.
- Quote volume.
- Bid/ask spread.
- Exchange instrument filters and trading status.

**Futures-specific**
- Mark price.
- Funding rate and funding history.
- Open interest.
- Contract specifications and margin rules.
- Liquidation-relevant data where available.

**Later / selective**
- Order-book depth and imbalance.
- Long/short ratios.
- News and sentiment feeds.
- On-chain metrics only if a validated strategy requires them.

### Efficient collection

- Use WebSocket for streaming prices/tickers where justified.
- Process finalized candles for candle-based signals; do not accidentally use an unfinished candle as a completed feature.
- Fetch order-book depth only for shortlisted candidates or near-entry validation.
- Poll slower-changing Futures metrics at appropriate intervals.
- Respect Binance request weights, stream limits, reconnect rules and rate limits.
- Cache and normalize shared data; avoid redundant calls for each AI model.

## 6. Hybrid Prediction Design

### Separate the outputs

Never conflate:
1. **Direction probability:** chance of upward/downward movement over a defined horizon.
2. **Expected return/distribution:** expected magnitude and uncertainty.
3. **Trade success probability:** chance of reaching the strategy's TP before SL, after costs and within the specified horizon.

A 70% direction probability is not automatically a 70% chance of a profitable trade.

### Model responsibilities

| Component | Role | Candidate implementation |
|---|---|---|
| Quantitative baseline | Rules, indicators, regime and cost-aware filters | TypeScript/native calculations |
| ML classifier | Direction or TP-before-SL outcome | XGBoost / LightGBM |
| ML regression | Expected return / volatility distribution | XGBoost / LightGBM or validated time-series model |
| Probability calibration | Reliable probabilities | Isotonic / Platt or other validated method |
| LLM analyst | News, event context, sentiment and explanation | AppVerse API gateway or alternative provider |
| Independent reviewer | Identify contradictions and missing context | Optional second LLM; only on shortlisted candidates |
| Risk engine | Enforce deterministic limits | Native code, never LLM-controlled |

### Model evaluation experiment

Run and compare at least:
- Quantitative-only.
- Quantitative + ML.
- Quantitative + ML + LLM.

LLM is retained only if it produces measurable incremental value, such as improved net expectancy, lower drawdown, better event-risk avoidance or improved calibrated decision quality after accounting for API cost and latency.

### Candidate ranking weights

An earlier discussion proposed an illustrative starting score:
- ML: 40%.
- Technical/quantitative: 30%.
- Market regime: 15%.
- AI sentiment/context: 10%.
- Independent review: 5%.

These are **not validated weights** and must not be represented as calibrated probability. Treat them as an experiment only. Prefer out-of-sample learned/calibrated combination or deterministic eligibility gates where appropriate.

### LLM operating rules

- Do not call an LLM for all 100 symbols every few seconds.
- Run local filters first; send only a small shortlist to LLM.
- Use structured JSON output with schema validation.
- Persist provider/model/version, prompt version, timestamp, input references and response.
- Handle timeout, rate limit, malformed output and provider outage.
- LLM cannot place orders, alter risk limits, or bypass NO TRADE.
- Never send exchange API secrets, account credentials or sensitive keys to LLM.
- Keep provider/model adapters replaceable.

## 7. Spot and Futures Execution

Use one shared signal/portfolio framework but separate execution and accounting logic.

### Spot
- Long-only asset purchase/sale.
- Cash and asset inventory accounting.
- Trading fee, spread, slippage, partial fills.
- Reserved cash for open orders.
- No leverage or liquidation.

### USDⓈ-M Futures
- Long and short.
- Isolated margin in initial simulator.
- Leverage cap 2x initially.
- Mark-price-based unrealized P&L and liquidation approximation.
- Funding debits/credits at correct timestamps.
- Contract quantity, tick size, step size, minimum notional and exchange filters.
- Margin reservation, realized/unrealized P&L, fees and liquidation handling.

### Execution realism

The simulator must not assume every order fills at candle close or at the exact signal price. Model:
- Bid/ask spread.
- Slippage based on order size/liquidity.
- Maker/taker fee assumptions.
- Partial fills and order status transitions.
- Latency or conservative fill delay.
- Funding for Futures.
- Stop/target execution behavior and gap risk.

Document assumptions and make fee/slippage settings configurable. Compare optimistic, base and stressed execution assumptions.

### Internal paper engine vs exchange testnet

Internal paper engine is the primary research environment because it allows repeatable multi-strategy portfolios and full control of assumptions. Binance Demo/Testnet is useful for checking API integration and order lifecycle behavior, but it is not a substitute for realistic backtesting or live-market paper simulation.

## 8. Backtesting, Validation and Performance

### Prevent false results

- No look-ahead bias.
- No future candle values in features.
- No use of unfinished candles as completed data.
- No survivorship bias in historical universe.
- No random train/test split for time-series leakage.
- Use chronological train/validation/test and walk-forward.
- Keep a final untouched out-of-sample period.
- Avoid repeated tuning against the final test set.
- Include fees, spread, slippage, funding and realistic fill assumptions.
- Record strategy/model versions for reproducibility.

### Required metrics

- Net P&L after all costs.
- Expectancy per trade.
- Profit factor.
- Win rate and average win/loss.
- Maximum drawdown and duration.
- Sharpe and/or Sortino with clear calculation assumptions.
- Exposure and turnover.
- MAE/MFE.
- Calibration / Brier score / reliability curves where applicable.
- Performance by symbol, market, regime, horizon, direction and profile.
- API spend per candidate and per executed trade.
- Model ablation results.

### Initial validation gates

Proposed gates, to be finalized after baseline data:
- Positive net expectancy out-of-sample.
- Profit factor > 1.2 as an initial target, not a guarantee.
- Drawdown within approved threshold.
- Performance not dependent on one symbol or one short period.
- Robustness under higher fee/slippage assumptions.
- No material degradation across different market regimes.
- Continuous paper trading for at least 8–12 weeks before any live-trading discussion.

Do not claim profitability based on win rate alone. Do not promote to live trading merely because a calendar period has elapsed.

## 9. Dashboard Requirements

Preserve the existing working UI and simplify rather than adding clutter.

Suggested screens:
1. **Overview:** total equity, realized/unrealized P&L, daily loss, drawdown, active positions, system status.
2. **Market Scanner:** separate Spot/Futures Top 100, filters, ranking, regime and candidate status.
3. **AI Analysis:** direction probability, expected return, trade-success probability, model agreement/disagreement, reasons and timestamp.
4. **Paper Positions:** entry, current mark/price, size, margin, SL/TP, fees, funding, P&L and risk.
5. **Trade Journal:** every signal, accepted/rejected decision, order/fill and outcome.
6. **Performance Lab:** compare A/B/C profiles, strategies and model variants.
7. **Settings:** capital, allocation, risk, max positions, leverage, fees, slippage, model/provider, scan intervals and kill switches.

Every AI-generated analysis must show its timestamp and data freshness. Clearly label simulated values as PAPER, not live account balances.

## 10. AppVerse Marketplace / AI Gateway Purchase Discussion

Marketplace discussed: https://appverse.id/marketplace  
AI Gateway product page discussed: https://appverse.id/ai-gateway

An earlier marketplace review identified these vendor-listed options (prices and package details are historical observations from the discussion and **must be reconfirmed on the checkout page before purchase**):

| Package mentioned | Price discussed | Notes |
|---|---:|---|
| Standard PAYG $1 | Rp19,000 | Smallest API connectivity experiment |
| Standard PAYG $3 | Rp56,000 | Small initial balance |
| Coding Plan 1 | Rp69,000 | Mentioned as 13 models / token plan |
| Coding Plan Speed | Rp115,000 | Mentioned as speed-focused DeepSeek plan |
| Mix $5 | Rp100,000 | Mixed model package |
| Mix Premium $10 | Rp190,000 | Larger mixed package |

### Earlier recommendation

Coding Plan 1 at the discussed Rp69,000 was tentatively recommended for model experimentation because it appeared to offer several models. However, **do not treat this as a confirmed purchase recommendation** until AppVerse confirms in writing that the plan:
- Allows use from a custom backend/application, not only supported coding agents.
- Allows market analysis and automated paper-trading workflows.
- Provides API access for all advertised models using the stated API key/endpoint.
- Publishes exact model IDs, endpoint compatibility and concurrency/rate limits.
- Explains per-model quota vs shared quota, expiry, throttling and refund policy.
- Provides clear data retention/privacy terms.

The earlier discussion also considered Standard PAYG $1 (Rp19,000 as quoted) as the lowest-risk way to test connectivity before buying a larger plan.

### AppVerse vendor verification message

> Halo, saya berencana menggunakan paket AI Gateway untuk custom AI trading application (crypto Spot dan Futures) dengan paper trading.
>
> 1. Apakah API key paket ini dapat digunakan langsung dari backend aplikasi custom menggunakan OpenAI-compatible API?
> 2. Apakah penggunaan untuk market analysis, AI prediction, dan automated paper trading diperbolehkan?
> 3. Apakah semua model dalam paket dapat diakses melalui satu API key?
> 4. Apakah tersedia dokumentasi model ID, endpoint, concurrency limit, rate limit, dan kuota masing-masing model?
> 5. Apakah kuota token setiap model terpisah atau shared quota?
> 6. Bagaimana kebijakan data retention, logging, dan penggunaan data request?
>
> Terima kasih.

### AppVerse integration rules

- Use an adapter interface; do not couple core logic to AppVerse-specific model IDs.
- Keep API key in server-side environment variables/secrets.
- Add per-model timeout, retry policy, rate limiting, budget caps and usage logging.
- Validate response schema and treat model output as untrusted.
- Never send exchange secrets to the gateway.
- Test latency, availability, output quality and cost before using in decision workflow.
- Have a no-LLM fallback; core trading simulation must continue safely without AI API.

## 11. Relevant Repositories / References to Evaluate

These are reference candidates, not instructions to copy whole projects. Before adopting code, inspect current maintenance, license, security, compatibility, dependency footprint and integration cost. Prefer studying architecture and tests over copying large subsystems.

### Trading frameworks and execution

| Repository | Why relevant | Recommended use |
|---|---|---|
| https://github.com/ccxt/ccxt | Unified exchange API library | Study/adopt exchange abstraction only if it simplifies Binance integration; verify current support and license |
| https://github.com/freqtrade/freqtrade | Mature crypto bot, strategy framework, backtesting, dry-run and FreqAI | Strong reference for trade lifecycle, strategy interface, dry-run, persistence and FreqAI concepts; do not replace existing app wholesale |
| https://github.com/jesse-ai/jesse | Python trading framework with research/backtest/live concepts | Compare strategy and backtest architecture |
| https://github.com/nautechsystems/nautilus_trader | Event-driven trading engine and simulation architecture | Study order lifecycle, event model and execution simulation; likely heavier than initial project needs |
| https://github.com/hummingbot/hummingbot | Connectors and market-making execution infrastructure | Reference connector lifecycle and market data handling; likely excessive for initial directional strategy |

### Backtesting and quantitative research

| Repository | Why relevant | Recommended use |
|---|---|---|
| https://github.com/polakowo/vectorbt | Vectorized quantitative research/backtesting | Research and rapid strategy comparison; verify current package/license and data assumptions |
| https://github.com/kernc/backtesting.py | Lightweight Python backtesting | Simple benchmark for strategy experiments |
| https://github.com/mementum/backtrader | Event-driven backtesting framework | Study order and portfolio simulation patterns; assess maintenance and integration burden |
| https://github.com/ranaroussi/yfinance | Market data convenience library | Not a primary crypto execution feed; avoid relying on it for Binance market truth |

### ML / strategy research

| Repository | Why relevant | Recommended use |
|---|---|---|
| https://github.com/microsoft/qlib | Quant research, ML workflow and evaluation concepts | Study experiment management and model evaluation; equity-focused and may be heavy |
| https://github.com/microsoft/LightGBM | Gradient boosting ML | Candidate model for tabular market features |
| https://github.com/dmlc/xgboost | Gradient boosting ML | Candidate classifier/regressor baseline |
| https://github.com/hudson-and-thames/mlfinlab | Financial ML research concepts | Read methodology only after checking license/access and implementation suitability; do not assume free-use rights |

### AI gateway / agent orchestration

| Repository | Why relevant | Recommended use |
|---|---|---|
| https://github.com/BerriAI/litellm | Multi-provider LLM proxy and unified API patterns | Compare with AppVerse gateway; only self-host if it solves a real requirement |
| https://github.com/langchain-ai/langchain | LLM integration abstractions | Use selectively; avoid framework adoption if a small provider adapter is enough |
| https://github.com/microsoft/semantic-kernel | AI orchestration patterns | Reference only if multi-step orchestration becomes genuinely necessary |

### Required development workflow references

These are hard requirements for AI-assisted development, subject to compatibility and license checks. Include them in the workflow; do not blindly install them if they are incompatible or add unjustified dependencies.

| Repository | Mandatory role |
|---|---|
| https://github.com/obra/superpowers | Requirements clarification, brainstorming, planning and disciplined implementation workflow |
| https://github.com/steipete/ponytail | Lean coding / minimal implementation discipline; verify the exact repository and current project compatibility before use |
| https://github.com/miqdadbadjuber/anti-slop | UI quality audit and anti-generic-interface review |

Also use Playwright for browser-level regression/audits where the current project stack supports it. Add self-healing tests only if they do not obscure failures or introduce brittle automatic test mutation.

### Repository adoption policy

For every candidate:
1. Confirm canonical repository, current activity and releases.
2. Read LICENSE; no code copying without compatible rights.
3. Check security advisories and dependency health.
4. Compare required runtime/language with current repo.
5. Estimate bundle/runtime/deployment impact.
6. Identify the smallest reusable concept or module.
7. Write a short adoption decision: adopt / reference only / reject, with reasons.
8. Do not add dependencies simply because a repository is popular.

## 12. Suggested Existing Project Layout

Conceptual only; do not force this structure before auditing the current repository.

```text
src/
  market-data/
    binance-spot/
    binance-futures/
    normalization/
  universe/
  features/
  regime/
  prediction/
    baseline/
    ml/
    calibration/
  ai-gateway/
    providers/
    schemas/
  quant-engine/
  risk-engine/
  portfolio/
  execution/
    paper-spot/
    paper-futures/
  backtesting/
  evaluation/
  dashboard/
  shared/
```

Preserve existing naming conventions and working code where possible. Avoid duplicate modules and premature abstraction.

## 13. Implementation Plan and Stop Conditions

### Phase 0 — Repository audit (no feature coding)
- Inspect all branches, current production path, package scripts, dependencies and deployment.
- Map current scanner, indicators, strategies, data sources, storage and UI.
- Run existing tests/build and record baseline.
- Identify duplicate, obsolete and oversized assets; do not delete blindly.
- Map existing backtesting capabilities and known limitations.
- Produce `ARCHITECTURE.md`, `GAP_ANALYSIS.md`, `IMPLEMENTATION_PLAN.md` and update `PROGRESS.md`.
- Recommend keep/modify/remove for each relevant subsystem, with evidence.

**Stop after audit for architecture review if material changes to stack, storage, data provider or repo structure are proposed.**

### Phase 1 — Data and universe
- Binance Spot and USDⓈ-M Futures data adapters.
- Separate eligible Top-100 universe.
- Data normalization, validation, caching, reconnect and rate-limit controls.
- Historical universe snapshots.

### Phase 2 — Quantitative baseline
- Features and market regime.
- Deterministic strategy baseline.
- Cost-aware entry/exit and NO TRADE.
- Reproducible backtest.

### Phase 3 — ML prediction
- Time-series-safe training pipeline.
- Classifier/regressor baselines.
- Calibration and uncertainty.
- Walk-forward evaluation.

### Phase 4 — Selective AI gateway
- AppVerse or alternative provider adapter.
- Candidate-only LLM analysis.
- Structured output validation.
- Budget, rate, latency and outage controls.
- Ablation experiment vs no-LLM baseline.

### Phase 5 — Paper trading
- Separate Spot/Futures simulators.
- Portfolio ledger and configurable profiles.
- Realistic costs, funding and fills.
- Restart recovery, idempotency and audit trail.

### Phase 6 — Performance lab and dashboard
- A/B/C shadow portfolios.
- Model/strategy comparison.
- Performance, calibration and operational metrics.
- UI simplification and accessibility/mobile audit.

### Phase 7 — Continuous validation
- Run 8–12 weeks at minimum as an initial observation period.
- Evaluate multiple regimes and stress assumptions.
- No automatic promotion to live trading.
- Any future live-trading proposal requires a separate explicit approval and security review.

## 14. Non-Negotiable Engineering Rules

1. **Docs first, code second.**
2. GitHub repository is the source of truth.
3. Waterfall for requirements, architecture and high-risk design; controlled Agile sprints for implementation.
4. Do not rewrite functioning modules without evidence.
5. Do not delete files without dependency/reference checks and a documented reason.
6. No unnecessary dependency, plugin, database, infrastructure or paid service.
7. Free-first; measure API and hosting costs.
8. Keep core market/risk/execution logic deterministic and testable.
9. LLM output is untrusted input; validate all schemas.
10. AI cannot bypass risk controls or execute live trades.
11. No look-ahead, survivorship or data leakage in research.
12. Every decision and simulated fill must be auditable and reproducible.
13. Preserve mobile-first usability; apply anti-slop UI review.
14. Include Superpowers, Ponytail and anti-slop in the development workflow, after compatibility/license evaluation.
15. Prefer small, incremental PRs and regression tests.
16. Do not claim profitability without independently reproducible evidence.
17. Never expose secrets in frontend, logs, prompts, source control or LLM requests.
18. Default to NO TRADE on stale data, missing features, model outage, risk breach or uncertain execution state.

## 15. Required Deliverables from the Next AI Coding Agent

Before coding:
- `ARCHITECTURE.md`
- `GAP_ANALYSIS.md`
- `DATA_DICTIONARY.md`
- `RISK_SPECIFICATION.md`
- `BACKTEST_VALIDATION_PLAN.md`
- `APPVERSE_INTEGRATION_REVIEW.md`
- `REPOSITORY_REFERENCE_REVIEW.md`
- `IMPLEMENTATION_PLAN.md`
- `PROGRESS.md`

During implementation:
- Tests for market data normalization and universe selection.
- Tests for position sizing, fees, slippage, funding and portfolio accounting.
- Tests for risk limits, correlation limits, kill switch and restart recovery.
- Backtest reproducibility and leakage checks.
- Model evaluation and ablation report.
- Paper trading audit log and dashboard.

At each phase, report:
- What changed.
- Why it changed.
- Tests run and results.
- Remaining risks.
- Added/removed dependencies and reason.
- Cost/latency impact.
- Next phase and blockers.

## 16. Final Product Principle

Build a trading system that can explain, measure and audit why it trades — and why it refuses to trade.

**The objective is not to maximize AI activity, trade count, win rate screenshots or impressive forecasts. The objective is robust positive net expectancy under realistic costs and risk, demonstrated out-of-sample and in continuous paper trading.**

## 17. Research Notes and Source Verification (25 December 2026)

The following links were checked during preparation. Repository status, licenses, package availability and vendor terms can change; re-check before adoption or purchase.

### AppVerse current listing

- [AppVerse AI Gateway](https://appverse.id/ai-gateway)
- [AppVerse AI Gateway integration guide](https://appverse.id/ai-gateway/integrasi)
- [AppVerse Coding Plan explanation](https://appverse.id/ai-gateway/token-plan/info/mengenal-paket-coding-plan)
- Current search-indexed listing showed 23 models overall, 20 in Token Plan, starting at Rp19,000. Coding Plan 1 was listed at Rp69,000 (discounted from Rp75,000) and advertised as covering 13 models. Examples of displayed quota included approximately 666 million tokens for hy4flash, 166 million for glm-5.3-flash, and 133 million for deepseek-v4.1-flash-1017. These are vendor-listed estimates, not independently benchmarked usable context or guaranteed throughput. Reconfirm exact package quota, model IDs and terms in the live account/checkout UI.
- The integration guide displayed `https://ai.appverse.id/v1` for OpenAI Chat Completions integrations. Do not assume every API feature or model supports the same protocol; verify the exact endpoint, model ID, streaming, JSON/schema mode, context limit and concurrency before integration.
- Vendor marketing statements such as no rate limit, no peak-hour restriction, no data retention or no expiry must be verified in current written terms and by practical tests. Do not treat marketing statements as a service-level guarantee.
- AppVerse source pages: https://appverse.id/ai-gateway, https://appverse.id/ai-gateway/integrasi, https://appverse.id/ai-gateway/token-plan/info/mengenal-paket-coding-plan

### Repository reference verification

- [CCXT](https://github.com/ccxt/ccxt): repository describes unified REST/WebSocket exchange APIs across 100+ venues and lists MIT license. Strong candidate for exchange abstraction, but inspect Binance-specific feature coverage and current dependency footprint before adding.
- [Freqtrade](https://github.com/freqtrade/freqtrade) and [FreqAI documentation](https://www.freqtrade.io/en/2026.3/freqai/): especially useful references for dry-run, strategy lifecycle, ML feature engineering, model retraining and backtesting. Study architecture; do not transplant the whole framework into the existing Next.js app without a clear reason.
- [NautilusTrader](https://github.com/nautechsystems/nautilus_trader): Rust-native, event-driven trading engine with simulation/backtesting and multi-venue concepts. Excellent reference for order/event architecture, but likely too heavy for the first implementation. Its current docs distinguish stable v1 and v2 release-candidate installation; do not adopt an RC for production.
- [VectorBT](https://github.com/polakowo/vectorbt): useful for fast research and strategy comparisons. Its repository describes a fair-code license: Apache 2.0 with Commons Clause. Review the exact license and commercial-use implications before embedding or distributing it in a product; use as a research reference if uncertain.
- [LiteLLM](https://github.com/BerriAI/litellm): unified interface / proxy patterns for many LLM providers, with cost tracking, guardrails, load balancing and logging. Compare its operational overhead with a small custom provider adapter and AppVerse gateway; do not self-host just because it exists.
- [Superpowers](https://github.com/obra/superpowers): agentic development methodology; MIT license shown by repository. Required workflow reference.
- [anti-slop](https://github.com/miqdadbadjuber/anti-slop): AI-agent quality rules for UI, copy, accessibility, mobile layout and code comments; repository shows MIT license. Required UI/code quality gate where relevant.
- [Ponytail](https://github.com/steipete/ponytail): required by the project owner's established AI-development workflow, but exact repository identity, current availability, license and compatibility were not independently confirmed in this research pass. Verify before installing or relying on it; do not substitute a similarly named repository.

### Research sources

- AppVerse current gateway listing: https://9router.id/ (search result surfaced the AppVerse gateway listing and model/package details; verify domain/checkout identity before payment).
- AppVerse article and plan details: https://appverse.id/blog/5-tempat-beli-token-ai-murah-untuk-api
- CCXT repository: https://github.com/ccxt/ccxt
- FreqAI docs: https://www.freqtrade.io/en/2026.3/freqai/
- NautilusTrader repository: https://github.com/nautechsystems/nautilus_trader
- VectorBT repository/license: https://github.com/polakowo/vectorbt
- LiteLLM repository: https://github.com/BerriAI/litellm
- Superpowers repository: https://github.com/obra/superpowers
- anti-slop repository: https://github.com/miqdadbadjuber/anti-slop

### Refined adoption priority

1. **Study first:** Freqtrade/FreqAI for dry-run, backtesting and ML lifecycle; CCXT for exchange adapter patterns; anti-slop and Superpowers for development workflow.
2. **Use selectively:** AppVerse AI Gateway after written compatibility confirmation and a small API test; XGBoost/LightGBM libraries after a baseline dataset and validation design exist.
3. **Reference only initially:** NautilusTrader for event-driven engine design; VectorBT for research after license review; LiteLLM for gateway patterns unless multi-provider operations become complex enough to justify it.
4. **Do not add all of them.** The goal is to learn from proven patterns while keeping the existing project lean.
