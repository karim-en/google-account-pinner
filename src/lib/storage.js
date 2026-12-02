// Settings live in storage.sync (follow the user across browsers); the discovered account
// list and status live in storage.local (they describe this browser's cookie jar).

export const DEFAULT_SETTINGS = {
  enabled: true,
  defaultAccount: null, // email of the "active" account
  pins: [], // [{ domain, account: email }]
  labels: {}, // email -> short label, e.g. "Work"
  excludedDomains: ['accounts.google.com'],
};

export const DEFAULT_LOCAL = {
  accounts: [], // [{ email, name, photo, index, signedOut, source: 'google' | 'manual' }]
  status: {}, // { lastRefresh, refreshError, ruleCount, ruleError }
};

export function getSettings() {
  return chrome.storage.sync.get(DEFAULT_SETTINGS);
}

export function updateSettings(patch) {
  return chrome.storage.sync.set(patch);
}

export async function getAccounts() {
  return (await chrome.storage.local.get({ accounts: [] })).accounts;
}

export function setAccounts(accounts) {
  return chrome.storage.local.set({ accounts });
}

export async function getStatus() {
  return (await chrome.storage.local.get({ status: {} })).status;
}

export async function updateStatus(patch) {
  const status = await getStatus();
  return chrome.storage.local.set({ status: { ...status, ...patch } });
}
