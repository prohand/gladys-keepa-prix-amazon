import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  FEATURE,
  buildDiscoveredDevices,
  buildProductStates,
  parseProductExternalId,
  productIds,
} from '../src/devices/index.js';
import { normalizeConfig } from '../src/config.js';
import { ASIN_A, ASIN_B } from './helpers.js';

const gladys = createFakeGladys();
const config = normalizeConfig({ products: `${ASIN_A}:199.99, ${ASIN_B}` });

test('one device per configured product', () => {
  const devices = buildDiscoveredDevices(gladys, config);
  assert.equal(devices.length, 2);
  assert.equal(devices[0].external_id, productIds(gladys, 'fr', ASIN_A).device);
  assert.equal(devices[0].name, `Amazon ${ASIN_A}`);
  assert.deepEqual(devices[0].params[0], { name: 'asin', value: ASIN_A });
});

test('the device takes the product title once known', () => {
  const snapshots = new Map([[ASIN_A, { asin: ASIN_A, title: 'Robot vacuum X' }]]);
  const [device] = buildDiscoveredDevices(gladys, config, snapshots);
  assert.equal(device.name, 'Robot vacuum X');
});

test('Gladys accepts the discovery payload, for every marketplace', async () => {
  // The SDK fake checks the payload like the host API does (external_id
  // prefix, known category/type/unit, the NOT NULL feature columns).
  for (const domain of ['fr', 'com', 'co.uk', 'co.jp', 'com.br']) {
    const fresh = createFakeGladys();
    const devices = buildDiscoveredDevices(fresh, normalizeConfig({ ...config, domain }));
    await fresh.publishDiscoveredDevices(devices);
    assert.equal(fresh.fake.discoveredDevices.length, 2, domain);
  }
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, config)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min`);
      assert.ok(Number.isFinite(feature.max), `${where}: max`);
      assert.ok(feature.min <= feature.max, `${where}: min <= max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('the price features are read-only currency sensors in the marketplace currency', () => {
  const [device] = buildDiscoveredDevices(gladys, config);
  assert.equal(device.features.length, 3);
  for (const feature of device.features) {
    assert.equal(feature.category, DEVICE_FEATURE_CATEGORIES.CURRENCY);
    assert.equal(feature.type, DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL);
    assert.equal(feature.unit, DEVICE_FEATURE_UNITS.EURO);
    assert.equal(feature.read_only, true);
    assert.equal(feature.keep_history, true);
  }
  const [uk] = buildDiscoveredDevices(gladys, normalizeConfig({ ...config, domain: 'co.uk' }));
  assert.equal(uk.features[0].unit, DEVICE_FEATURE_UNITS.POUND_STERLING);
});

test('no device is polled by Gladys: the tracker reads the prices on its own timer', () => {
  for (const device of buildDiscoveredDevices(gladys, config)) {
    assert.equal(device.poll_frequency, undefined);
  }
});

test('the same ASIN on two marketplaces makes two devices', () => {
  assert.notEqual(productIds(gladys, 'fr', ASIN_A).device, productIds(gladys, 'de', ASIN_A).device);
});

test('parseProductExternalId reads the marketplace and the ASIN back', () => {
  const { device } = productIds(gladys, 'co.uk', ASIN_A);
  assert.deepEqual(parseProductExternalId(gladys, device), { domain: 'co.uk', asin: ASIN_A });
  assert.equal(parseProductExternalId(gladys, 'ext:other:amazon-product:fr-B08N5WRWNW'), null);
  assert.equal(parseProductExternalId(gladys, gladys.externalId('amazon-product:xx-1')), null);
  assert.equal(parseProductExternalId(gladys, undefined), null);
});

test('buildProductStates publishes the known prices only', () => {
  const ids = productIds(gladys, 'fr', ASIN_A);
  const states = buildProductStates(gladys, 'fr', {
    asin: ASIN_A,
    price: null,
    lowest: 150,
    average: 210.5,
  });
  assert.deepEqual(states, [
    { device_feature_external_id: ids.feature(FEATURE.LOWEST_PRICE), state: 150 },
    { device_feature_external_id: ids.feature(FEATURE.AVERAGE_PRICE), state: 210.5 },
  ]);
});
