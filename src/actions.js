// -----------------------------------------------------------------------------
// Manifest actions: the buttons of the Configuration screen (manifest
// `actions`), registered by index.js with `gladys.onAction(key, ...)`. The
// resolved multi-language message is shown under the button; a thrown error
// is shown too.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { fetchTokenStatus } from './keepa.js';
import { errorStatus } from './tracker.js';

const logger = createLogger({ name: 'actions' });

export const ACTIONS = {
  // Check the key and the token balance: free, costs no token.
  async test_connection(gladys, { config, fetchImpl }) {
    logger.info('Action test_connection -> Keepa token status');
    if (!config.api_key) {
      return errorStatus({ code: 'missing_key' });
    }
    let status;
    try {
      status = await fetchTokenStatus(config.api_key, { fetchImpl });
    } catch (err) {
      logger.error(`Keepa check failed: ${err.message}`);
      return errorStatus(err);
    }
    const { tokensLeft, refillRate } = status;
    const count = config.trackedProducts.length;
    const invalid = config.invalidProducts.join(', ');
    const message = {
      en: `Keepa OK: ${tokensLeft} tokens left, ${refillRate} per minute. ${count} product(s) tracked.`,
      fr: `Keepa OK : ${tokensLeft} jetons restants, ${refillRate} par minute. ${count} produit(s) suivi(s).`,
      de: `Keepa OK: ${tokensLeft} Token übrig, ${refillRate} pro Minute. ${count} Produkt(e) verfolgt.`,
      es: `Keepa OK: quedan ${tokensLeft} tokens, ${refillRate} por minuto. ${count} producto(s) seguido(s).`,
    };
    if (invalid) {
      message.en += ` Ignored, not an ASIN: ${invalid}`;
      message.fr += ` Ignoré, pas un ASIN : ${invalid}`;
      message.de += ` Ignoriert, keine ASIN: ${invalid}`;
      message.es += ` Ignorado, no es un ASIN: ${invalid}`;
    }
    return message;
  },
};
