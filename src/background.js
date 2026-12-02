import { accountLabel, fetchAccounts, mergeAccounts } from './lib/accounts.js';
import { buildRules, resolveIndex } from './lib/rules.js';
import { getAccounts, getSettings, setAccounts, updateSettings, updateStatus } from './lib/storage.js';
import { effectiveAccount, hostMatches, hostOf, GOOGLE_DOMAIN, normalizeDomain, stripAccountFromUrl } from './lib/url.js';

const REFRESH_ALARM = 'refresh-accounts';
const STALE_AFTER_MS = 5 * 60 * 1000;

// ---- Rules -------------------------------------------------------------------------------

// updateDynamicRules calls must not interleave: each one removes the ids it saw.
let syncQueue = Promise.resolve();

function syncRules() {
  syncQueue = syncQueue.then(applyRules, applyRules);
  return syncQueue;
}

async function applyRules() {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  const rules = buildRules(settings, accounts);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map((rule) => rule.id),
      addRules: rules,
    });
    await updateStatus({ ruleCount: rules.length, ruleError: null });
  } catch (error) {
    console.error('Failed to apply rules', error, rules);
    await updateStatus({ ruleError: String(error?.message || error) });
  }
  await refreshBadges();
}

// ---- Accounts ----------------------------------------------------------------------------

let lastRefresh = 0;

async function refreshAccounts() {
  lastRefresh = Date.now();
  try {
    const discovered = await fetchAccounts();
    const previous = await getAccounts();
    const merged = mergeAccounts(previous, discovered);
    if (JSON.stringify(merged) !== JSON.stringify(previous)) await setAccounts(merged);
    await updateStatus({ lastRefresh: Date.now(), refreshError: null });
    return { ok: true, accounts: merged };
  } catch (error) {
    const message = String(error?.message || error);
    await updateStatus({ refreshError: message });
    return { ok: false, error: message };
  }
}

let refreshTimer = null;

function scheduleRefresh(delayMs) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refreshAccounts, delayMs);
}

// ---- Badge -------------------------------------------------------------------------------

async function updateBadge(tabId, url) {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  const target = url ? effectiveAccount(url, settings) : null;
  let text = '';
  let title = 'Google account';
  let color = '#5f6368';
  if (target) {
    const account = accounts.find((a) => a.email === target.email) || { email: target.email };
    const label = accountLabel(account, settings.labels);
    const signedIn = resolveIndex(target.email, accounts) !== null;
    text = signedIn ? label.charAt(0).toUpperCase() : '!';
    color = !signedIn ? '#d93025' : target.source === 'pin' ? '#1a73e8' : '#5f6368';
    title = target.source === 'pin' ? `Pinned (${target.domain}): ${label}` : `Active account: ${label}`;
    if (!signedIn) title += ' — not signed in';
  }
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setTitle({ tabId, title });
}

async function refreshBadges() {
  const tabs = await chrome.tabs.query({ active: true });
  await Promise.all(tabs.map((tab) => updateBadge(tab.id, tab.url).catch(() => {})));
}

// ---- Tab reload after a change -----------------------------------------------------------

async function reapplyToTab(tabId, url, domain) {
  const host = hostOf(url);
  if (!tabId || !host) return;
  if (!hostMatches(host, GOOGLE_DOMAIN) && !(domain && hostMatches(host, domain))) return;
  await chrome.tabs.update(tabId, { url: stripAccountFromUrl(url) });
}

// ---- Messages from popup / options -------------------------------------------------------

async function handleMessage(message) {
  switch (message?.type) {
    case 'refreshAccounts':
      return refreshAccounts();

    case 'setDefaultAccount': {
      await updateSettings({ defaultAccount: message.email || null });
      await syncRules();
      await reapplyToTab(message.tabId, message.url);
      return { ok: true };
    }

    case 'setPin': {
      const domain = normalizeDomain(message.domain);
      if (!domain) return { ok: false, error: 'Invalid domain' };
      const { pins } = await getSettings();
      const next = pins.filter((pin) => pin.domain !== domain);
      if (message.email) next.push({ domain, account: message.email });
      next.sort((a, b) => a.domain.localeCompare(b.domain));
      await updateSettings({ pins: next });
      await syncRules();
      await reapplyToTab(message.tabId, message.url, domain);
      return { ok: true };
    }

    case 'syncRules':
      await syncRules();
      return { ok: true };

    default:
      return { ok: false, error: `Unknown message ${message?.type}` };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message).then(sendResponse, (error) =>
    sendResponse({ ok: false, error: String(error?.message || error) }),
  );
  return true;
});

// ---- Lifecycle ---------------------------------------------------------------------------

async function startup() {
  await chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: 30 });
  await refreshAccounts();
  await syncRules();
}

chrome.runtime.onInstalled.addListener(startup);
chrome.runtime.onStartup.addListener(startup);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) refreshAccounts();
});

chrome.storage.onChanged.addListener((changes, area) => {
  // `status` writes come from applyRules itself; only settings and accounts affect rules.
  if (area === 'sync' || (area === 'local' && 'accounts' in changes)) syncRules();
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) updateBadge(tabId, tab.url).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'complete') updateBadge(tabId, tab.url).catch(() => {});
  if (changeInfo.status !== 'complete') return;

  // Sign-in / sign-out happens on accounts.google.com and changes the account indexes.
  const host = hostOf(tab.url);
  if (host === 'accounts.google.com') scheduleRefresh(3000);
  else if (hostMatches(host, GOOGLE_DOMAIN) && Date.now() - lastRefresh > STALE_AFTER_MS) scheduleRefresh(0);
});
