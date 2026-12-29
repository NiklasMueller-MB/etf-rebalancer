// ---------------------------------------------------------------------------
// pricingService.js
//
// ETF / stock prices:
//  1. onvista (CORS-enabled, no key, unofficial API, delayed quotes).
//     Venue priority: Hannover (European Investor Exchange) → gettex → Xetra.
//     EUR quotes only.
//  2. Yahoo Finance via allorigins as a fallback (EUR quotes only).
//
// Crypto (Binance) is direct — Binance has open CORS headers.
// ---------------------------------------------------------------------------

const T = 8_000; // request timeout ms
const PRICE_CACHE_KEY = 'etf_reb_price_cache';
const CACHE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

// ── price cache management ─────────────────────────────────────────────────────
function getPriceCache() {
  try {
    const cached = localStorage.getItem(PRICE_CACHE_KEY);
    return cached ? JSON.parse(cached) : {};
  } catch {
    return {};
  }
}

function savePriceCache(cache) {
  try {
    localStorage.setItem(PRICE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage errors
  }
}

function isCacheValid(timestamp) {
  return Date.now() - timestamp < CACHE_DURATION_MS;
}

function getCachedPrice(source, ticker) {
  const cache = getPriceCache();
  const entry = cache[`${source}:${ticker}`];
  if (entry && isCacheValid(entry.timestamp)) {
    return entry.data;
  }
  return null;
}

function setCachedPrice(source, ticker, priceData) {
  const cache = getPriceCache();
  cache[`${source}:${ticker}`] = {
    data: priceData,
    timestamp: Date.now()
  };
  savePriceCache(cache);
}

// ── cache export/import functions ──────────────────────────────────────────────
export function exportPriceCache() {
  const cache = getPriceCache();
  return {
    priceCache: cache,
    exportDate: new Date().toISOString()
  };
}

export function importPriceCache(priceData) {
  if (!priceData || !priceData.priceCache) {
    return;
  }
  
  try {
    // Only import cache entries that are still valid
    const cache = priceData.priceCache;
    const validEntries = {};
    
    for (const [ticker, entry] of Object.entries(cache)) {
      if (entry && entry.data && isCacheValid(entry.timestamp)) {
        validEntries[ticker] = entry;
      }
    }
    
    if (Object.keys(validEntries).length > 0) {
      savePriceCache(validEntries);
    }
  } catch (error) {
    console.warn('Failed to import price cache:', error);
  }
}

// ── tiny helper ─────────────────────────────────────────────────────────────
function sig() { return AbortSignal.timeout(T); }

async function getJson(url, options = {}) {
  const r = await fetch(url, { signal: sig(), ...options });
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).hostname}`);
  return r.json();
}

// ── onvista ─────────────────────────────────────────────────────────────────
const ONVISTA = 'https://api.onvista.de/api/v1/instruments';
const VENUES = [
  { code: 'HAN', name: 'EIX Hannover' },
  { code: 'TRO', name: 'gettex' },
  { code: 'GER', name: 'Xetra' },
];
const MAX_QUOTE_AGE_MS = 5 * 24 * 60 * 60 * 1000; // covers long weekends
const MAX_SPREAD = 0.02;
const RETRY_DELAY_MS = 1500;
const CONCURRENCY = 3; // onvista answers bursts with HTTP 429

// Yahoo tickers whose symbol differs from the German exchange symbol
const TICKER_ISIN = {
  'IFSW.MI': 'IE00BZ0PKT83',
  'WSML.L':  'IE00BF4RFH31',
  'XESC.MU': 'LU0380865021',
  'EMIM.AS': 'IE00BKM4GZ66',
  'MA13.PA': 'LU1829219556',
};

const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const WKN_RE  = /^[A-Z0-9]{6}$/;

async function getOnvista(path) {
  try {
    return await getJson(`${ONVISTA}${path}`);
  } catch {
    // one retry: rate limit (429) or a transient network error
    await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    return getJson(`${ONVISTA}${path}`);
  }
}

// Finds the instrument for an ISIN, WKN or exchange symbol. Only exact matches
// count: onvista's search is fuzzy and would otherwise return other securities.
async function resolveInstrument(ticker, isin) {
  const t = ticker.trim().toUpperCase();
  let field = 'symbol';
  let value = t.split('.')[0];

  if (ISIN_RE.test(t))                  { field = 'isin'; value = t; }
  else if (TICKER_ISIN[t])              { field = 'isin'; value = TICKER_ISIN[t]; }
  else if (isin && ISIN_RE.test(isin))  { field = 'isin'; value = isin; }
  else if (WKN_RE.test(t) && /\d/.test(t)) { field = 'wkn'; }

  const key = `instrument:${field}:${value}`;
  const known = getPriceCache()[key];
  if (known) return known.data; // identifiers do not change, so no expiry

  const data = await getOnvista(`/search/facet?perType=5&searchValue=${encodeURIComponent(value)}`);
  const hit = (data.facets || [])
    .flatMap(f => f.results || [])
    .find(r => r[field] === value && r.isin && (r.entityType === 'FUND' || r.entityType === 'STOCK'));
  if (!hit) throw new Error(`onvista: no exact match for ${value}`);

  const instrument = { isin: hit.isin, type: hit.entityType };
  setCachedPrice('instrument', `${field}:${value}`, instrument);
  return instrument;
}

function isFresh(datetime) {
  return Date.now() - Date.parse(datetime) < MAX_QUOTE_AGE_MS;
}

function venuePrice(q) {
  const { bid, ask, last } = q;
  if (bid > 0 && ask >= bid && (ask - bid) / bid <= MAX_SPREAD && isFresh(q.datetimeBid)) {
    return Math.round((bid + ask) / 2 * 10_000) / 10_000;
  }
  return last > 0 && isFresh(q.datetimeLast) ? last : null;
}

async function fetchViaOnvista(ticker, isin) {
  const inst = await resolveInstrument(ticker, isin);
  const data = await getOnvista(`/${inst.type}/ISIN:${inst.isin}/snapshot`);
  const quotes = data.quoteList?.list || [];

  for (const venue of VENUES) {
    const q = quotes.find(x => x.market?.codeExchange === venue.code && x.isoCurrency === 'EUR');
    const price = q ? venuePrice(q) : null;
    if (price === null) continue;
    return {
      price,
      avgHigh: q.high > price ? q.high : price, // day's high on that venue
      avgLow: q.low > 0 && q.low < price ? q.low : price,
      currency: 'EUR',
      venue: venue.name,
    };
  }
  throw new Error('onvista: no current EUR quote on EIX, gettex or Xetra');
}

// ── Fallback: Yahoo Finance v8/chart via allorigins ─────────────────────────
async function fetchViaAllorigins(ticker) {
  const target =
    `https://query2.finance.yahoo.com/v8/finance/chart/` +
    `${encodeURIComponent(ticker)}?interval=1d&range=14d&includePrePost=false`;
  const o = await getJson(`https://api.allorigins.win/get?url=${encodeURIComponent(target)}`);
  if (!o.contents) throw new Error('allorigins: empty contents');
  return JSON.parse(o.contents);
}

// ── Parse Yahoo v8/chart response ───────────────────────────────────────────
function parseChart(data, ticker) {
  if (data?.chart?.error)
    throw new Error(data.chart.error.description || 'Yahoo chart error');
  const res = data?.chart?.result?.[0];
  if (!res) throw new Error(`no chart result for ${ticker}`);
  const q   = res.indicators.quote[0];
  const cl  = q.close.filter(x => x != null);
  const hi  = q.high.filter(x => x != null);
  const lo  = q.low.filter(x => x != null);
  if (!cl.length) throw new Error('no close prices');
  const p  = cl[cl.length - 1];
  const h3 = hi.slice(-3);
  const l3 = lo.slice(-3);
  let aH   = h3.length ? h3.reduce((a, v) => a + v, 0) / h3.length : p;
  let aL   = l3.length ? l3.reduce((a, v) => a + v, 0) / l3.length : p;
  if (aL > p) aL = p;
  if (aH < p) aH = p;
  if (res.meta.currency !== 'EUR') throw new Error(`Yahoo quotes ${ticker} in ${res.meta.currency}, not EUR`);
  return { price: p, avgHigh: aH, avgLow: aL, currency: 'EUR', venue: 'Yahoo' };
}

// ── Main ETF / stock fetch ──────────────────────────────────────────────────
export async function fetchMarketPrice(ticker, isin) {
  const cacheId = `${ticker}|${isin || ''}`;
  const cached = getCachedPrice('market', cacheId);
  if (cached) return cached;

  let result;
  try {
    result = await fetchViaOnvista(ticker, isin);
  } catch (primary) {
    try {
      result = parseChart(await fetchViaAllorigins(ticker), ticker);
    } catch (fallback) {
      throw new Error(`[onvista] ${primary.message} · [yahoo] ${fallback.message}`);
    }
  }
  setCachedPrice('market', cacheId, result);
  return result;
}

// ── Binance — direct, no proxy needed ───────────────────────────────────────
export async function fetchBinancePrice(symbol) {
  // Check cache first
  const cached = getCachedPrice('binance', symbol);
  if (cached) {
    return cached;
  }

  let tr, kr;
  try {
    [tr, kr] = await Promise.all([
      fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`, { signal: sig() }),
      fetch(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1d&limit=7`, { signal: sig() }),
    ]);
  } catch (e) {
    throw new Error(`Binance network error (${symbol}): ${e.message}`);
  }
  if (!tr.ok) throw new Error(`Binance ticker HTTP ${tr.status} for ${symbol}`);
  if (!kr.ok) throw new Error(`Binance klines HTTP ${kr.status} for ${symbol}`);
  const tk = await tr.json();
  const kl = await kr.json();
  const p  = parseFloat(tk.price);
  if (isNaN(p)) throw new Error(`Binance non-numeric price for ${symbol}`);
  const l3 = kl.slice(-3);
  let aH = l3.length ? l3.reduce((a, k) => a + parseFloat(k[2]), 0) / l3.length : p;
  let aL = l3.length ? l3.reduce((a, k) => a + parseFloat(k[3]), 0) / l3.length : p;
  if (aL > p) aL = p;
  if (aH < p) aH = p;

  const result = { price: p, avgHigh: aH, avgLow: aL, currency: 'EUR' };
  setCachedPrice('binance', symbol, result);
  return result;
}

// ── fetchAllPrices — main entry point ───────────────────────────────────────
export async function fetchAllPrices(etfs) {
  if (!etfs || !etfs.length) {
    return { pricesById: {}, hiById: {}, loById: {}, currenciesById: {}, infoLines: [], failedFetches: [], hasErrors: false };
  }
  const pricesById     = {};
  const hiById         = {};
  const loById         = {};
  const currenciesById = {};
  const infoLines      = [];
  const failedFetches  = [];

  const queue = [...etfs];
  const worker = async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      if (!e.ticker && e.rf) {
        pricesById[e.id]     = 1;
        hiById[e.id]         = 1;
        loById[e.id]         = 1;
        currenciesById[e.id] = 'EUR';
        infoLines.push(`${e.name}: cash (€1.00)`);
        continue;
      }
      try {
        const r = e.cr
          ? await fetchBinancePrice(e.ticker)
          : await fetchMarketPrice(e.ticker, e.isin);
        pricesById[e.id]     = r.price;
        hiById[e.id]         = r.avgHigh;
        loById[e.id]         = r.avgLow;
        currenciesById[e.id] = r.currency;
        infoLines.push(
          `${e.name} (${e.ticker}): €${r.price.toFixed(2)}${r.venue ? ` ${r.venue}` : ''}` +
          ` · buy ≤€${r.avgLow.toFixed(2)} · sell ≥€${r.avgHigh.toFixed(2)}`
        );
      } catch (err) {
        // collect and continue with the other assets
        failedFetches.push({ etf: e, error: err.message });
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // If there are failed fetches, throw an error with details
  if (failedFetches.length > 0) {
    const errorDetails = failedFetches.map(f => 
      `${f.etf.name} (${f.etf.ticker}): ${f.error}`
    ).join('\n');
    
    // Still return partial results, but include failed fetches info
    return { 
      pricesById, 
      hiById, 
      loById, 
      currenciesById, 
      infoLines, 
      failedFetches,
      hasErrors: true,
      errorMessage: `Could not fetch prices for:\n${errorDetails}`
    };
  }

  return { pricesById, hiById, loById, currenciesById, infoLines, failedFetches: [], hasErrors: false };
}
