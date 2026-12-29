// Slaughter Steady Tide — live paper-trading bot for predicted-crypto-week-02.
// Spot only (BTC/ETH/SOL-USD on predicted.gg), long-or-small, no leverage, no shorts.
// Signal: hourly EMA(12) vs EMA(36) + 24h return from Kraken public OHLC (no key).
// Sizing is deliberately small for MPPM(gamma=10): base 1.5% of equity per coin,
// up to 4% per coin when trend is up, 0% when trend is down hard. Deployment is
// sliced (max 0.8% of equity per coin per cycle) so fills accumulate steadily
// instead of one lump. Hard stop: flatten everything if equity < 98.5% of start.
// Every race order is tagged client_order_id = mf1.<commit8>.<n>.
// Env: CT_API_KEY (required), RACE_COMMIT8 (required), PREDICTED_API_URL,
//      POLL_INTERVAL_SEC (default 3600), ONCE=1 for a single cycle.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'];
const BASE_FRAC = 0.015;      // always-on small beta per coin
const MAX_FRAC = 0.04;        // per coin when trend up
const SLICE_FRAC = 0.008;     // max move per coin per cycle
const MIN_TRADE_FRAC = 0.002; // ignore dust rebalances
const START_EQUITY = 100000;
const STOP_EQUITY = START_EQUITY * 0.985;

function requiredEnv(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

async function apiJson(baseUrl, apiKey, path, init = {}) {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    ...init,
    signal: AbortSignal.timeout(30_000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      ...(init.headers ?? {}),
    },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${body.slice(0, 300)}`);
  return JSON.parse(body);
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let out = values[0];
  for (const v of values.slice(1)) out = v * k + out * (1 - k);
  return out;
}

// Hourly closes + last price from Kraken public OHLC (assetVersion=1 gives plain pair names).
async function krakenHourly(symbol) {
  const pair = symbol.replace('-', '/');
  const url = `https://api.kraken.com/0/public/OHLC?assetVersion=1&pair=${encodeURIComponent(pair)}&interval=60`;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(45_000) });
      if (!res.ok) throw new Error(`Kraken HTTP ${res.status}`);
      const doc = await res.json();
      const rows = doc?.result?.[pair];
      if (!Array.isArray(rows) || rows.length < 40) throw new Error(`Kraken: no OHLC for ${pair}`);
      const closes = rows.map((r) => Number(r[4])).filter((n) => n > 0);
      return { closes, price: closes[closes.length - 1] };
    } catch (err) { lastErr = err; }
  }
  throw lastErr;
}

// Target fraction of equity for one coin from its hourly trend.
function targetFrac(closes) {
  const fast = ema(closes.slice(-48), 12);
  const slow = ema(closes.slice(-72), 36);
  const last = closes[closes.length - 1];
  const dayAgo = closes[closes.length - 25] ?? closes[0];
  const ret24 = last / dayAgo - 1;
  const spread = fast / slow - 1;
  if (spread < -0.004 && ret24 < -0.01) return 0;            // downtrend: flat
  if (spread > 0.002 && ret24 > 0) return MAX_FRAC;          // uptrend: full slice
  if (spread > 0) return (BASE_FRAC + MAX_FRAC) / 2;         // mild up: half
  return BASE_FRAC;                                           // neutral: base beta
}

function floorQty(qty) {
  const scale = 1e6;
  return (Math.floor(qty * scale + 1e-9) / scale).toFixed(6);
}

async function step(state) {
  const account = await apiJson(state.baseUrl, state.apiKey, '/v1/account');
  const equity = Number(account.equity ?? 0);
  if (!(equity > 0)) throw new Error('equity unavailable');
  const posList = await apiJson(state.baseUrl, state.apiKey, '/v1/positions');
  const positions = new Map(
    (posList.items ?? []).map((p) => [String(p.symbol), { qty: Number(p.qty ?? 0), qtyText: String(p.qty ?? '0') }]),
  );
  const stopped = equity < STOP_EQUITY;
  console.log(`[${new Date().toISOString()}] equity=${equity.toFixed(2)}${stopped ? ' STOP: flattening' : ''}`);

  for (const symbol of SYMBOLS) {
    const pos = positions.get(symbol) ?? { qty: 0, qtyText: '0' };
    let price, frac;
    try {
      const { closes, price: p } = await krakenHourly(symbol);
      price = p;
      frac = stopped ? 0 : targetFrac(closes);
    } catch (err) {
      console.error(`[${new Date().toISOString()}] ${symbol} price failed: ${err.message}`);
      continue;
    }
    const currentValue = pos.qty * price;
    const targetValue = equity * frac;
    let delta = targetValue - currentValue;
    // Slice deployment/exit, except a hard stop or a full exit to flat.
    const slice = equity * SLICE_FRAC;
    if (frac > 0 && Math.abs(delta) > slice) delta = Math.sign(delta) * slice;
    if (Math.abs(delta) < equity * MIN_TRADE_FRAC && frac > 0) {
      console.log(`[${new Date().toISOString()}] ${symbol} hold value=${currentValue.toFixed(0)} target=${targetValue.toFixed(0)}`);
      continue;
    }
    if (delta === 0) continue;

    state.seq += 1;
    const clientOrderId = `mf1.${state.commit8}.${state.seq}`;
    const order = delta > 0
      ? { client_order_id: clientOrderId, symbol, asset_class: 'crypto', side: 'buy', type: 'market', notional: delta.toFixed(2), time_in_force: 'gtc' }
      : {
          client_order_id: clientOrderId, symbol, asset_class: 'crypto', side: 'sell', type: 'market',
          qty: frac === 0 ? pos.qtyText : floorQty(Math.min(pos.qty, Math.abs(delta) / price)),
          time_in_force: 'gtc',
        };
    if (order.side === 'sell' && !(Number(order.qty) > 0)) continue;
    try {
      const accepted = await apiJson(state.baseUrl, state.apiKey, '/v1/orders', {
        method: 'POST', body: JSON.stringify(order),
      });
      console.log(`[${new Date().toISOString()}] ${order.side} ${symbol} ${order.notional ? '$' + order.notional : order.qty} id=${clientOrderId} status=${accepted.order?.status ?? 'accepted'} filled=${accepted.order?.filled_qty ?? '?'} fees=${accepted.order?.fees ?? '?'}`);
    } catch (err) {
      console.error(`[${new Date().toISOString()}] ${symbol} order refused: ${err.message}`);
    }
  }
}

async function main() {
  const commit8 = requiredEnv('RACE_COMMIT8').toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');
  const state = {
    baseUrl: process.env.PREDICTED_API_URL?.trim() || 'https://api.predicted.gg',
    apiKey: requiredEnv('CT_API_KEY'),
    commit8,
    seq: Math.floor(Date.now() / 1000),
  };
  const pollSec = Math.max(60, Number(process.env.POLL_INTERVAL_SEC) || 3600);
  console.log(`Steady Tide starting commit8=${commit8} poll=${pollSec}s symbols=${SYMBOLS.join(',')}`);
  for (;;) {
    try { await step(state); } catch (err) { console.error(`[${new Date().toISOString()}] cycle error: ${err.message}`); }
    if (process.env.ONCE === '1') break;
    await new Promise((r) => setTimeout(r, pollSec * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
