// Builds declarativeNetRequest dynamic rules from settings + the signed-in account list.
//
// Google picks the account for a page from the `/u/N/` path segment or the `authuser`
// query parameter; without either it falls back to account 0 (the first one signed in),
// which is why links keep landing on the personal account. The rules add `authuser=N` to
// top-level navigations:
//   - default account: only when the URL doesn't already select an account
//   - pinned domain: always, rewriting any other account selection to the pinned one
// Every rule group is restricted to disjoint domains, so priorities only order the rules
// inside a group.

import { GOOGLE_DOMAIN, hostMatches } from './url.js';

const PRIORITY = { allow: 3, rewritePath: 2, addParam: 1 };

// Matches URLs that already select some account.
export const ANY_ACCOUNT_RE = '^[^?#]*/u/\\d+(?:[/?#]|$)|[?&]authuser=';
// Captures everything around the account number in a `/u/N/` path segment.
export const PATH_ACCOUNT_RE = '^([^?#]*/u/)\\d+((?:[/?#].*)?)$';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Matches URLs that already select account `index` (by number or email).
export function sameAccountRe(index, email) {
  const ids = [String(index)];
  if (email) ids.push(escapeRe(email), escapeRe(email.replace('@', '%40')));
  return `^[^?#]*/u/${index}(?:[/?#]|$)|[?&]authuser=(?:${ids.join('|')})(?:[&#]|$)`;
}

function setAuthUser(index) {
  return {
    type: 'redirect',
    redirect: { transform: { queryTransform: { addOrReplaceParams: [{ key: 'authuser', value: String(index) }] } } },
  };
}

export function resolveIndex(email, accounts) {
  const account = (accounts || []).find((a) => a.email === email && Number.isInteger(a.index));
  return account ? account.index : null;
}

export function buildRules(settings, accounts) {
  if (!settings?.enabled) return [];

  const excludedDomains = settings.excludedDomains || [];
  const pins = (settings.pins || [])
    .map((pin) => ({ ...pin, index: resolveIndex(pin.account, accounts) }))
    .filter((pin) => pin.index !== null);

  const rules = [];
  const add = (priority, action, condition) => {
    rules.push({
      id: rules.length + 1,
      priority,
      action,
      condition: { resourceTypes: ['main_frame'], requestMethods: ['get'], ...condition },
    });
  };

  for (const pin of pins) {
    // Leave more specific pins and excluded subdomains to their own rules.
    const excluded = [...pins.map((p) => p.domain), ...excludedDomains].filter(
      (d) => d !== pin.domain && hostMatches(d, pin.domain),
    );
    const scope = { requestDomains: [pin.domain] };
    if (excluded.length) scope.excludedRequestDomains = [...new Set(excluded)];

    add(PRIORITY.allow, { type: 'allow' }, { ...scope, regexFilter: sameAccountRe(pin.index, pin.account) });
    add(
      PRIORITY.rewritePath,
      { type: 'redirect', redirect: { regexSubstitution: `\\1${pin.index}\\2` } },
      { ...scope, regexFilter: PATH_ACCOUNT_RE },
    );
    add(PRIORITY.addParam, setAuthUser(pin.index), scope);
  }

  // Account 0 is what Google picks anyway, so a default of 0 needs no rules.
  const defaultIndex = resolveIndex(settings.defaultAccount, accounts);
  if (defaultIndex) {
    const scope = {
      requestDomains: [GOOGLE_DOMAIN],
      // Don't interfere with sign-in / OAuth continuations.
      excludedInitiatorDomains: ['accounts.google.com'],
    };
    const excluded = [...excludedDomains, ...pins.map((p) => p.domain)];
    if (excluded.length) scope.excludedRequestDomains = [...new Set(excluded)];

    add(PRIORITY.allow, { type: 'allow' }, { ...scope, regexFilter: ANY_ACCOUNT_RE });
    add(PRIORITY.addParam, setAuthUser(defaultIndex), scope);
  }

  return rules;
}
