import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { PriceTracker, SCENE_TRIGGERS, detectEvents } from '../src/tracker.js';
import { FEATURE, productIds } from '../src/devices/index.js';
import { normalizeConfig } from '../src/config.js';
import { ASIN_A, ASIN_B, fakeKeepa } from './helpers.js';

const config = normalizeConfig({
  api_key: 'secret',
  products: `${ASIN_A}:180, ${ASIN_B}`,
  drop_threshold: 5,
});

function setup(prices, options = {}) {
  const gladys = createFakeGladys();
  const keepa = fakeKeepa(prices, options);
  const tracker = new PriceTracker(gladys, { fetchImpl: keepa.fetchImpl, statePath: null });
  tracker.setConfig(options.config ?? config);
  return { gladys, keepa, tracker, prices };
}

const keysOf = (gladys) => gladys.fake.sceneEvents.map((e) => `${e.key}:${e.data.asin}`);

// --- detectEvents ------------------------------------------------------------

const snap = (price, extra = {}) => ({ price, lowest: 150, target: null, ...extra });

test('detectEvents: a drop over the threshold fires price_drop with its size', () => {
  const events = detectEvents(snap(200), snap(180), { dropThreshold: 5 });
  assert.deepEqual(events, [
    { key: SCENE_TRIGGERS.PRICE_DROP, extra: { previous_price: 200, drop_percent: 10 } },
  ]);
});

test('detectEvents: a drop under the threshold, a rise or a stable price fire nothing', () => {
  assert.deepEqual(detectEvents(snap(200), snap(195), { dropThreshold: 5 }), []);
  assert.deepEqual(detectEvents(snap(200), snap(220), { dropThreshold: 5 }), []);
  assert.deepEqual(detectEvents(snap(200), snap(200), { dropThreshold: 0 }), []);
});

test('detectEvents: the first read fires no drop', () => {
  assert.deepEqual(detectEvents(undefined, snap(100), { dropThreshold: 0 }), []);
});

test('detectEvents: crossing the target fires once', () => {
  const opts = { dropThreshold: 50 };
  assert.deepEqual(
    detectEvents(snap(200, { target: 180 }), snap(179, { target: 180 }), opts).map((e) => e.key),
    [SCENE_TRIGGERS.TARGET_PRICE_REACHED],
  );
  // Already under it: nothing new.
  assert.deepEqual(detectEvents(snap(179, { target: 180 }), snap(170, { target: 180 }), opts), []);
  // First read already under the target: the user wants to know.
  assert.deepEqual(
    detectEvents(undefined, snap(170, { target: 180 }), opts).map((e) => e.key),
    [SCENE_TRIGGERS.TARGET_PRICE_REACHED],
  );
});

test('detectEvents: a new all-time low compares with the record known before', () => {
  const events = detectEvents(snap(160, { lowest: 150 }), snap(149, { lowest: 149 }), {
    dropThreshold: 50,
  });
  assert.deepEqual(events, [
    { key: SCENE_TRIGGERS.LOWEST_PRICE_REACHED, extra: { previous_lowest: 150 } },
  ]);
});

test('detectEvents: back in stock after a read without offer', () => {
  const events = detectEvents(snap(null), snap(200), { dropThreshold: 5 });
  assert.deepEqual(
    events.map((e) => e.key),
    [SCENE_TRIGGERS.BACK_IN_STOCK],
  );
  assert.deepEqual(detectEvents(snap(200), snap(null), { dropThreshold: 5 }), []);
});

// --- PriceTracker ---------------------------------------------------------------

test('a refresh publishes the prices of every product in one Keepa request', async () => {
  const { gladys, keepa, tracker } = setup({
    [ASIN_A]: { price: 199.99 },
    [ASIN_B]: { price: 25 },
  });
  const result = await tracker.refresh();
  assert.deepEqual(result, { updated: 2, tokensLeft: 1198 });
  assert.equal(keepa.calls.length, 1);
  const ids = productIds(gladys, 'fr', ASIN_A);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.PRICE)), 199.99);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.LOWEST_PRICE)), 150);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.AVERAGE_PRICE)), 220);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.deepEqual(gladys.fake.sceneEvents, [], 'a first read above the target fires nothing');
});

test('a price drop between two refreshes fires price_drop and target_price_reached', async () => {
  const { gladys, tracker, prices } = setup({
    [ASIN_A]: { price: 200 },
    [ASIN_B]: { price: 25 },
  });
  await tracker.refresh();
  prices[ASIN_A] = { price: 175 };
  await tracker.refresh();
  assert.deepEqual(keysOf(gladys), [
    `${SCENE_TRIGGERS.PRICE_DROP}:${ASIN_A}`,
    `${SCENE_TRIGGERS.TARGET_PRICE_REACHED}:${ASIN_A}`,
  ]);
  const [drop] = gladys.fake.sceneEvents;
  assert.equal(drop.data.device, productIds(gladys, 'fr', ASIN_A).device);
  assert.equal(drop.data.price, 175);
  assert.equal(drop.data.previous_price, 200);
  assert.equal(drop.data.drop_percent, 12.5);
  assert.equal(drop.data.currency, 'EUR');
  assert.equal(drop.data.url, `https://www.amazon.fr/dp/${ASIN_A}`);

  // Same price again: each transition fires once.
  await tracker.refresh();
  assert.equal(gladys.fake.sceneEvents.length, 2);
});

test('a Keepa error is reported in the Configuration screen, and thrown', async () => {
  const { gladys, tracker } = setup({}, { status: 429 });
  await assert.rejects(tracker.refresh(), /tokens/);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /tokens/);
  assert.ok(gladys.fake.connectionStatus.message.de, 'the status is multi-language');
  assert.equal(tracker.lastError.code, 'no_tokens');
});

test('without an API key, the tracker asks for it and calls nobody', async () => {
  const { gladys, keepa, tracker } = setup({}, { config: normalizeConfig({ products: ASIN_A }) });
  await assert.rejects(tracker.refresh());
  assert.equal(keepa.calls.length, 0);
  assert.match(gladys.fake.connectionStatus.message.en, /API key/);
});

test('without products, a refresh only checks the key (free)', async () => {
  const { gladys, keepa, tracker } = setup(
    {},
    { config: normalizeConfig({ api_key: 'k' }), tokensLeft: 77 },
  );
  assert.deepEqual(await tracker.refresh(), { updated: 0, tokensLeft: 77 });
  assert.equal(keepa.calls[0].pathname, '/token');
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('a partial refresh reads only the asked products', async () => {
  const { keepa, tracker } = setup({});
  await tracker.refresh({ asins: [ASIN_B] });
  assert.equal(keepa.calls[0].searchParams.get('asin'), ASIN_B);
  assert.equal(tracker.lastRefreshAt, null, 'a partial read does not delay the full one');
});

test('changing the marketplace forgets the prices read on the other one', async () => {
  const { tracker } = setup({});
  await tracker.refresh();
  assert.equal(tracker.snapshots.size, 2);
  tracker.setConfig(normalizeConfig({ ...config, domain: 'de' }));
  assert.equal(tracker.snapshots.size, 0);
});

test('removing a product forgets it; changing its target updates it', async () => {
  const { tracker } = setup({});
  await tracker.refresh();
  tracker.setConfig(normalizeConfig({ ...config, products: `${ASIN_A}:150` }));
  assert.deepEqual([...tracker.snapshots.keys()], [ASIN_A]);
  assert.equal(tracker.getSnapshot(ASIN_A).target, 150);
});

test('the prices survive a restart through the state file, so no alert fires twice', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keepa-'));
  const statePath = join(dir, 'state.json');
  try {
    const prices = { [ASIN_A]: { price: 170 }, [ASIN_B]: { price: 25 } };
    const first = createFakeGladys();
    const keepa = fakeKeepa(prices);
    const before = new PriceTracker(first, { fetchImpl: keepa.fetchImpl, statePath });
    before.setConfig(config);
    await before.refresh();
    assert.equal(first.fake.sceneEvents.length, 1, 'target reached on the first read');
    assert.ok(JSON.parse(await readFile(statePath, 'utf8')).snapshots.length === 2);

    const second = createFakeGladys();
    const after = new PriceTracker(second, { fetchImpl: keepa.fetchImpl, statePath });
    await after.load();
    after.setConfig(config);
    await after.refresh();
    assert.deepEqual(second.fake.sceneEvents, [], 'already reported before the restart');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('start reads nothing when the saved prices are recent (a reconnection costs no token)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { keepa, tracker } = setup({});
  await tracker.refresh();
  assert.equal(keepa.calls.length, 1);
  await tracker.start(config);
  assert.equal(keepa.calls.length, 1, 'nothing due');

  // A product added since: only it is read.
  const more = normalizeConfig({ ...config, products: `${config.products}, B000000001` });
  await tracker.start(more);
  assert.equal(keepa.calls.length, 2);
  assert.equal(keepa.calls[1].searchParams.get('asin'), 'B000000001');

  // The timer reads everything at the interval.
  t.mock.timers.tick(more.refresh_minutes * 60_000);
  await tracker.queue;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(keepa.calls.length, 3);
  assert.equal(keepa.calls[2].searchParams.get('asin').split(',').length, 3);
  tracker.stop();
});

test('republish sends the known prices again', async () => {
  const { gladys, tracker } = setup({});
  await tracker.refresh();
  const count = gladys.fake.states.length;
  gladys.forgetPublishedStates();
  await tracker.republish();
  assert.ok(gladys.fake.states.length > count);
});
