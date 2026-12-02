// Test helpers: Keepa answers built by hand, served by a fake `fetch` (the
// tests never touch the network).

export const ASIN_A = 'B08N5WRWNW';
export const ASIN_B = 'B07XJ8C8F5';

// Index 1 = the "new" price type (the default `price_type`).
const NEW = 1;

/**
 * A Keepa product object whose "new" price is `price` (in euros, null: no offer).
 */
export function keepaProduct(asin, { price, lowest = 150, average = 220, title } = {}) {
  const cents = (value) => (value === null ? -1 : Math.round(value * 100));
  const at = (value) => {
    const row = Array(19).fill(-1);
    row[NEW] = value;
    return row;
  };
  const pairs = (value) => {
    const row = Array(19).fill(null);
    row[NEW] = [7_000_000, value];
    return row;
  };
  return {
    asin,
    title: title ?? `Product ${asin}`,
    imagesCSV: '41abc.jpg,51def.jpg',
    stats: {
      current: at(cents(price)),
      avg: at(cents(average)),
      min: pairs(cents(lowest)),
      minInInterval: pairs(cents(lowest + 10)),
      maxInInterval: pairs(cents(average + 30)),
    },
  };
}

/**
 * A fake `fetch` answering the Keepa API. `prices` maps an ASIN to the
 * options of keepaProduct (mutable between calls). Records every URL.
 */
export function fakeKeepa(prices = {}, { tokensLeft = 1200, status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    calls.push(parsed);
    if (status !== 200) {
      return {
        ok: false,
        status,
        json: async () => ({ error: { message: 'refused' }, refillIn: 30_000 }),
      };
    }
    if (parsed.pathname === '/token') {
      return { ok: true, status, json: async () => ({ tokensLeft, refillRate: 5, refillIn: 0 }) };
    }
    const asins = parsed.searchParams.get('asin').split(',');
    return {
      ok: true,
      status,
      json: async () => ({
        tokensLeft: tokensLeft - asins.length,
        refillIn: 1000,
        products: asins.map((asin) => keepaProduct(asin, prices[asin] ?? { price: 200 })),
      }),
    };
  };
  return { fetchImpl, calls };
}
