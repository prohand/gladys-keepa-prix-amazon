import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_FEATURE_UNITS } from '@gladysassistant/integration-sdk';
import {
  DOMAINS,
  KeepaError,
  fetchProducts,
  fetchTokenStatus,
  keepaTimeToIso,
  parseProduct,
} from '../src/keepa.js';
import { ASIN_A, ASIN_B, fakeKeepa, keepaProduct } from './helpers.js';

test('parseProduct turns Keepa cents into prices, -1 into no price', () => {
  const parsed = parseProduct(keepaProduct(ASIN_A, { price: 199.99, lowest: 149.5 }), {
    domain: 'fr',
    priceType: 'new',
  });
  assert.equal(parsed.price, 199.99);
  assert.equal(parsed.lowest, 149.5);
  assert.equal(parsed.average, 220);
  assert.equal(parsed.lowest90, 159.5);
  assert.equal(parsed.title, `Product ${ASIN_A}`);
  assert.equal(parsed.image, '41abc.jpg');
  assert.match(parsed.lowestDate, /^\d{4}-\d{2}-\d{2}T/);

  const outOfStock = parseProduct(keepaProduct(ASIN_A, { price: null }), {
    domain: 'fr',
    priceType: 'new',
  });
  assert.equal(outOfStock.price, null);
});

test('parseProduct reads the configured price type', () => {
  const product = keepaProduct(ASIN_A, { price: 100 });
  product.stats.current[0] = 12345; // Amazon itself
  assert.equal(parseProduct(product, { domain: 'fr', priceType: 'amazon' }).price, 123.45);
  assert.equal(parseProduct(product, { domain: 'fr', priceType: 'used' }).price, null);
});

test('parseProduct keeps yen whole', () => {
  const product = keepaProduct(ASIN_A, { price: 100 }); // 10000 in the raw data
  assert.equal(parseProduct(product, { domain: 'co.jp', priceType: 'new' }).price, 10000);
});

test('parseProduct survives an unknown product (no stats, no title)', () => {
  const parsed = parseProduct({ asin: ASIN_A }, { domain: 'fr', priceType: 'new' });
  assert.equal(parsed.price, null);
  assert.equal(parsed.lowest, null);
  assert.equal(parsed.title, null);
});

test('keepaTimeToIso converts Keepa minutes', () => {
  assert.equal(keepaTimeToIso(0), '2011-01-01T00:00:00.000Z');
});

test('every marketplace has a Keepa id, a host and, when the SDK has one, a unit', () => {
  const units = Object.values(DEVICE_FEATURE_UNITS);
  for (const [key, market] of Object.entries(DOMAINS)) {
    assert.ok(Number.isInteger(market.id), key);
    assert.match(market.host, /^www\.amazon\./, key);
    assert.match(market.currency, /^[A-Z]{3}$/, key);
    if (market.unit !== undefined) {
      assert.ok(units.includes(market.unit), `${key}: unit from the SDK constants`);
    }
  }
});

test('fetchProducts sends one request with the marketplace, the stats and the ASINs', async () => {
  const keepa = fakeKeepa({ [ASIN_A]: { price: 10 }, [ASIN_B]: { price: 20 } });
  const result = await fetchProducts(
    { apiKey: 'secret', domain: 'de', priceType: 'new', asins: [ASIN_A, ASIN_B] },
    { fetchImpl: keepa.fetchImpl },
  );
  assert.equal(keepa.calls.length, 1);
  const [url] = keepa.calls;
  assert.equal(url.origin, 'https://api.keepa.com');
  assert.equal(url.pathname, '/product');
  assert.equal(url.searchParams.get('domain'), '3');
  assert.equal(url.searchParams.get('asin'), `${ASIN_A},${ASIN_B}`);
  assert.equal(url.searchParams.get('stats'), '90');
  assert.deepEqual(
    result.products.map((p) => p.price),
    [10, 20],
  );
  assert.equal(result.tokensLeft, 1198);
});

test('fetchProducts splits more than 100 products in several requests', async () => {
  const keepa = fakeKeepa();
  const asins = Array.from({ length: 150 }, (_, i) => `B${String(i).padStart(9, '0')}`);
  const { products } = await fetchProducts(
    { apiKey: 'k', domain: 'fr', priceType: 'new', asins },
    { fetchImpl: keepa.fetchImpl },
  );
  assert.equal(keepa.calls.length, 2);
  assert.equal(products.length, 150);
});

test('Keepa errors are mapped to codes, without the key in the message', async () => {
  const cases = [
    [400, 'invalid_key'],
    [402, 'no_subscription'],
    [429, 'no_tokens'],
    [500, 'http'],
  ];
  for (const [status, code] of cases) {
    const keepa = fakeKeepa({}, { status });
    await assert.rejects(
      fetchTokenStatus('my-secret-key', { fetchImpl: keepa.fetchImpl }),
      (err) => err instanceof KeepaError && err.code === code && !err.message.includes('secret'),
    );
  }
});

test('a network failure never leaks the URL (it carries the key)', async () => {
  const fetchImpl = async (url) => {
    throw new Error(`getaddrinfo ENOTFOUND for ${url.length} chars`);
  };
  await assert.rejects(
    fetchTokenStatus('my-secret-key', { fetchImpl }),
    (err) => err.code === 'network' && !err.message.includes('my-secret-key'),
  );
});

test('fetchTokenStatus reads the token balance', async () => {
  const keepa = fakeKeepa({}, { tokensLeft: 42 });
  const status = await fetchTokenStatus('k', { fetchImpl: keepa.fetchImpl });
  assert.equal(status.tokensLeft, 42);
  assert.equal(status.refillRate, 5);
  assert.equal(keepa.calls[0].pathname, '/token');
});
