// -----------------------------------------------------------------------------
// Entry point of the Keepa (Amazon prices) integration for Gladys.
//
// The Gladys supervisor gives the container GLADYS_HOST_API_URL,
// GLADYS_INTEGRATION_TOKEN and GLADYS_INTEGRATION_SELECTOR: the SDK reads them,
// `new GladysIntegration()` is enough. Every handler lives in src/app.js, so
// the tests drive the same wiring against the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { registerHandlers } from './src/app.js';

const gladys = new GladysIntegration();
const { tracker } = registerHandlers(gladys, {
  // The only writable volume of the container (read-only rootfs).
  statePath: process.env.KEEPA_STATE_FILE ?? '/data/keepa-prices.json',
});

// The SDK disconnects cleanly and exits with code 0 on SIGTERM/SIGINT.
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  tracker.stop();
});

logger.info('Starting the Keepa integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
