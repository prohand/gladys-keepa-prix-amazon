// End to end: the real wiring (src/app.js) against the SDK's fake Gladys and
// a fake Keepa.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { productIds } from '../src/devices/index.js';
import { ASIN_A, ASIN_B, fakeKeepa } from './helpers.js';

async function start(config, prices = {}, keepaOptions = {}) {
  const gladys = createFakeGladys({ config });
  const keepa = fakeKeepa(prices, keepaOptions);
  const app = registerHandlers(gladys, { fetchImpl: keepa.fetchImpl, statePath: null });
  await gladys.connect();
  return { gladys, keepa, ...app };
}

test('on connection: products published, prices read, status connected', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, keepa, tracker } = await start(
    { api_key: 'k', products: `${ASIN_A}, ${ASIN_B}` },
    { [ASIN_A]: { price: 99, title: 'Kettle' } },
  );
  try {
    assert.equal(keepa.calls.length, 1);
    const names = gladys.fake.discoveredDevices.map((d) => d.name);
    assert.deepEqual(names, ['Kettle', `Product ${ASIN_B}`], 'renamed after the first read');
    assert.equal(gladys.fake.connectionStatus.connected, true);
    assert.equal(gladys.fake.lastState(productIds(gladys, 'fr', ASIN_A).feature('price')), 99);
    assert.ok(gladys.fake.widgetRefreshes.includes('price_watch'));
  } finally {
    tracker.stop();
  }
});

test('without an API key: nothing is read, the status asks for it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, keepa, tracker } = await start({ products: ASIN_A });
  try {
    assert.equal(keepa.calls.length, 0);
    assert.equal(gladys.fake.connectionStatus.connected, false);
    assert.equal(gladys.fake.discoveredDevices.length, 1, 'the products still show up');
  } finally {
    tracker.stop();
  }
});

test('the test_connection button reports the tokens and the ignored entries', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, tracker } = await start(
    { api_key: 'k', products: `${ASIN_A}, oops` },
    {},
    { tokensLeft: 300 },
  );
  try {
    const ack = await gladys.fake.action('test_connection', {});
    assert.equal(ack.success, true);
    // The resolved message is acked back to Gladys as is.
    const message = JSON.stringify(ack);
    assert.match(message, /300 tokens left/);
    assert.match(message, /oops/);
    assert.match(message, /jetons restants/);
  } finally {
    tracker.stop();
  }
});

test('the test_connection button explains a refused key', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, tracker } = await start({ api_key: 'bad', products: '' }, {}, { status: 400 });
  try {
    const ack = await gladys.fake.action('test_connection', {});
    assert.match(JSON.stringify(ack), /refused the API key/);
  } finally {
    tracker.stop();
  }
});

test('scene actions and the widget answer through the SDK', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, tracker } = await start({ api_key: 'k', products: ASIN_A });
  try {
    const device = productIds(gladys, 'fr', ASIN_A).device;
    const scene = await gladys.fake.sceneAction('get_price', { device });
    assert.equal(scene.success, true);
    const widget = await gladys.fake.widgetGet('price_watch', { language: 'fr' });
    assert.equal(widget.success, true);
    const tap = await gladys.fake.widgetAction('price_watch', 'refresh', {}, { settings: {} });
    assert.equal(tap.success, true);
  } finally {
    tracker.stop();
  }
});

test('a configuration change re-publishes the products and reads them now', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, keepa, tracker } = await start({ api_key: 'k', products: ASIN_A });
  try {
    await gladys.fake.configUpdated({ api_key: 'k', products: `${ASIN_A}, ${ASIN_B}` });
    assert.equal(gladys.fake.discoveredDevices.length, 2);
    assert.equal(keepa.calls.at(-1).searchParams.get('asin'), `${ASIN_A},${ASIN_B}`);
  } finally {
    tracker.stop();
  }
});

test('a created device gets the known prices again', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { gladys, keepa, tracker } = await start({ api_key: 'k', products: ASIN_A });
  try {
    const before = gladys.fake.states.length;
    const [device] = gladys.fake.discoveredDevices;
    await gladys.fake.deviceCreated(device);
    assert.ok(gladys.fake.states.length > before);
    assert.equal(keepa.calls.length, 1, 'no Keepa request for that');
  } finally {
    tracker.stop();
  }
});
