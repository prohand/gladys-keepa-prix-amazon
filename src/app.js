// -----------------------------------------------------------------------------
// SDK wiring: every handler of the integration, registered on the client
// passed in — the real `GladysIntegration` in index.js, the SDK's fake Gladys
// in the tests. Handlers must be registered BEFORE connect().
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { buildDiscoveredDevices } from './devices/index.js';
import { PriceTracker } from './tracker.js';
import { ACTIONS } from './actions.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS, refreshWidgets } from './widgets.js';

const logger = createLogger({ name: 'app' });

/**
 * @param {object} gladys the SDK client
 * @param {{ fetchImpl?: Function, statePath?: string|null }} [options]
 * @returns {{ tracker: PriceTracker, getConfig: () => object }}
 */
export function registerHandlers(gladys, options = {}) {
  let config = normalizeConfig();
  let knownTitles = '';

  const publishDevices = () =>
    gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, config, tracker.snapshots));

  const tracker = new PriceTracker(gladys, {
    fetchImpl: options.fetchImpl,
    statePath: options.statePath,
    async onRefreshed() {
      refreshWidgets(gladys);
      // The first read gives the products their real name: re-publish the
      // discovery list once a title is learned (a created device keeps its
      // name, only the Discovery screen shows the new one).
      const titles = [...tracker.snapshots.values()].map((s) => s.title ?? '').join('|');
      if (titles !== knownTitles) {
        knownTitles = titles;
        await publishDevices();
      }
    },
  });

  async function applyConfig(rawConfig, { force }) {
    config = normalizeConfig(rawConfig);
    if (config.invalidProducts.length > 0) {
      logger.warn(`Ignored product entries (not an ASIN): ${config.invalidProducts.join(', ')}`);
    }
    tracker.setConfig(config);
    await publishDevices();
    refreshWidgets(gladys);
    // Restart the timer at the (maybe new) interval, and read what is due.
    await tracker.start(config, { force });
  }

  // --- Discovery -------------------------------------------------------------
  gladys.onScanRequest(async () => {
    await publishDevices();
  });

  // Gladys drops the states of a feature that does not exist yet: publish the
  // known prices again once the user created the device (no Keepa request).
  gladys.onDeviceCreated(async () => {
    await tracker.republish();
  });

  // --- Configuration screen buttons ------------------------------------------
  for (const [key, handler] of Object.entries(ACTIONS)) {
    gladys.onAction(key, (fields) =>
      handler(gladys, { fields, config, fetchImpl: options.fetchImpl }),
    );
  }

  // --- Scene actions -----------------------------------------------------------
  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(gladys, { fields, tracker }));
  }

  // --- Dashboard widgets ---------------------------------------------------------
  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(gladys, { ...request, tracker }));
    gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
      widget.action(gladys, { actionKey, params, settings, tracker }),
    );
  }

  // --- Configuration updated by the user ---------------------------------------
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('Configuration updated');
    await applyConfig(newConfig, { force: true });
  });

  // --- Connection lifecycle ------------------------------------------------------
  gladys.on('connected', async () => {
    try {
      await tracker.load();
      await applyConfig(await gladys.getConfig(), { force: false });
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys
        .setConnectionStatus(false, {
          en: 'Initialization failed, check the integration logs.',
          fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
          de: 'Die Initialisierung ist fehlgeschlagen, prüfen Sie die Logs der Integration.',
          es: 'La inicialización falló, consulte los registros de la integración.',
        })
        .catch(() => {});
    }
  });

  // No refresh while Gladys is unreachable: the states could not be
  // published, and the alerts would be lost.
  gladys.on('disconnected', () => tracker.stop());

  return { tracker, getConfig: () => config };
}
