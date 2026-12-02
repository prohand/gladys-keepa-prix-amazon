import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { PriceTracker, SCENE_TRIGGERS } from '../src/tracker.js';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { productIds } from '../src/devices/index.js';
import { normalizeConfig } from '../src/config.js';
import { ASIN_A, ASIN_B, fakeKeepa } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const config = normalizeConfig({ api_key: 'k', products: `${ASIN_A}:150, ${ASIN_B}` });

const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function setup(prices = {}) {
  const gladys = createFakeGladys();
  const keepa = fakeKeepa(prices);
  const tracker = new PriceTracker(gladys, { fetchImpl: keepa.fetchImpl, statePath: null });
  tracker.setConfig(config);
  return { gladys, keepa, tracker, prices };
}

test('every scene event only carries keys its trigger declares, as primitives', async () => {
  // Drive every trigger: out of stock, then back at a new low under the target.
  const { gladys, tracker, prices } = setup({ [ASIN_A]: { price: 200 }, [ASIN_B]: { price: 30 } });
  await tracker.refresh();
  prices[ASIN_B] = { price: null };
  await tracker.refresh();
  prices[ASIN_B] = { price: 30 };
  prices[ASIN_A] = { price: 120, lowest: 120 };
  await tracker.refresh();

  const fired = new Set(gladys.fake.sceneEvents.map((e) => e.key));
  assert.deepEqual([...fired].sort(), Object.values(SCENE_TRIGGERS).sort(), 'every trigger fires');
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = declarationOf('scene_triggers', key);
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [dataKey, value] of Object.entries(data)) {
      assert.ok(declared.includes(dataKey), `${key}: data.${dataKey} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${dataKey}`);
    }
    // The `device` filter stores a device external_id.
    assert.match(data.device, /^ext:test-integration:amazon-product:fr-/);
  }
});

test('refresh_prices reads every product and returns the declared outputs', async () => {
  const { gladys, keepa, tracker } = setup();
  const outputs = await SCENE_ACTIONS.refresh_prices(gladys, { fields: {}, tracker });
  assert.deepEqual(outputs, { updated: 2, tokens_left: 1198 });
  assert.equal(keepa.calls.length, 1);
  const declared = keysOf(declarationOf('scene_actions', 'refresh_prices').outputs);
  for (const key of Object.keys(outputs)) {
    assert.ok(declared.includes(key), `output "${key}" is not declared`);
  }
});

test('refresh_prices with a device reads that product only', async () => {
  const { gladys, keepa, tracker } = setup();
  const device = productIds(gladys, 'fr', ASIN_B).device;
  const outputs = await SCENE_ACTIONS.refresh_prices(gladys, { fields: { device }, tracker });
  assert.equal(outputs.updated, 1);
  assert.equal(keepa.calls[0].searchParams.get('asin'), ASIN_B);
});

test('get_price returns the last prices, reading a product never read yet', async () => {
  const { gladys, keepa, tracker } = setup({ [ASIN_A]: { price: 140.5 } });
  const device = productIds(gladys, 'fr', ASIN_A).device;
  const outputs = await SCENE_ACTIONS.get_price(gladys, { fields: { device }, tracker });
  assert.deepEqual(outputs, {
    title: `Product ${ASIN_A}`,
    available: true,
    price: 140.5,
    lowest_price: 150,
    average_price: 220,
    target_price: 150,
    url: `https://www.amazon.fr/dp/${ASIN_A}`,
  });
  const declared = keysOf(declarationOf('scene_actions', 'get_price').outputs);
  for (const key of Object.keys(outputs)) {
    assert.ok(declared.includes(key), `output "${key}" is not declared`);
  }
  // Known now: no second Keepa request.
  await SCENE_ACTIONS.get_price(gladys, { fields: { device }, tracker });
  assert.equal(keepa.calls.length, 1);
});

test('get_price reports an unavailable product through its outputs', async () => {
  const { gladys, tracker } = setup({ [ASIN_A]: { price: null } });
  const device = productIds(gladys, 'fr', ASIN_A).device;
  const outputs = await SCENE_ACTIONS.get_price(gladys, { fields: { device }, tracker });
  assert.equal(outputs.available, false);
  assert.equal(outputs.price, 0);
});

test('a device that is not tracked fails the action with a readable error', async () => {
  const { gladys, tracker } = setup();
  const other = productIds(gladys, 'de', ASIN_A).device;
  await assert.rejects(
    SCENE_ACTIONS.get_price(gladys, { fields: { device: other }, tracker }),
    /not a product tracked/,
  );
  await assert.rejects(
    SCENE_ACTIONS.refresh_prices(gladys, { fields: { device: 'nope' }, tracker }),
    /not a product tracked/,
  );
});
