import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { PriceTracker } from '../src/tracker.js';
import {
  PRICE_WATCH_ACTIONS,
  PRICE_WATCH_WIDGET,
  WIDGETS,
  buildPriceWatchContent,
  formatPrice,
  refreshWidgets,
} from '../src/widgets.js';
import { normalizeConfig } from '../src/config.js';
import { ASIN_A, ASIN_B, fakeKeepa } from './helpers.js';

const priceWatch = WIDGETS[PRICE_WATCH_WIDGET];

function setup(rawConfig, prices = {}) {
  const gladys = createFakeGladys();
  const keepa = fakeKeepa(prices);
  const tracker = new PriceTracker(gladys, { fetchImpl: keepa.fetchImpl, statePath: null });
  tracker.setConfig(normalizeConfig(rawConfig));
  return { gladys, keepa, tracker };
}

const ALL = { api_key: 'k', products: `${ASIN_A}:180, ${ASIN_B}, B000000001, B000000002` };

test('the content is rendered exactly as sent, in every language', async () => {
  const { gladys, tracker } = setup(ALL, {
    [ASIN_A]: { price: 170 }, // under its target
    [ASIN_B]: { price: 150, lowest: 150 }, // all-time low
    B000000001: { price: null }, // unavailable
    B000000002: { price: 180 }, // under its average
  });
  await tracker.refresh();
  for (const language of ['en', 'fr', 'de', 'es', 'it']) {
    const content = await priceWatch.get(gladys, {
      settings: {},
      language,
      units: 'metric',
      tracker,
    });
    assert.deepEqual(validateWidgetContent(content), [], language);
  }
});

test('the products with the best news come first, each with its badge', async () => {
  const { tracker } = setup(ALL, {
    [ASIN_A]: { price: 170 },
    [ASIN_B]: { price: 150, lowest: 150 },
    B000000001: { price: null },
    B000000002: { price: 180 },
  });
  await tracker.refresh();
  const content = buildPriceWatchContent(tracker, { language: 'en' });
  const list = content.components.find((c) => c.type === 'card-list');
  assert.deepEqual(
    list.items.map((item) => item.badge?.text),
    ['Target reached', 'All-time low', '-18 %', 'Unavailable'],
  );
  assert.equal(list.items[0].links[0].url, `https://www.amazon.fr/dp/${ASIN_A}`);
  assert.match(list.items[0].subtitle, /170/);
});

test('the widget asks for the API key, then for products', () => {
  const noKey = buildPriceWatchContent(setup({}).tracker, { language: 'fr' });
  assert.match(noKey.components[0].text, /clé d’API/);
  const noProducts = buildPriceWatchContent(setup({ api_key: 'k' }).tracker, { language: 'en' });
  assert.match(noProducts.components[0].text, /No product/);
  assert.deepEqual(validateWidgetContent(noKey), []);
  assert.deepEqual(validateWidgetContent(noProducts), []);
});

test('a product never read yet still shows, and a Keepa error is flagged', async () => {
  const { tracker } = setup(ALL);
  tracker.lastError = new Error('down');
  const content = buildPriceWatchContent(tracker, { language: 'es' });
  assert.deepEqual(validateWidgetContent(content), []);
  const list = content.components.find((c) => c.type === 'card-list');
  assert.equal(list.items[0].subtitle, 'Aún no leído');
  const status = content.components.find((c) => c.type === 'status');
  assert.ok(status.items.some((item) => item.color === 'danger'));
});

test('the card-list never exceeds 8 rows', async () => {
  const products = Array.from({ length: 12 }, (_, i) => `B${String(i).padStart(9, '0')}`);
  const { tracker } = setup({ api_key: 'k', products: products.join(',') });
  await tracker.refresh();
  const content = buildPriceWatchContent(tracker, { language: 'en' });
  assert.equal(content.components.find((c) => c.type === 'card-list').items.length, 8);
  assert.deepEqual(validateWidgetContent(content), []);
});

test('the refresh button reads the prices and answers a short toast', async () => {
  const { gladys, keepa, tracker } = setup(ALL);
  const content = buildPriceWatchContent(tracker, { language: 'en' });
  const button = content.components.find((c) => c.type === 'button');
  assert.equal(button.action.key, PRICE_WATCH_ACTIONS.REFRESH);
  const toast = await priceWatch.action(gladys, {
    actionKey: button.action.key,
    params: {},
    tracker,
  });
  assert.equal(keepa.calls.length, 1);
  for (const language of ['en', 'fr', 'de', 'es']) {
    assert.ok(toast[language].length <= 200, language);
  }
  assert.match(toast.en, /4 product/);
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const { gladys, tracker } = setup(ALL);
  await assert.rejects(
    priceWatch.action(gladys, { actionKey: 'unknown', params: {}, tracker }),
    /Unknown widget action/,
  );
});

test('formatPrice follows the viewer language and the marketplace currency', () => {
  assert.equal(formatPrice(1234.5, 'USD', 'en'), '$1,234.50');
  assert.match(formatPrice(1234.5, 'EUR', 'fr'), /1\s?234,50\s?€/);
  assert.equal(formatPrice(null, 'EUR', 'fr'), '—');
});

test('refreshWidgets nudges every widget', () => {
  const fresh = createFakeGladys();
  refreshWidgets(fresh);
  assert.deepEqual(fresh.fake.widgetRefreshes, Object.keys(WIDGETS));
});
