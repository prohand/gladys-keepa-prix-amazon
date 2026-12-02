// -----------------------------------------------------------------------------
// Device type: TRACKED AMAZON PRODUCT
// One Gladys device per product of the configured list, with three read-only
// price features fed by Keepa: the current price, the lowest price Keepa ever
// recorded, and the average price of the last 90 days.
//
// No `poll_frequency`: the prices of every product are read in ONE Keepa
// request on the integration's own timer (src/tracker.js), at the interval the
// user chose — slower than the once-a-minute Gladys polling, which would burn
// the Keepa tokens.
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';
import { DOMAINS, productUrl } from '../keepa.js';

export const DEVICE_TYPE = 'amazon-product';

// Feature keys. Keys are forever: Gladys keys the history on them.
export const FEATURE = {
  PRICE: 'price',
  LOWEST_PRICE: 'lowest-price',
  AVERAGE_PRICE: 'average-price',
};

// Price range of the features: wide enough for any product in any currency
// Keepa covers (yen and rupees included).
const PRICE_RANGE = { min: 0, max: 10_000_000 };

const FEATURE_NAMES = {
  [FEATURE.PRICE]: 'Price',
  [FEATURE.LOWEST_PRICE]: 'Lowest price ever',
  [FEATURE.AVERAGE_PRICE]: 'Average price (90 days)',
};

/**
 * External ids of one tracked product. The same ASIN is a different offer,
 * in another currency, on each marketplace: the platform id is both.
 */
export function productIds(gladys, domain, asin) {
  return gladys.externalIds(DEVICE_TYPE, `${domain}-${asin}`);
}

/** Device external_id of a product → `{ domain, asin }`, or null. */
export function parseProductExternalId(gladys, externalId) {
  const prefix = gladys.externalId(`${DEVICE_TYPE}:`);
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  const match = externalId.slice(prefix.length).match(/^(.+)-([A-Z0-9]{10})$/);
  if (!match || !Object.hasOwn(DOMAINS, match[1])) {
    return null;
  }
  return { domain: match[1], asin: match[2] };
}

/**
 * Discovery payload of one product.
 * @param {object} gladys
 * @param {{ domain: string }} config normalized config
 * @param {{ asin: string }} product entry of the configured list
 * @param {{ title?: string|null }} [snapshot] last prices read, for the name
 */
export function buildProductDevice(gladys, config, product, snapshot) {
  const ids = productIds(gladys, config.domain, product.asin);
  const { unit } = DOMAINS[config.domain];
  const title = snapshot?.title ? snapshot.title.slice(0, 80) : `Amazon ${product.asin}`;
  return {
    name: title,
    external_id: ids.device,
    params: [
      { name: 'asin', value: product.asin },
      { name: 'url', value: productUrl(config.domain, product.asin) },
    ],
    features: Object.values(FEATURE).map((key) => ({
      name: FEATURE_NAMES[key],
      external_id: ids.feature(key),
      category: DEVICE_FEATURE_CATEGORIES.CURRENCY,
      type: DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL,
      // The SDK has no unit for the yen, the rupee, the peso and the real:
      // those features publish the bare amount.
      ...(unit ? { unit } : {}),
      ...PRICE_RANGE,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    })),
  };
}

/**
 * States of a product, in the `publishStates` format. A missing price (no
 * offer, unknown product) publishes nothing: Gladys keeps the last one.
 */
export function buildProductStates(gladys, domain, snapshot) {
  const ids = productIds(gladys, domain, snapshot.asin);
  return [
    [FEATURE.PRICE, snapshot.price],
    [FEATURE.LOWEST_PRICE, snapshot.lowest],
    [FEATURE.AVERAGE_PRICE, snapshot.average],
  ]
    .filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
    .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
}
