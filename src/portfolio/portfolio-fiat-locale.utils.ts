import {
  DEFAULT_FIAT_CURRENCY,
  getFiatCurrencyFlagRegion,
  getFiatCurrencyForRegion,
  getFiatLocaleFromUiLanguage,
  getGeoFiatLocale,
  getRegionCodeFromLocale,
  normalizeFiatCurrencyCode,
  normalizePaymentMethodId,
  pickPreferredFiatCurrency as pickFiatCurrency,
  ResolvedFiatLocale,
} from 'hive-keychain-commons/lib/portfolio/fiat-locale.utils';
import { IsoCountryCodeUtils } from 'src/reference-data/iso-country-code.utils';
import { I18nUtils } from 'src/utils/i18n.utils';
import { PortfolioFiatRampPaymentMethod } from './portfolio-api.interface';

const CLIENT_GEO_LOOKUP_TIMEOUT_MS = 2_500;

let clientCountryLookupPromise: Promise<ResolvedFiatLocale | undefined> | null =
  null;

const getUiLocale = (): string => {
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage) {
      const uiLanguage = chrome.i18n.getUILanguage();
      if (uiLanguage?.trim()) {
        return uiLanguage.trim();
      }
    }
  } catch {
    // Fall through to navigator / default.
  }

  if (typeof navigator !== 'undefined' && navigator.language?.trim()) {
    return navigator.language.trim();
  }

  return 'en-US';
};

const getPreferredRegionCode = (locale = getUiLocale()): string | undefined =>
  getRegionCodeFromLocale(locale);

const normalizePaymentMethodMessageKey = (methodId: string): string =>
  `portfolio_payment_method_${normalizePaymentMethodId(methodId)}`;

const formatPaymentMethodIdForLabel = (methodId: string): string => {
  const normalized = methodId.replace(/[_-]+/g, ' ').trim();
  if (!normalized) {
    return methodId;
  }
  return normalized.replace(/\b\w/g, (character) => character.toUpperCase());
};

const PAYMENT_METHOD_LOGO_BASE_PATH =
  '/assets/images/portfolio/payment-methods';

const paymentMethodLogoPath = (fileName: string): string =>
  `${PAYMENT_METHOD_LOGO_BASE_PATH}/${fileName}`;

const PAYMENT_METHOD_LOGO_BY_ID: Record<string, string> = {
  ach_bank_transfer: paymentMethodLogoPath('bank.png'),
  apple: paymentMethodLogoPath('apple-pay.png'),
  apple_pay: paymentMethodLogoPath('apple-pay.png'),
  applepay: paymentMethodLogoPath('apple-pay.png'),
  auto_bank_transfer: paymentMethodLogoPath('bank.png'),
  bank_transfer: paymentMethodLogoPath('bank.png'),
  banktransfer: paymentMethodLogoPath('bank.png'),
  blik: paymentMethodLogoPath('blik.png'),
  blik_direct: paymentMethodLogoPath('blik.png'),
  card: paymentMethodLogoPath('card.png'),
  card_payment: paymentMethodLogoPath('card.png'),
  credit_debit_card: paymentMethodLogoPath('card.png'),
  creditcard: paymentMethodLogoPath('card.png'),
  eightbworld_instapay: paymentMethodLogoPath('bank.png'),
  gbp_bank_transfer: paymentMethodLogoPath('bank.png'),
  gbp_open_banking_payment: paymentMethodLogoPath('bank.png'),
  google: paymentMethodLogoPath('google-pay.png'),
  google_pay: paymentMethodLogoPath('google-pay.png'),
  googlepay: paymentMethodLogoPath('google-pay.png'),
  interac_gk: paymentMethodLogoPath('interac.png'),
  manual_bank_transfer: paymentMethodLogoPath('bank.png'),
  paypal: paymentMethodLogoPath('paypal.png'),
  pix: paymentMethodLogoPath('pix.png'),
  pix_instant_payment: paymentMethodLogoPath('pix.png'),
  pm_open_banking: paymentMethodLogoPath('bank.png'),
  pm_wire: paymentMethodLogoPath('bank.png'),
  sepa_bank_transfer: paymentMethodLogoPath('sepa.png'),
  unlimint_pix_brl: paymentMethodLogoPath('pix.png'),
};

const getPaymentMethodLogoByNormalizedId = (
  normalizedId: string,
): string | undefined => {
  const exactMatch = PAYMENT_METHOD_LOGO_BY_ID[normalizedId];
  if (exactMatch) {
    return exactMatch;
  }

  if (normalizedId.includes('apple')) {
    return paymentMethodLogoPath('apple-pay.png');
  }
  if (normalizedId.includes('google')) {
    return paymentMethodLogoPath('google-pay.png');
  }
  if (normalizedId.includes('paypal')) {
    return paymentMethodLogoPath('paypal.png');
  }
  if (normalizedId.includes('pix')) {
    return paymentMethodLogoPath('pix.png');
  }
  if (normalizedId.includes('blik')) {
    return paymentMethodLogoPath('blik.png');
  }
  if (normalizedId.includes('interac')) {
    return paymentMethodLogoPath('interac.png');
  }
  if (normalizedId.includes('sepa')) {
    return paymentMethodLogoPath('sepa.png');
  }
  if (
    normalizedId.includes('card') ||
    normalizedId.includes('visa') ||
    normalizedId.includes('mastercard')
  ) {
    return paymentMethodLogoPath('card.png');
  }
  if (
    normalizedId.includes('bank') ||
    normalizedId.includes('open_banking') ||
    normalizedId.includes('instapay') ||
    normalizedId.includes('ach') ||
    normalizedId.includes('wire')
  ) {
    return paymentMethodLogoPath('bank.png');
  }

  return undefined;
};

const getPaymentMethodLabel = (method: {
  id: string;
  label: string;
}): string => {
  const messageKey = normalizePaymentMethodMessageKey(method.id);
  const translated = I18nUtils.getMessage(messageKey);
  if (translated && translated !== messageKey) {
    return translated;
  }

  const fallbackLabel = method.label?.trim();
  return fallbackLabel || formatPaymentMethodIdForLabel(method.id);
};

const getPaymentMethodLogo = (methodId: string): string | undefined => {
  const normalizedId = normalizePaymentMethodId(methodId);
  if (!normalizedId) {
    return undefined;
  }
  return getPaymentMethodLogoByNormalizedId(normalizedId);
};

/** Collapse catalog methods that share `group.id` into one picker row. */
const toPaymentMethodPickerItems = (
  methods: PortfolioFiatRampPaymentMethod[],
): Array<{ id: string; label: string }> => {
  const seen = new Set<string>();
  const items: Array<{ id: string; label: string }> = [];

  for (const method of methods) {
    const id = method.group?.id || method.id;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    items.push({
      id,
      label: method.group?.label || method.label,
    });
  }

  return items;
};

const lookupFiatLocaleFromClientIp = async (): Promise<
  ResolvedFiatLocale | undefined
> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    CLIENT_GEO_LOOKUP_TIMEOUT_MS,
  );

  try {
    const response = await fetch('https://api.country.is/', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return undefined;
    }

    const payload = (await response.json()) as { country?: unknown };
    return getGeoFiatLocale(payload.country);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * Resolve preferred fiat locale from IP geo, then browser locale.
 * Pass `backendCountryCode` when `/fiat-ramp/locale` already returned a country
 * (production). When null/omitted, falls back to a direct client IP lookup
 * (needed when the portfolio API is on localhost and only sees 127.0.0.1).
 */
const resolvePreferredFiatLocale = async (options?: {
  backendCountryCode?: string | null;
}): Promise<ResolvedFiatLocale> => {
  const backendLocale = getGeoFiatLocale(options?.backendCountryCode);
  if (backendLocale) {
    return backendLocale;
  }

  if (!clientCountryLookupPromise) {
    clientCountryLookupPromise = lookupFiatLocaleFromClientIp();
  }
  const clientLocale = await clientCountryLookupPromise;
  return clientLocale
    ? { ...clientLocale }
    : getFiatLocaleFromUiLanguage(getUiLocale());
};

const getPreferredFiatCurrencyCode = (locale = getUiLocale()): string =>
  getFiatLocaleFromUiLanguage(locale).fiatCurrency;

const pickPreferredFiatCurrency = (
  availableCurrencies: string[],
  preferredCurrency = getPreferredFiatCurrencyCode(),
): string => pickFiatCurrency(availableCurrencies, preferredCurrency);

const getFiatCurrencyDisplayName = (
  currencyCode: string,
  locale = getUiLocale(),
): string => {
  const normalized = normalizeFiatCurrencyCode(currencyCode);
  if (!/^[A-Z]{3}$/.test(normalized)) {
    return currencyCode.trim() || currencyCode;
  }

  try {
    const displayName = new Intl.DisplayNames([locale], {
      type: 'currency',
    }).of(normalized);
    return displayName?.trim() || normalized;
  } catch {
    return normalized;
  }
};

const getFiatCurrencyFlagEmoji = (currencyCode: string): string => {
  const region = getFiatCurrencyFlagRegion(currencyCode);
  return region ? IsoCountryCodeUtils.getIsoCountryFlagEmoji(region) : '';
};

const getFiatCurrencyNarrowSymbol = (
  currencyCode: string,
  locale = getUiLocale(),
): string => {
  const normalized = normalizeFiatCurrencyCode(currencyCode);
  if (!/^[A-Z]{3}$/.test(normalized)) {
    return normalized.slice(0, 1);
  }

  try {
    const currencyPart = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: normalized,
      currencyDisplay: 'narrowSymbol',
    })
      .formatToParts(0)
      .find((part) => part.type === 'currency')?.value;

    const symbol = currencyPart?.trim();
    // When Intl has no narrow glyph it often returns the ISO code itself.
    if (!symbol || symbol.toUpperCase() === normalized) {
      return normalized.slice(0, 1);
    }
    return symbol;
  } catch {
    return normalized.slice(0, 1);
  }
};

const getFiatCurrencySelectLabel = (
  currencyCode: string,
  locale = getUiLocale(),
): string => {
  const displayName = getFiatCurrencyDisplayName(currencyCode, locale);
  const flag = getFiatCurrencyFlagEmoji(currencyCode);
  return flag ? `${flag} ${displayName}` : displayName;
};

const getFiatCurrencySelectOptionFields = (
  currencyCode: string,
  locale = getUiLocale(),
): { label: string; subLabel: string } => {
  const normalized = normalizeFiatCurrencyCode(currencyCode);
  return {
    label: getFiatCurrencySelectLabel(currencyCode, locale),
    subLabel: normalized || currencyCode,
  };
};

/** Test helper: clear memoized client IP lookup. */
const resetResolvedFiatLocaleForTests = (): void => {
  clientCountryLookupPromise = null;
};

export const PortfolioFiatLocaleUtils = {
  DEFAULT_FIAT_CURRENCY,
  getFiatCurrencyDisplayName,
  getFiatCurrencyFlagEmoji,
  getFiatCurrencyForRegion,
  getFiatCurrencyNarrowSymbol,
  getFiatCurrencySelectLabel,
  getFiatCurrencySelectOptionFields,
  getPaymentMethodLabel,
  getPaymentMethodLogo,
  toPaymentMethodPickerItems,
  getPreferredFiatCurrencyCode,
  getPreferredRegionCode,
  getUiLocale,
  pickPreferredFiatCurrency,
  resetResolvedFiatLocaleForTests,
  resolvePreferredFiatLocale,
};
