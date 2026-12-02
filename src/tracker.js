// -----------------------------------------------------------------------------
// Price tracker: reads the prices from Keepa, publishes them on the product
// devices, and fires the scene triggers when a price moves.
//
// One Keepa request reads every product at the interval the user chose (own
// timer, see src/devices/product.js for why not the Gladys polling). The last
// prices read are kept in memory for the widget and the scene actions, and in
// /data (the only writable volume) so a restart neither re-fires an alert nor
// misses the drop that happened while the container was down.
// -----------------------------------------------------------------------------

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createLogger } from '@gladysassistant/integration-sdk';
import { DOMAINS, fetchProducts, fetchTokenStatus, keepaUrl, productUrl } from './keepa.js';
import { buildProductStates, productIds } from './devices/index.js';

const logger = createLogger({ name: 'tracker' });

export const DEFAULT_STATE_FILE = '/data/keepa-prices.json';

// Scene trigger keys, as declared in the manifest `scene_triggers` field.
// Keys are forever: scenes store them.
export const SCENE_TRIGGERS = {
  PRICE_DROP: 'price_drop',
  TARGET_PRICE_REACHED: 'target_price_reached',
  LOWEST_PRICE_REACHED: 'lowest_price_reached',
  BACK_IN_STOCK: 'back_in_stock',
};

// An unchanged price is re-sent this often, so it stays recently dated in
// Gladys (and in its charts) when the price does not move for days.
const STATE_HEARTBEAT_MS = 6 * 60 * 60 * 1000;

// Status shown in the Configuration screen, per Keepa error code.
const ERROR_STATUSES = {
  missing_key: {
    en: 'Enter your Keepa API key in the configuration.',
    fr: 'Saisissez votre clé d’API Keepa dans la configuration.',
    de: 'Geben Sie Ihren Keepa-API-Schlüssel in der Konfiguration ein.',
    es: 'Introduzca su clave de API de Keepa en la configuración.',
  },
  invalid_key: {
    en: 'Keepa refused the API key: check it in the configuration.',
    fr: 'Keepa a refusé la clé d’API : vérifiez-la dans la configuration.',
    de: 'Keepa hat den API-Schlüssel abgelehnt: Prüfen Sie ihn in der Konfiguration.',
    es: 'Keepa rechazó la clave de API: revísela en la configuración.',
  },
  no_subscription: {
    en: 'Your Keepa API subscription is not active.',
    fr: 'Votre abonnement à l’API Keepa n’est pas actif.',
    de: 'Ihr Keepa-API-Abonnement ist nicht aktiv.',
    es: 'Su suscripción a la API de Keepa no está activa.',
  },
  no_tokens: {
    en: 'No Keepa tokens left: lengthen the refresh interval or track fewer products.',
    fr: 'Plus de jetons Keepa : allongez l’intervalle ou suivez moins de produits.',
    de: 'Keine Keepa-Token mehr: Intervall verlängern oder weniger Produkte verfolgen.',
    es: 'Sin tokens de Keepa: alargue el intervalo o siga menos productos.',
  },
  default: {
    en: 'Keepa is unreachable for now, retrying at the next refresh.',
    fr: 'Keepa est injoignable pour l’instant, nouvel essai au prochain rafraîchissement.',
    de: 'Keepa ist derzeit nicht erreichbar, neuer Versuch bei der nächsten Aktualisierung.',
    es: 'Keepa no responde por ahora, se reintentará en la próxima actualización.',
  },
};

/** Status message for an error of a refresh. */
export function errorStatus(err) {
  return ERROR_STATUSES[err?.code] ?? ERROR_STATUSES.default;
}

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * Compare two reads of the same product and list the scene events to fire.
 * Edge-triggered: each transition fires once, a stable price fires nothing.
 *
 * @param {object|undefined} previous snapshot of the previous read (undefined: first read)
 * @param {object} current snapshot of this read
 * @param {{ dropThreshold: number }} options
 * @returns {{ key: string, extra: object }[]}
 */
export function detectEvents(previous, current, { dropThreshold }) {
  const events = [];
  const { price, target } = current;
  if (price === null) {
    return events;
  }
  const previousPrice = previous ? previous.price : undefined;

  // Out of stock (no offer of the tracked price type) → an offer again.
  if (previousPrice === null) {
    events.push({ key: SCENE_TRIGGERS.BACK_IN_STOCK, extra: {} });
  }

  if (typeof previousPrice === 'number' && price < previousPrice) {
    const dropPercent = round(((previousPrice - price) / previousPrice) * 100, 1);
    if (dropPercent >= dropThreshold) {
      events.push({
        key: SCENE_TRIGGERS.PRICE_DROP,
        extra: { previous_price: previousPrice, drop_percent: dropPercent },
      });
    }
    // Keepa's record already includes this read: compare with the record
    // known BEFORE it, so a new low (or a return to it) fires once.
    const record = previous.lowest ?? current.lowest;
    if (record !== null && record !== undefined && price <= record) {
      events.push({
        key: SCENE_TRIGGERS.LOWEST_PRICE_REACHED,
        extra: { previous_lowest: record },
      });
    }
  }

  // Crossing the target: from above it, from out of stock, or on the first
  // read of a product added with a target the price already meets.
  if (
    target !== null &&
    price <= target &&
    !(typeof previousPrice === 'number' && previousPrice <= target)
  ) {
    events.push({ key: SCENE_TRIGGERS.TARGET_PRICE_REACHED, extra: { target_price: target } });
  }
  return events;
}

export class PriceTracker {
  /**
   * @param {object} gladys the SDK client
   * @param {object} [options]
   * @param {Function} [options.fetchImpl] fetch implementation (tests)
   * @param {string|null} [options.statePath] JSON file of the last prices, null: memory only
   * @param {Function} [options.onRefreshed] called after every successful refresh
   * @param {() => Date} [options.now]
   */
  constructor(gladys, options = {}) {
    this.gladys = gladys;
    this.fetchImpl = options.fetchImpl;
    this.statePath = options.statePath === undefined ? DEFAULT_STATE_FILE : options.statePath;
    this.onRefreshed = options.onRefreshed ?? (() => {});
    this.now = options.now ?? (() => new Date());
    this.config = null;
    this.snapshots = new Map();
    this.basis = null;
    this.tokensLeft = null;
    this.lastRefreshAt = null;
    this.lastError = null;
    this.timer = null;
    // Refreshes run one after the other: a scene action and the timer never
    // read (and compare) the same product at the same time.
    this.queue = Promise.resolve();
  }

  /** Reload the last prices saved in /data (absent or unreadable: start empty). */
  async load() {
    if (!this.statePath) {
      return;
    }
    try {
      const saved = JSON.parse(await readFile(this.statePath, 'utf8'));
      this.basis = saved.basis ?? null;
      this.snapshots = new Map((saved.snapshots ?? []).map((s) => [s.asin, s]));
      this.lastRefreshAt = saved.lastRefreshAt ?? null;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        logger.warn(`Saved prices ignored: ${err.message}`);
      }
    }
  }

  async save() {
    if (!this.statePath) {
      return;
    }
    try {
      await mkdir(dirname(this.statePath), { recursive: true });
      await writeFile(
        this.statePath,
        JSON.stringify({
          basis: this.basis,
          lastRefreshAt: this.lastRefreshAt,
          snapshots: [...this.snapshots.values()],
        }),
      );
    } catch (err) {
      logger.warn(`Could not save the prices: ${err.message}`);
    }
  }

  /**
   * Apply a (new) normalized configuration. The prices read for another
   * marketplace or price type are not comparable: they are dropped, so no
   * alert compares a price in euros with one in pounds.
   */
  setConfig(config) {
    this.config = config;
    const basis = `${config.domain}|${config.price_type}`;
    if (this.basis !== basis) {
      this.snapshots.clear();
      this.basis = basis;
    }
    const tracked = new Map(config.trackedProducts.map((p) => [p.asin, p]));
    for (const asin of this.snapshots.keys()) {
      if (!tracked.has(asin)) {
        this.snapshots.delete(asin);
      }
    }
    for (const [asin, snapshot] of this.snapshots) {
      snapshot.target = tracked.get(asin).target;
    }
  }

  /**
   * Start the periodic refresh, and read now what is due: everything when the
   * last refresh is older than the interval, else only the products never
   * read (just added). A reconnection or a restart costs no token otherwise;
   * `force` reads everything now (the user saved the configuration).
   */
  start(config, { force = false } = {}) {
    this.stop();
    this.setConfig(config);
    const intervalMs = config.refresh_minutes * 60_000;
    this.timer = setInterval(() => {
      this.refresh().catch(() => {});
    }, intervalMs);
    const age = this.lastRefreshAt ? this.now() - new Date(this.lastRefreshAt) : Infinity;
    const unread = config.trackedProducts.map((p) => p.asin).filter((a) => !this.snapshots.has(a));
    const recent = !force && config.api_key && age < intervalMs;
    if (recent && unread.length === 0 && config.trackedProducts.length > 0) {
      return this.reportSuccess();
    }
    const asins = recent && unread.length > 0 ? unread : undefined;
    return this.refresh({ asins }).catch(() => {});
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Last read of one product, or undefined. */
  getSnapshot(asin) {
    return this.snapshots.get(asin);
  }

  /** Products of the configuration, with their last read (if any), in config order. */
  listProducts() {
    return (this.config?.trackedProducts ?? []).map((product) => ({
      ...product,
      snapshot: this.snapshots.get(product.asin),
    }));
  }

  /**
   * Read the prices now. Resolves `{ updated, tokensLeft }`; a Keepa error is
   * reported in the Configuration screen, then thrown.
   * @param {{ asins?: string[] }} [options] only these products (default: all)
   */
  refresh(options = {}) {
    const run = this.queue.then(() => this.runRefresh(options));
    this.queue = run.catch(() => {});
    return run;
  }

  async runRefresh({ asins } = {}) {
    const config = this.config;
    if (!config) {
      throw new Error('The tracker has no configuration yet');
    }
    try {
      if (!config.api_key) {
        const error = new Error('No Keepa API key configured');
        error.code = 'missing_key';
        throw error;
      }
      const wanted = asins ?? config.trackedProducts.map((p) => p.asin);
      if (wanted.length === 0) {
        // Nothing to read: still check the key, which costs no token.
        const { tokensLeft } = await fetchTokenStatus(config.api_key, {
          fetchImpl: this.fetchImpl,
        });
        this.tokensLeft = tokensLeft;
        await this.reportSuccess();
        return { updated: 0, tokensLeft };
      }
      const result = await fetchProducts(
        {
          apiKey: config.api_key,
          domain: config.domain,
          priceType: config.price_type,
          asins: wanted,
        },
        { fetchImpl: this.fetchImpl },
      );
      if (result.tokensLeft !== null) {
        this.tokensLeft = result.tokensLeft;
      }
      const updatedAt = this.now().toISOString();
      const targets = new Map(config.trackedProducts.map((p) => [p.asin, p.target]));
      let updated = 0;
      for (const product of result.products) {
        if (!targets.has(product.asin)) {
          continue; // removed from the configuration meanwhile
        }
        const snapshot = { ...product, target: targets.get(product.asin), updatedAt };
        await this.applySnapshot(snapshot);
        updated += 1;
      }
      // A partial read (one product, the new ones) does not delay the others.
      if (!asins) {
        this.lastRefreshAt = updatedAt;
      }
      await this.save();
      await this.reportSuccess();
      return { updated, tokensLeft: this.tokensLeft };
    } catch (err) {
      this.lastError = err;
      logger.error(`Price refresh failed: ${err.message}`);
      await this.gladys.setConnectionStatus(false, errorStatus(err)).catch(() => {});
      throw err;
    }
  }

  async reportSuccess() {
    this.lastError = null;
    await this.gladys.setConnectionStatus(true);
    try {
      await this.onRefreshed();
    } catch (err) {
      logger.warn(`After-refresh hook failed: ${err.message}`);
    }
  }

  async applySnapshot(snapshot) {
    const { domain } = this.config;
    const previous = this.snapshots.get(snapshot.asin);
    // Keep the last known title when Keepa sends none.
    if (!snapshot.title && previous?.title) {
      snapshot.title = previous.title;
    }
    this.snapshots.set(snapshot.asin, snapshot);

    const states = buildProductStates(this.gladys, domain, snapshot);
    if (states.length > 0) {
      await this.gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS });
    }

    const events = detectEvents(previous, snapshot, {
      dropThreshold: this.config.drop_threshold,
    });
    for (const { key, extra } of events) {
      logger.info(`${key} <- ${snapshot.asin} at ${snapshot.price}`);
      try {
        await this.gladys.publishSceneEvent(key, {
          ...eventData(this.gladys, domain, snapshot),
          ...extra,
        });
      } catch (err) {
        // A refused event never blocks the prices of the other products.
        logger.error(`Scene event ${key} refused: ${err.message}`);
      }
    }
  }

  /**
   * Publish the known prices again (e.g. after the user created a device:
   * Gladys drops the states of a feature that does not exist yet).
   */
  async republish() {
    if (!this.config) {
      return;
    }
    const states = [...this.snapshots.values()].flatMap((snapshot) =>
      buildProductStates(this.gladys, this.config.domain, snapshot),
    );
    if (states.length > 0) {
      await this.gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS });
    }
  }
}

/**
 * Flat `data` of a scene event: the `device` filter (a device external_id,
 * the value a `"source": "devices"` filter stores) and the variables every
 * trigger declares.
 */
export function eventData(gladys, domain, snapshot) {
  return {
    device: productIds(gladys, domain, snapshot.asin).device,
    asin: snapshot.asin,
    title: (snapshot.title ?? snapshot.asin).slice(0, 300),
    price: snapshot.price,
    currency: DOMAINS[domain].currency,
    url: productUrl(domain, snapshot.asin),
    keepa_url: keepaUrl(domain, snapshot.asin),
  };
}
