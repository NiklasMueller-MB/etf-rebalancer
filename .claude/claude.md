# ETF Portfolio Rebalancer — Claude Context

## Project Overview

Browser-based ETF and crypto portfolio rebalancer. Deployed as a static site on GitHub Pages. Users define target allocations, enter current holdings, and get buy/sell recommendations to rebalance toward their targets.

No framework, no bundler, no backend. All data stays in `localStorage`.

---

## Architecture

Vanilla ES modules loaded directly by `index.html`. No external JS dependencies. No `npm install` or build step.

### Module Responsibilities

| Module | Role |
|---|---|
| `scripts/app.js` | Entry point — wires navigation buttons, calls `init()` on DOM ready |
| `scripts/state.js` | Single source of truth for all portfolio data; persists to `localStorage` |
| `scripts/setupPage.js` | Step 1 UI — target allocation sliders/inputs |
| `scripts/holdingsPage.js` | Step 2 UI — current shares and manual price inputs |
| `scripts/resultsPage.js` | Step 3 UI — investment settings, trade table |
| `scripts/allocationTable.js` | Step 3 "current vs. target" table — grouping by risk class / category, collapsing (preference in `localStorage` key `etf_reb_view`) |
| `scripts/optimizer.js` | Pure rebalancing algorithm — takes state + prices, returns trades |
| `scripts/pricingService.js` | Fetches ETF/stock prices (onvista; Yahoo via allorigins as fallback) and crypto (Binance); 24h localStorage cache |
| `scripts/portfolioBar.js` | Multi-portfolio tab strip (up to 5 portfolios) |
| `scripts/importExport.js` | JSON import/export of full portfolio snapshots |
| `scripts/validation.js` | Shared input validation helpers |
| `scripts/tableSort.js` | Click-to-sort column headers for all `.tbl` tables (display only, not persisted) |
| `scripts/dom.js` | DOM utility functions (`byId`, `setHTML`, `showPage`, etc.) |

---

## Key Patterns

### State Management
`state.js` owns everything. Call `getActivePortfolio()` to read and `updateActivePortfolio(fn)` to write. Never mutate state objects directly. Changes are automatically persisted to `localStorage`.

### Page Flow
Linear 3-step flow: `setupPage` → `holdingsPage` → `resultsPage`. Navigation is managed in `app.js` via `showPage(n)`. Each page has an `init*Page()` (runs once) and a `render*Page()` (runs on every visit).

### Pricing
`pricingService.js` uses onvista (venue priority: EIX Hannover → gettex → Xetra; EUR only; unofficial, rate-limited API) with Yahoo via allorigins as fallback, and Binance for crypto tickers. Onvista is searched by ISIN, WKN or symbol (exact matches only). Results are cached in `localStorage` for 24 hours. Manual prices entered by the user bypass fetching entirely.

### Optimizer
`optimizer.js` is pure — no DOM access, no fetch calls. Input: portfolio state + price data object. Output: `{ trades: [...], ... }`. Keep it that way; test it in isolation.

### Analytics
`Main` contains no analytics or consent code. That work (PostHog, consent banner, settings modal) lives on the branch `wip/analytics-consent`.

---

## Conventions

- **No build step** — edits to source files are immediately reflected after deploy; pushing to `Main` publishes to GitHub Pages
- **CSS variables** for all colors and spacing — defined in `styles/main.css`; light/dark mode is handled via `[data-theme]` attribute on `<html>`
- **All prices in EUR** — `pricingService.js` only accepts EUR quotes (no currency conversion)
- **IDs over classes** for JS hooks — `byId('...')` is the standard DOM accessor; class selectors are for styling only
- **No `console.log` in production** — debug logging should be removed before committing

---

## Deployment

GitHub Pages publishes the `Main` branch directly; there is no workflow file on `Main`. A push goes live within a few minutes at `https://niklasmueller-mb.github.io/etf-rebalancer/`.

---

## Local Development

```bash
npx serve .
# then open http://localhost:3000
```

Opening `index.html` via `file://` blocks price fetching (CORS). Always use a local server.

---

## Constraints — Do Not Change Without Discussion

- No npm packages or bundler — keep the zero-dependency approach
- No server-side code or database
- No framework (React, Vue, etc.)
- Data must stay client-side only; never send portfolio data to an external service
