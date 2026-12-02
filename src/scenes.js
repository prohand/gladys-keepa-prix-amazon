// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered by index.js with
// `gladys.onSceneAction(key, ...)`.
//
//   - refresh_prices: read the prices from Keepa now, for one product or all;
//   - get_price: hand the last prices of a product to the following actions
//     of the scene (to put them in a message, compare them…).
//
// `fields` arrive RESOLVED by the core; a `"source": "devices"` field is the
// chosen device external_id. The resolved object holds the declared `outputs`
// (scalars). Throwing fails this action only, the scene continues.
//
// The scene triggers are fired by the tracker (src/tracker.js) when a read
// shows a transition. A refresh asked by a scene can fire them too, without
// looping: each transition fires once, so a scene answering `price_drop` with
// `refresh_prices` reads an unchanged price and fires nothing more.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { parseProductExternalId } from './devices/index.js';
import { productUrl } from './keepa.js';

const logger = createLogger({ name: 'scenes' });

/**
 * The tracked product behind a device external_id of the CURRENT config.
 * Throws a readable error otherwise (product removed, other marketplace).
 */
function trackedAsin(gladys, tracker, deviceExternalId) {
  const parsed = parseProductExternalId(gladys, deviceExternalId);
  const config = tracker.config;
  if (
    !parsed ||
    parsed.domain !== config.domain ||
    !config.trackedProducts.some((p) => p.asin === parsed.asin)
  ) {
    throw new Error(`${deviceExternalId} is not a product tracked by this configuration`);
  }
  return parsed.asin;
}

export const SCENE_ACTIONS = {
  async refresh_prices(gladys, { fields, tracker }) {
    logger.info(`Scene action refresh_prices <- ${fields.device ?? 'all products'}`);
    const asins = fields.device ? [trackedAsin(gladys, tracker, fields.device)] : undefined;
    const { updated, tokensLeft } = await tracker.refresh({ asins });
    return { updated, tokens_left: tokensLeft ?? 0 };
  },

  async get_price(gladys, { fields, tracker }) {
    logger.info(`Scene action get_price <- ${fields.device}`);
    const asin = trackedAsin(gladys, tracker, fields.device);
    // Never read yet (just added): read it now, one token.
    if (!tracker.getSnapshot(asin)) {
      await tracker.refresh({ asins: [asin] });
    }
    const snapshot = tracker.getSnapshot(asin);
    const available = typeof snapshot?.price === 'number';
    return {
      title: snapshot?.title ?? asin,
      available,
      // Outputs are scalars: 0 stands for "no price", `available` tells.
      price: snapshot?.price ?? 0,
      lowest_price: snapshot?.lowest ?? 0,
      average_price: snapshot?.average ?? 0,
      target_price: snapshot?.target ?? 0,
      url: productUrl(tracker.config.domain, asin),
    };
  },
};
