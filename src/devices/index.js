// -----------------------------------------------------------------------------
// Device registry.
//
// Keepa has a single device type, the tracked Amazon product (./product.js):
// the list comes from the configuration, one device per ASIN.
// -----------------------------------------------------------------------------

import { buildProductDevice } from './product.js';

export {
  DEVICE_TYPE,
  FEATURE,
  buildProductDevice,
  buildProductStates,
  parseProductExternalId,
  productIds,
} from './product.js';

/**
 * Discovery payload: one device per configured product.
 * @param {object} gladys
 * @param {object} config normalized config
 * @param {Map<string, object>} [snapshots] last prices read, keyed by ASIN
 */
export function buildDiscoveredDevices(gladys, config, snapshots = new Map()) {
  return config.trackedProducts.map((product) =>
    buildProductDevice(gladys, config, product, snapshots.get(product.asin)),
  );
}
