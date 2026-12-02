// -----------------------------------------------------------------------------
// Keepa API client (https://keepa.com/#!discuss/t/product-object/116).
//
// Keepa is a cloud service: one HTTPS request reads the current, lowest and
// average prices of up to 100 Amazon products. Every product read costs one
// token of the user's plan; the token check (`/token`) is free.
//
// The API key travels in the query string, as Keepa requires: never log a
// request URL.
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_UNITS } from '@gladysassistant/integration-sdk';

export const KEEPA_API_URL = 'https://api.keepa.com';

// Keepa answers a product request with up to 100 products.
export const MAX_ASINS_PER_REQUEST = 100;

// Days covered by the `avg` and `minInInterval` statistics we request.
export const STATS_DAYS = 90;

// Amazon marketplaces Keepa covers, keyed by the value stored in the config
// (`domain` select of the manifest). `id` is Keepa's domain id; `divisor`
// turns Keepa's integer prices (smallest currency unit) into a price: Keepa
// stores yen as whole yen. `unit` is the Gladys unit when the SDK has one.
export const DOMAINS = {
  com: { id: 1, host: 'www.amazon.com', currency: 'USD', unit: DEVICE_FEATURE_UNITS.DOLLAR },
  'co.uk': {
    id: 2,
    host: 'www.amazon.co.uk',
    currency: 'GBP',
    unit: DEVICE_FEATURE_UNITS.POUND_STERLING,
  },
  de: { id: 3, host: 'www.amazon.de', currency: 'EUR', unit: DEVICE_FEATURE_UNITS.EURO },
  fr: { id: 4, host: 'www.amazon.fr', currency: 'EUR', unit: DEVICE_FEATURE_UNITS.EURO },
  'co.jp': { id: 5, host: 'www.amazon.co.jp', currency: 'JPY', divisor: 1 },
  ca: { id: 6, host: 'www.amazon.ca', currency: 'CAD', unit: DEVICE_FEATURE_UNITS.DOLLAR },
  it: { id: 8, host: 'www.amazon.it', currency: 'EUR', unit: DEVICE_FEATURE_UNITS.EURO },
  es: { id: 9, host: 'www.amazon.es', currency: 'EUR', unit: DEVICE_FEATURE_UNITS.EURO },
  in: { id: 10, host: 'www.amazon.in', currency: 'INR' },
  'com.mx': { id: 11, host: 'www.amazon.com.mx', currency: 'MXN' },
  'com.br': { id: 12, host: 'www.amazon.com.br', currency: 'BRL' },
};

// Keepa price types (index in the `csv` and `stats` arrays), keyed by the
// value stored in the config (`price_type` select of the manifest).
export const PRICE_TYPES = {
  amazon: 0, // sold and shipped by Amazon itself
  new: 1, // lowest new offer, Amazon or marketplace, shipping excluded
  used: 2, // lowest used offer
  buy_box: 18, // buy box, shipping included
};

// Keepa time: minutes since 2011-01-01T00:00:00Z.
const KEEPA_EPOCH_MINUTES = 21_564_000;

/** Turn a Keepa time (minutes) into an ISO date. */
export function keepaTimeToIso(keepaMinutes) {
  return new Date((keepaMinutes + KEEPA_EPOCH_MINUTES) * 60_000).toISOString();
}

/** Raised for an answer of the Keepa API that is not a success. */
export class KeepaError extends Error {
  /**
   * @param {string} code 'invalid_key' | 'no_subscription' | 'no_tokens' | 'http' | 'network'
   * @param {string} message
   * @param {{ status?: number, refillIn?: number }} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'KeepaError';
    this.code = code;
    this.status = details.status;
    this.refillIn = details.refillIn;
  }
}

async function request(path, params, { fetchImpl = globalThis.fetch, timeoutMs = 30_000 } = {}) {
  const url = `${KEEPA_API_URL}${path}?${new URLSearchParams(params)}`;
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    // The URL carries the key: report the cause, never the URL.
    throw new KeepaError('network', `Keepa unreachable: ${err.message}`);
  }
  // An error page may not be JSON: keep going with an empty body.
  const body = (await response.json().catch(() => null)) ?? {};
  if (!response.ok) {
    const detail = body?.error?.message ? ` (${body.error.message})` : '';
    if (response.status === 429) {
      throw new KeepaError('no_tokens', `Not enough Keepa tokens${detail}`, {
        status: 429,
        refillIn: body.refillIn,
      });
    }
    if (response.status === 402) {
      throw new KeepaError('no_subscription', `No active Keepa API subscription${detail}`, {
        status: 402,
      });
    }
    // Keepa answers 400 REQUEST_REJECTED for an unknown key. The ASINs are
    // checked before any request (src/config.js), so a 400 points at the key.
    if ([400, 401, 403].includes(response.status)) {
      throw new KeepaError('invalid_key', `Keepa API key refused${detail}`, {
        status: response.status,
      });
    }
    throw new KeepaError('http', `Keepa HTTP ${response.status}${detail}`, {
      status: response.status,
    });
  }
  return body;
}

/**
 * Check the key and read the token balance (free: costs no token).
 * @returns {Promise<{ tokensLeft: number, refillRate: number, refillIn: number }>}
 */
export async function fetchTokenStatus(apiKey, options) {
  const body = await request('/token', { key: apiKey }, options);
  return {
    tokensLeft: Number(body.tokensLeft),
    refillRate: Number(body.refillRate),
    refillIn: Number(body.refillIn),
  };
}

// Keepa answers -1 for "no offer" and -2 for "no data": both mean no price.
function toPrice(raw, divisor) {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return null;
  }
  return Math.round((raw / divisor) * 100) / 100;
}

// `stats.min` entries are `[keepaTime, price]` pairs, or null.
function pairPrice(pair, divisor) {
  return Array.isArray(pair) ? toPrice(pair[1], divisor) : null;
}

function pairDate(pair) {
  return Array.isArray(pair) && Number.isFinite(pair[0]) ? keepaTimeToIso(pair[0]) : null;
}

/**
 * Reduce a Keepa product object to what the integration uses.
 * @param {object} product product object of the Keepa answer
 * @param {{ domain: string, priceType: string }} options
 */
export function parseProduct(product, { domain, priceType }) {
  const market = DOMAINS[domain];
  const divisor = market.divisor ?? 100;
  const index = PRICE_TYPES[priceType];
  const stats = product.stats ?? {};
  const firstImage = typeof product.imagesCSV === 'string' ? product.imagesCSV.split(',')[0] : '';
  return {
    asin: product.asin,
    title: typeof product.title === 'string' && product.title.trim() ? product.title.trim() : null,
    price: toPrice(stats.current?.[index], divisor),
    lowest: pairPrice(stats.min?.[index], divisor),
    lowestDate: pairDate(stats.min?.[index]),
    lowest90: pairPrice(stats.minInInterval?.[index], divisor),
    highest90: pairPrice(stats.maxInInterval?.[index], divisor),
    average: toPrice(stats.avg?.[index], divisor),
    image: firstImage || null,
  };
}

/**
 * Read the prices of a list of products (one token per product).
 * @param {{ apiKey: string, domain: string, priceType: string, asins: string[] }} query
 * @returns {Promise<{ products: object[], tokensLeft: number|null, refillIn: number|null }>}
 */
export async function fetchProducts({ apiKey, domain, priceType, asins }, options) {
  const products = [];
  let tokensLeft = null;
  let refillIn = null;
  for (let start = 0; start < asins.length; start += MAX_ASINS_PER_REQUEST) {
    const chunk = asins.slice(start, start + MAX_ASINS_PER_REQUEST);
    const body = await request(
      '/product',
      {
        key: apiKey,
        domain: String(DOMAINS[domain].id),
        asin: chunk.join(','),
        stats: String(STATS_DAYS),
        history: '0',
      },
      options,
    );
    tokensLeft = Number.isFinite(body.tokensLeft) ? body.tokensLeft : tokensLeft;
    refillIn = Number.isFinite(body.refillIn) ? body.refillIn : refillIn;
    for (const product of body.products ?? []) {
      if (product?.asin) {
        products.push(parseProduct(product, { domain, priceType }));
      }
    }
  }
  return { products, tokensLeft, refillIn };
}

/** Public product page on the marketplace. */
export function productUrl(domain, asin) {
  return `https://${DOMAINS[domain].host}/dp/${asin}`;
}

/** Keepa price history page of the product. */
export function keepaUrl(domain, asin) {
  return `https://keepa.com/#!product/${DOMAINS[domain].id}-${asin}`;
}
