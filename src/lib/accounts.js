// Discovers the Google accounts signed in to this browser profile.

// Same endpoint Chromium uses to list the accounts in the Google cookie jar.
export const LIST_ACCOUNTS_URL =
  'https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard';

// Response shape: ["gaia.l.a.r", [["gaia.l.a", 1, name, email, photo, ..., signedOut@14, ...], ...]].
// The order of signed-in entries is the `authuser` index.
export function parseListAccounts(text) {
  const data = JSON.parse(String(text).replace(/^\)\]\}'\s*/, ''));
  const entries = Array.isArray(data?.[1]) ? data[1] : [];
  const accounts = [];
  let index = 0;
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry[0] !== 'gaia.l.a' || typeof entry[3] !== 'string') continue;
    const signedOut = entry[14] === 1 || entry[14] === true;
    accounts.push({
      email: entry[3].toLowerCase(),
      name: typeof entry[2] === 'string' ? entry[2] : '',
      photo: typeof entry[4] === 'string' ? entry[4] : '',
      index: signedOut ? null : index++,
      signedOut,
      source: 'google',
    });
  }
  return accounts;
}

// ListAccounts only answers POST (GET is a 400), and rejects a chrome-extension:// Origin with
// a 403, so the extension rewrites the Origin of its own request like Chromium sends it.
export function listAccountsOriginRule(id, extensionId) {
  return {
    id,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [{ header: 'origin', operation: 'set', value: 'https://www.google.com' }],
    },
    condition: {
      urlFilter: '|https://accounts.google.com/ListAccounts?',
      initiatorDomains: [extensionId],
      resourceTypes: ['xmlhttprequest', 'other'],
    },
  };
}

export async function fetchAccounts() {
  const response = await fetch(LIST_ACCOUNTS_URL, { method: 'POST', credentials: 'include', cache: 'no-store' });
  if (!response.ok) throw new Error(`ListAccounts returned HTTP ${response.status}`);
  return parseListAccounts(await response.text());
}

// Google-sourced accounts replace the previous Google list; manual entries survive unless
// Google now reports the same email.
export function mergeAccounts(previous, discovered) {
  const emails = new Set(discovered.map((a) => a.email));
  const manual = (previous || []).filter((a) => a.source === 'manual' && !emails.has(a.email));
  return [...discovered, ...manual];
}

export function accountLabel(account, labels) {
  return labels?.[account.email] || account.name || account.email;
}
