// -----------------------------------------------------------------------------
// Dashboard widget `price_watch` (manifest `widgets`).
//
// The tracked products at a glance: price, a badge for what matters (target
// reached, all-time low, discount on the 90-day average, unavailable), the
// Keepa token balance, and a button to read the prices now.
//
// The content is built from the tracker's memory (no Keepa request, no token)
// in the language of the user viewing the dashboard; index.js registers it
// with `gladys.onWidgetGet` / `gladys.onWidgetAction`, and nudges it after
// every refresh with `refreshWidgets`.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { DOMAINS, keepaUrl, productUrl } from './keepa.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const PRICE_WATCH_WIDGET = 'price_watch';

// Keys of the `button` actions the content declares.
export const PRICE_WATCH_ACTIONS = { REFRESH: 'refresh' };

// The card-list shows at most 8 rows.
const MAX_ROWS = 8;

const TEXTS = {
  noKey: {
    en: 'Enter your Keepa API key in the integration configuration.',
    fr: 'Saisissez votre clé d’API Keepa dans la configuration de l’intégration.',
    de: 'Geben Sie Ihren Keepa-API-Schlüssel in der Konfiguration der Integration ein.',
    es: 'Introduzca su clave de API de Keepa en la configuración de la integración.',
  },
  noProducts: {
    en: 'No product tracked yet: add ASINs in the integration configuration.',
    fr: 'Aucun produit suivi : ajoutez des ASIN dans la configuration de l’intégration.',
    de: 'Noch kein Produkt verfolgt: Fügen Sie ASINs in der Konfiguration hinzu.',
    es: 'Aún no hay productos: añada ASIN en la configuración de la integración.',
  },
  notRead: {
    en: 'Not read yet',
    fr: 'Pas encore lu',
    de: 'Noch nicht gelesen',
    es: 'Aún no leído',
  },
  unavailable: {
    en: 'Unavailable',
    fr: 'Indisponible',
    de: 'Nicht verfügbar',
    es: 'No disponible',
  },
  targetReached: {
    en: 'Target reached',
    fr: 'Cible atteinte',
    de: 'Ziel erreicht',
    es: 'Objetivo logrado',
  },
  allTimeLow: {
    en: 'All-time low',
    fr: 'Prix le plus bas',
    de: 'Tiefstpreis',
    es: 'Mínimo histórico',
  },
  lowestEver: {
    en: 'Lowest ever',
    fr: 'Plus bas historique',
    de: 'Historischer Tiefstpreis',
    es: 'Mínimo histórico',
  },
  average: {
    en: '90-day average',
    fr: 'Moyenne sur 90 jours',
    de: '90-Tage-Durchschnitt',
    es: 'Media de 90 días',
  },
  range: {
    en: '90-day range',
    fr: 'Fourchette sur 90 jours',
    de: '90-Tage-Spanne',
    es: 'Rango de 90 días',
  },
  target: { en: 'Target price', fr: 'Prix cible', de: 'Zielpreis', es: 'Precio objetivo' },
  lowestLabel: { en: 'lowest', fr: 'plus bas', de: 'Tiefst', es: 'mínimo' },
  tokens: {
    en: 'Keepa tokens left',
    fr: 'Jetons Keepa restants',
    de: 'Verbleibende Keepa-Token',
    es: 'Tokens de Keepa restantes',
  },
  lastRefresh: {
    en: 'Last refresh',
    fr: 'Dernier rafraîchissement',
    de: 'Letzte Aktualisierung',
    es: 'Última actualización',
  },
  never: { en: 'Never', fr: 'Jamais', de: 'Nie', es: 'Nunca' },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  keepaError: {
    en: 'Keepa connection',
    fr: 'Connexion à Keepa',
    de: 'Keepa-Verbindung',
    es: 'Conexión con Keepa',
  },
  refresh: {
    en: 'Refresh prices',
    fr: 'Rafraîchir les prix',
    de: 'Preise aktualisieren',
    es: 'Actualizar precios',
  },
  amazon: { en: 'On Amazon', fr: 'Sur Amazon', de: 'Auf Amazon', es: 'En Amazon' },
  history: {
    en: 'Price history',
    fr: 'Historique des prix',
    de: 'Preisverlauf',
    es: 'Historial de precios',
  },
  refreshed: {
    en: (n) => `Prices refreshed (${n} product(s)).`,
    fr: (n) => `Prix rafraîchis (${n} produit(s)).`,
    de: (n) => `Preise aktualisiert (${n} Produkt(e)).`,
    es: (n) => `Precios actualizados (${n} producto(s)).`,
  },
};

const LANGUAGES = ['en', 'fr', 'de', 'es'];

const pick = (text, language) => text[language] ?? text.en;

// Language of the dashboard viewer, reduced to one the texts are written in.
function viewerLanguage(language) {
  const base = String(language ?? 'en')
    .slice(0, 2)
    .toLowerCase();
  return LANGUAGES.includes(base) ? base : 'en';
}

export function formatPrice(value, currency, language) {
  if (typeof value !== 'number') {
    return '—';
  }
  try {
    return new Intl.NumberFormat(language, { style: 'currency', currency }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

function formatRelative(iso, now, language) {
  if (!iso) {
    return pick(TEXTS.never, language);
  }
  const minutes = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  if (Math.abs(minutes) < 60) {
    return format.format(minutes, 'minute');
  }
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) {
    return format.format(hours, 'hour');
  }
  return format.format(Math.round(hours / 24), 'day');
}

const truncate = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Badge of a product and its rank (higher: shown first). */
function badgeOf(snapshot, language) {
  if (!snapshot) {
    return { rank: 0 };
  }
  const { price, target, lowest, average } = snapshot;
  if (typeof price !== 'number') {
    return {
      rank: -1,
      badge: { text: pick(TEXTS.unavailable, language), color: WIDGET_COLORS.DANGER },
    };
  }
  if (target !== null && target !== undefined && price <= target) {
    return {
      rank: 300,
      badge: { text: pick(TEXTS.targetReached, language), color: WIDGET_COLORS.SUCCESS },
    };
  }
  if (typeof lowest === 'number' && price <= lowest) {
    return {
      rank: 200,
      badge: { text: pick(TEXTS.allTimeLow, language), color: WIDGET_COLORS.SUCCESS },
    };
  }
  if (typeof average === 'number' && average > 0 && price < average) {
    const discount = Math.round(((average - price) / average) * 100);
    if (discount >= 1) {
      return {
        rank: 100 + discount,
        badge: { text: `-${discount} %`, color: WIDGET_COLORS.INFO },
      };
    }
  }
  return { rank: 1 };
}

function productItem({ asin, target, snapshot }, { domain, language }) {
  const { currency } = DOMAINS[domain];
  const price = (value) => formatPrice(value, currency, language);
  const { rank, badge } = badgeOf(snapshot, language);
  let subtitle = pick(TEXTS.notRead, language);
  if (snapshot) {
    subtitle =
      typeof snapshot.price === 'number'
        ? `${price(snapshot.price)} · ${pick(TEXTS.lowestLabel, language)} ${price(snapshot.lowest)}`
        : pick(TEXTS.unavailable, language);
  }
  // French typography puts a space before the colon.
  const sep = language === 'fr' ? ' : ' : ': ';
  const lines = [];
  if (snapshot) {
    lines.push(`${pick(TEXTS.lowestEver, language)}${sep}${price(snapshot.lowest)}`);
    lines.push(`${pick(TEXTS.average, language)}${sep}${price(snapshot.average)}`);
    if (typeof snapshot.lowest90 === 'number' && typeof snapshot.highest90 === 'number') {
      lines.push(
        `${pick(TEXTS.range, language)}${sep}${price(snapshot.lowest90)} – ${price(snapshot.highest90)}`,
      );
    }
  }
  if (target !== null && target !== undefined) {
    lines.push(`${pick(TEXTS.target, language)}${sep}${price(target)}`);
  }
  lines.push(`ASIN${sep}${asin}`);
  return {
    rank,
    item: {
      title: truncate(snapshot?.title ?? `Amazon ${asin}`, 60),
      subtitle: truncate(subtitle, 60),
      ...(snapshot?.updatedAt ? { date: snapshot.updatedAt } : {}),
      ...(badge ? { badge } : {}),
      description: lines.join('\n'),
      links: [
        { url: productUrl(domain, asin), label: pick(TEXTS.amazon, language) },
        { url: keepaUrl(domain, asin), label: pick(TEXTS.history, language) },
      ],
    },
  };
}

/**
 * Content of the `price_watch` widget.
 * @param {import('./tracker.js').PriceTracker} tracker
 * @param {{ language?: string, now?: Date }} options
 */
export function buildPriceWatchContent(tracker, { language: rawLanguage, now = new Date() } = {}) {
  const language = viewerLanguage(rawLanguage);
  const config = tracker.config;
  if (!config?.api_key) {
    return { ttl_seconds: 300, components: [{ type: 'text', text: pick(TEXTS.noKey, language) }] };
  }
  const products = tracker.listProducts();
  const components = [];
  if (products.length === 0) {
    components.push({ type: 'text', text: pick(TEXTS.noProducts, language) });
  } else {
    // Most interesting first; a stable sort keeps the config order otherwise.
    const rows = products
      .map((product) => productItem(product, { domain: config.domain, language }))
      .sort((a, b) => b.rank - a.rank)
      .slice(0, MAX_ROWS)
      .map(({ item }) => item);
    components.push({ type: 'card-list', display: 'list', items: rows });
  }
  const statusItems = [
    {
      label: pick(TEXTS.tokens, language),
      icon: 'database',
      value: tracker.tokensLeft ?? '—',
      color: tracker.tokensLeft > 0 ? WIDGET_COLORS.NEUTRAL : WIDGET_COLORS.WARNING,
    },
    {
      label: pick(TEXTS.lastRefresh, language),
      icon: 'clock',
      value: formatRelative(tracker.lastRefreshAt, now, language),
      color: WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (tracker.lastError) {
    statusItems.push({
      label: pick(TEXTS.keepaError, language),
      icon: 'alert-triangle',
      value: pick(TEXTS.error, language),
      color: WIDGET_COLORS.DANGER,
    });
  }
  components.push({ type: 'status', items: statusItems });
  components.push({
    type: 'button',
    label: pick(TEXTS.refresh, language),
    icon: 'refresh-cw',
    style: 'secondary',
    action: { key: PRICE_WATCH_ACTIONS.REFRESH },
  });
  // The content changes after each refresh, which nudges it (refreshWidgets);
  // the TTL keeps the "last refresh" age roughly current.
  return { ttl_seconds: 600, components };
}

export const WIDGETS = {
  [PRICE_WATCH_WIDGET]: {
    async get(gladys, { language, tracker }) {
      logger.debug(`onWidgetGet <- ${PRICE_WATCH_WIDGET}`);
      return buildPriceWatchContent(tracker, { language });
    },

    // Resolve a toast (multi-language object, ≤ 200 characters). After a
    // successful action the core drops the cached content and every open
    // dashboard refetches it.
    async action(gladys, { actionKey, tracker }) {
      logger.info(`onWidgetAction <- ${PRICE_WATCH_WIDGET}.${actionKey}`);
      if (actionKey === PRICE_WATCH_ACTIONS.REFRESH) {
        const { updated } = await tracker.refresh();
        return Object.fromEntries(LANGUAGES.map((lang) => [lang, TEXTS.refreshed[lang](updated)]));
      }
      // Throwing acks the action as failed: the message reaches the user.
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget now (after a
 * refresh, a config change, a reconnection). Fire-and-forget, rate-limited
 * core-side, dropped while disconnected.
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
