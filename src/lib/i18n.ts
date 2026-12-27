export type Locale = 'en' | 'fa';

export const DEFAULT_LOCALE: Locale = 'en';
export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'fa'] as const;

export function isRTL(locale: Locale): boolean {
  return locale === 'fa';
}

export function getDir(locale: Locale): 'ltr' | 'rtl' {
  return isRTL(locale) ? 'rtl' : 'ltr';
}

export function getLocaleFromUrl(url: URL | string): Locale {
  const pathname = typeof url === 'string' ? new URL(url, 'https://solstice-template.example').pathname : url.pathname;
  const firstSegment = pathname.split('/').filter(Boolean)[0];
  return firstSegment === 'fa' ? 'fa' : 'en';
}

export function getOppositeLocale(locale: Locale): Locale {
  return locale === 'en' ? 'fa' : 'en';
}

export function stripLocalePrefix(pathname: string): string {
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (normalized === '/fa' || normalized === '/fa/') {
    return '/';
  }
  if (normalized.startsWith('/fa/')) {
    return normalized.slice(3) || '/';
  }
  return normalized;
}

export function localizePath(path: string, locale: Locale): string {
  if (!path) return locale === 'fa' ? '/fa' : '/';
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('mailto:') ||
    path.startsWith('tel:') ||
    path.startsWith('#')
  ) {
    return path;
  }

  const hashIndex = path.indexOf('#');
  const hash = hashIndex >= 0 ? path.slice(hashIndex) : '';
  const withoutHash = hashIndex >= 0 ? path.slice(0, hashIndex) : path;

  const queryIndex = withoutHash.indexOf('?');
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex) : '';
  const rawPathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;

  const basePath = stripLocalePrefix(rawPathname || '/');

  let localized: string;
  if (locale === 'fa') {
    localized = basePath === '/' ? '/fa' : `/fa${basePath}`;
  } else {
    localized = basePath;
  }

  return `${localized}${search}${hash}`;
}

export function switchLocaleUrl(url: URL | string, targetLocale: Locale): string {
  const parsed =
    typeof url === 'string' ? new URL(url, 'https://solstice-template.example') : url;
  const basePath = stripLocalePrefix(parsed.pathname).replace(/\/+$/, '');
  if (basePath === '/404' || basePath === '/404.html') {
    return targetLocale === 'fa' ? '/fa/' : '/';
  }
  const targetPath = localizePath(parsed.pathname, targetLocale);
  return `${targetPath}${parsed.search}${parsed.hash}`;
}

export function formatNumber(
  value: number,
  locale: Locale,
  options?: Intl.NumberFormatOptions
): string {
  const tag = locale === 'fa' ? 'fa-IR' : 'en-US';
  return new Intl.NumberFormat(tag, options).format(value);
}

export function formatArea(m2: number, locale: Locale): string {
  const formatted = formatNumber(m2, locale, { maximumFractionDigits: 0 });
  return locale === 'fa' ? `${formatted} متر مربع` : `${formatted} m²`;
}

export function formatYear(year: number, locale: Locale): string {
  return formatNumber(year, locale, { useGrouping: false });
}

export function formatPercent(value: number, locale: Locale): string {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  if (locale === 'fa') {
    const padded = String(clamped).padStart(2, '0');
    const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
    return padded.replace(/\d/g, (d) => persianDigits[Number(d)] ?? d);
  }
  return String(clamped).padStart(2, '0');
}
