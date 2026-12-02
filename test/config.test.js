import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseProducts, DEFAULT_CONFIG, MAX_PRODUCTS } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  const config = normalizeConfig();
  for (const [key, value] of Object.entries(DEFAULT_CONFIG)) {
    assert.equal(config[key], value, key);
  }
  assert.deepEqual(config.trackedProducts, []);
});

test('normalizeConfig coerces numeric strings coming from a form', () => {
  const config = normalizeConfig({ drop_threshold: '10', refresh_minutes: '120' });
  assert.equal(config.drop_threshold, 10);
  assert.equal(config.refresh_minutes, 120);
});

test('normalizeConfig keeps the refresh interval within the manifest bounds', () => {
  assert.equal(normalizeConfig({ refresh_minutes: 1 }).refresh_minutes, 15);
  assert.equal(normalizeConfig({ refresh_minutes: 99999 }).refresh_minutes, 1440);
  assert.equal(normalizeConfig({ refresh_minutes: 'soon' }).refresh_minutes, 60);
});

test('normalizeConfig falls back to the defaults for an unknown marketplace or price type', () => {
  const config = normalizeConfig({ domain: 'moon', price_type: 'cheapest' });
  assert.equal(config.domain, 'fr');
  assert.equal(config.price_type, 'new');
});

test('normalizeConfig trims the API key', () => {
  assert.equal(normalizeConfig({ api_key: '  abc  ' }).api_key, 'abc');
});

test('parseProducts reads ASINs, target prices and Amazon links', () => {
  const { products, invalid } = parseProducts(
    'B08N5WRWNW:199.99, b07xj8c8f5\nhttps://www.amazon.fr/Some-Name/dp/B0C1234567/ref=sr_1_1?th=1;' +
      'https://www.amazon.de/gp/product/B0D7654321:49',
  );
  assert.deepEqual(products, [
    { asin: 'B08N5WRWNW', target: 199.99 },
    { asin: 'B07XJ8C8F5', target: null },
    { asin: 'B0C1234567', target: null },
    { asin: 'B0D7654321', target: 49 },
  ]);
  assert.deepEqual(invalid, []);
});

test('parseProducts reports the entries that are not a product, and skips duplicates', () => {
  const { products, invalid } = parseProducts('B08N5WRWNW, hello, B08N5WRWNW:10, 123');
  assert.deepEqual(products, [{ asin: 'B08N5WRWNW', target: null }]);
  assert.deepEqual(invalid, ['hello', '123']);
});

test('parseProducts caps the list to one Keepa request', () => {
  const many = Array.from({ length: MAX_PRODUCTS + 5 }, (_, i) => `B${String(i).padStart(9, '0')}`);
  assert.equal(parseProducts(many.join(',')).products.length, MAX_PRODUCTS);
});

test('parseProducts accepts an empty or missing list', () => {
  assert.deepEqual(parseProducts(''), { products: [], invalid: [] });
  assert.deepEqual(parseProducts(undefined), { products: [], invalid: [] });
});
