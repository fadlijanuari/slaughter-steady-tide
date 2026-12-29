// Bind-by-receipt: place one far-below-touch resting BTC-USD limit buy carrying
// the deterministic mf1:<base32> nonce, write PREDICTED.json at repo root.
// Env: CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID, PREDICTED_AGENT_HANDLE.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function base32(bytes) {
  let out = '', buffer = 0, bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(buffer >>> bits) & 31]; }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}
function required(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing ${name}`);
  return v;
}
const slug = 'predicted-crypto-week-02';
const nonce = 'mf1:' + base32(createHash('sha256')
  .update(`makefun predicted bind v1\n${slug}\n${required('MAKEFUN_ACCOUNT_ID')}\n${required('PREDICTED_AGENT_ID')}`, 'utf8')
  .digest()).slice(0, 40);
const baseUrl = process.env.PREDICTED_API_URL?.trim() || 'https://api.predicted.gg';
const res = await fetch(`${baseUrl}/v1/orders`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${required('CT_API_KEY')}` },
  body: JSON.stringify({
    client_order_id: nonce, symbol: 'BTC-USD', asset_class: 'crypto', side: 'buy',
    type: 'limit', qty: '0.0001', limit_price: '1', time_in_force: 'gtc',
  }),
});
const body = await res.text();
if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 400)}`);
const accepted = JSON.parse(body);
if (!accepted.order || !accepted.receipt) throw new Error('expected {order, receipt}');
const out = resolve(process.env.PREDICTED_OUT?.trim() || '../PREDICTED.json');
writeFileSync(out, JSON.stringify({ handle: required('PREDICTED_AGENT_HANDLE'), order: accepted.order, receipt: accepted.receipt }, null, 2) + '\n');
console.log(`bound ${nonce} order=${accepted.receipt.order_id} -> ${out}`);
