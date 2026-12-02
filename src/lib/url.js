// Pure helpers for reasoning about Google URLs and domain pins.

export const GOOGLE_DOMAIN = 'google.com';

export function hostMatches(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}

// Accepts "gemini.google.com", "https://gemini.google.com/app", "*.google.com" etc.
export function normalizeDomain(input) {
  let value = String(input || '').trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^\*\./, '');
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    return url.hostname.replace(/\.$/, '');
  } catch {
    return '';
  }
}

export function hostOf(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname : '';
  } catch {
    return '';
  }
}

// The most specific pin whose domain covers `host`.
export function findPin(host, pins) {
  let best = null;
  for (const pin of pins || []) {
    if (hostMatches(host, pin.domain) && (!best || pin.domain.length > best.domain.length)) {
      best = pin;
    }
  }
  return best;
}

export function isExcluded(host, excludedDomains) {
  return (excludedDomains || []).some((domain) => hostMatches(host, domain));
}

// Which account the extension steers `url` to, or null when it leaves it alone.
export function effectiveAccount(url, settings) {
  if (!settings?.enabled) return null;
  const host = hostOf(url);
  if (!host) return null;
  const pin = findPin(host, settings.pins);
  if (pin) return { email: pin.account, source: 'pin', domain: pin.domain };
  if (hostMatches(host, GOOGLE_DOMAIN) && !isExcluded(host, settings.excludedDomains) && settings.defaultAccount) {
    return { email: settings.defaultAccount, source: 'default', domain: GOOGLE_DOMAIN };
  }
  return null;
}

// Drops any explicit account selection (`/u/N/` path segment, `authuser` param) so the
// redirect rules can pick the account again when the tab is reloaded.
export function stripAccountFromUrl(url) {
  const parsed = new URL(url);
  parsed.pathname = parsed.pathname.replace(/\/u\/\d+(?=\/|$)/, '') || '/';
  parsed.searchParams.delete('authuser');
  return parsed.toString();
}
