// A small model of how Chromium evaluates declarativeNetRequest rules for one extension,
// enough to check the generated rules end-to-end (including redirect loops).
import { hostMatches } from '../src/lib/url.js';

const ACTION_ORDER = { allow: 3, redirect: 1 };

function matches(rule, url, initiator) {
  const c = rule.condition;
  const host = new URL(url).hostname;
  if (c.resourceTypes && !c.resourceTypes.includes('main_frame')) return false;
  if (c.requestMethods && !c.requestMethods.includes('get')) return false;
  if (c.requestDomains && !c.requestDomains.some((d) => hostMatches(host, d))) return false;
  if (c.excludedRequestDomains?.some((d) => hostMatches(host, d))) return false;
  if (initiator && c.excludedInitiatorDomains?.some((d) => hostMatches(initiator, d))) return false;
  if (c.regexFilter && !new RegExp(c.regexFilter, 'i').test(url)) return false;
  return true;
}

function redirectTarget(rule, url) {
  const { redirect } = rule.action;
  if (redirect.regexSubstitution) {
    return url.replace(new RegExp(rule.condition.regexFilter, 'i'), redirect.regexSubstitution.replace(/\\(\d)/g, '$$$1'));
  }
  const parsed = new URL(url);
  for (const { key, value } of redirect.transform.queryTransform.addOrReplaceParams) parsed.searchParams.set(key, value);
  return parsed.toString();
}

// Returns the redirect URL the extension would issue, or null.
export function evaluate(rules, url, initiator) {
  const winner = rules
    .filter((rule) => matches(rule, url, initiator))
    .sort((a, b) => b.priority - a.priority || ACTION_ORDER[b.action.type] - ACTION_ORDER[a.action.type])[0];
  if (!winner || winner.action.type !== 'redirect') return null;
  const target = redirectTarget(winner, url);
  return target === url ? null : target; // Chromium ignores redirects to the same URL.
}

// How Google services treat `?authuser=N`: Gmail turns it into a `/u/N/` path, Gemini
// ignores it and redirects it away (observed: `/app?authuser=3` -> 302 `/app`).
export function googleServer(url) {
  const parsed = new URL(url);
  const authuser = parsed.searchParams.get('authuser');
  if (!/^\d+$/.test(authuser || '')) return null;
  if (parsed.hostname === 'gemini.google.com') {
    parsed.searchParams.delete('authuser');
    return parsed.toString();
  }
  if (parsed.hostname === 'mail.google.com' && parsed.pathname === '/mail/') {
    parsed.searchParams.delete('authuser');
    parsed.pathname = `/mail/u/${authuser}/`;
    return parsed.toString();
  }
  return null;
}

// Follows extension and server redirects until the URL settles.
export function navigate(rules, url, { initiator, server = googleServer } = {}) {
  const seen = [url];
  for (let hop = 0; hop < 10; hop++) {
    const next = evaluate(rules, url, hop === 0 ? initiator : undefined) ?? server(url);
    if (!next) return url;
    url = next;
    seen.push(url);
  }
  throw new Error(`Redirect loop: ${seen.join(' -> ')}`);
}
