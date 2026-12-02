// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined` or with the free text of
// the product list.
// -----------------------------------------------------------------------------

import { DOMAINS, PRICE_TYPES } from './keepa.js';

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest.
export const DEFAULT_CONFIG = {
  api_key: '',
  domain: 'fr',
  products: '',
  price_type: 'new',
  // Minimum fall, in percent of the previous price, that fires `price_drop`.
  drop_threshold: 5,
  // Minutes between two price reads. Each product read costs one Keepa token.
  refresh_minutes: 60,
};

// Bounds of the manifest, applied again here: a value typed by hand in the
// stored config must not make the integration burn every token of the plan.
const REFRESH_MINUTES = { min: 15, max: 1440 };
const DROP_THRESHOLD = { min: 0, max: 90 };

// More products than this would not fit in one Keepa request.
export const MAX_PRODUCTS = 100;

// Amazon Standard Identification Number: 10 upper-case letters or digits.
const ASIN_PATTERN = /^[A-Z0-9]{10}$/;
// ASIN inside a pasted Amazon product URL (…/dp/ASIN, …/gp/product/ASIN).
const URL_ASIN_PATTERN = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Za-z0-9]{10})(?:[/?#]|$)/;

function clamp(value, { min, max }, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, number));
}

/**
 * Parse the product list typed by the user.
 *
 * One entry per line, or separated by commas, semicolons or spaces. An entry
 * is an ASIN (or a pasted Amazon product URL), optionally followed by `:` and
 * a target price written with a dot: `B08N5WRWNW:199.99`.
 *
 * @param {string} text
 * @returns {{ products: { asin: string, target: number|null }[], invalid: string[] }}
 */
export function parseProducts(text) {
  const products = [];
  const invalid = [];
  const seen = new Set();
  for (const entry of String(text ?? '').split(/[\s,;]+/)) {
    if (!entry) {
      continue;
    }
    // Only a TRAILING `:price` is a target: the `https:` of a pasted URL is
    // not followed by digits up to the end, and its `?th=1` is no target.
    const [, reference, targetText] = entry.match(/^(.*?)(?::(\d+(?:\.\d{1,2})?))?$/);
    const urlAsin = reference.match(URL_ASIN_PATTERN)?.[1];
    const asin = (urlAsin ?? reference).toUpperCase();
    if (!ASIN_PATTERN.test(asin)) {
      invalid.push(entry);
      continue;
    }
    if (seen.has(asin) || products.length >= MAX_PRODUCTS) {
      continue;
    }
    seen.add(asin);
    const target = targetText === undefined ? null : Number(targetText);
    products.push({ asin, target: target > 0 ? target : null });
  }
  return { products, invalid };
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const merged = { ...DEFAULT_CONFIG, ...raw };
  const { products, invalid } = parseProducts(merged.products);
  return {
    ...merged,
    api_key: typeof merged.api_key === 'string' ? merged.api_key.trim() : '',
    domain: Object.hasOwn(DOMAINS, merged.domain) ? merged.domain : DEFAULT_CONFIG.domain,
    price_type: Object.hasOwn(PRICE_TYPES, merged.price_type)
      ? merged.price_type
      : DEFAULT_CONFIG.price_type,
    drop_threshold: clamp(merged.drop_threshold, DROP_THRESHOLD, DEFAULT_CONFIG.drop_threshold),
    refresh_minutes: clamp(merged.refresh_minutes, REFRESH_MINUTES, DEFAULT_CONFIG.refresh_minutes),
    // Parsed list of the tracked products, and the entries that are not one.
    trackedProducts: products,
    invalidProducts: invalid,
  };
}
