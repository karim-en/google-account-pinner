import { getAccounts, getSettings, getStatus, setAccounts, updateSettings } from '../lib/storage.js';
import { GOOGLE_DOMAIN, hostMatches, normalizeDomain } from '../lib/url.js';
import { accountOption, avatar } from '../ui/avatar.js';

const $ = (id) => document.getElementById(id);

function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message || '';
}

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  showError(response?.ok === false ? response.error : null);
  return response;
}

function fillAccountSelect(select, accounts, labels, { empty, value } = {}) {
  const previous = value ?? select.value;
  select.replaceChildren();
  if (empty) select.append(new Option(empty, ''));
  for (const account of accounts) select.append(accountOption(account, labels));
  if (previous && !accounts.some((a) => a.email === previous)) {
    select.append(new Option(`${previous} (unknown)`, previous));
  }
  select.value = previous || '';
}

function cell(...children) {
  const td = document.createElement('td');
  td.append(...children);
  return td;
}

function button(text, onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  el.addEventListener('click', onClick);
  return el;
}

// Rules can only redirect hosts the extension has access to; google.com is granted up front.
async function ensureHostAccess(domain) {
  if (hostMatches(domain, GOOGLE_DOMAIN)) return true;
  return chrome.permissions.request({ origins: [`https://${domain}/*`, `https://*.${domain}/*`] });
}

function renderPins(settings, accounts) {
  const body = $('pins');
  body.replaceChildren();
  for (const pin of settings.pins) {
    const select = document.createElement('select');
    fillAccountSelect(select, accounts, settings.labels, { value: pin.account });
    select.addEventListener('change', () => send({ type: 'setPin', domain: pin.domain, email: select.value }));
    const row = document.createElement('tr');
    row.append(
      cell(pin.domain),
      cell(select),
      cell(button('Remove', () => send({ type: 'setPin', domain: pin.domain, email: null }))),
    );
    body.append(row);
  }
  fillAccountSelect($('pin-account'), accounts, settings.labels);
}

function renderAccounts(settings, accounts) {
  const body = $('accounts');
  body.replaceChildren();
  for (const account of accounts) {
    const who = document.createElement('span');
    who.textContent = account.name || account.email;
    const email = document.createElement('span');
    email.className = 'email';
    email.textContent = account.source === 'manual' ? `${account.email} · manual` : account.email;

    const label = document.createElement('input');
    label.type = 'text';
    label.placeholder = 'e.g. Work';
    label.value = settings.labels[account.email] || '';
    label.addEventListener('change', () => {
      const labels = { ...settings.labels, [account.email]: label.value.trim() };
      if (!labels[account.email]) delete labels[account.email];
      updateSettings({ labels });
    });

    const remove =
      account.source === 'manual'
        ? button('Remove', () => setAccounts(accounts.filter((a) => a !== account)))
        : '';

    const row = document.createElement('tr');
    row.append(
      cell(avatar(account, settings.labels)),
      cell(who, email),
      cell(account.index === null ? 'out' : String(account.index)),
      cell(label),
      cell(remove),
    );
    body.append(row);
  }
}

async function render() {
  const [settings, accounts, status] = await Promise.all([getSettings(), getAccounts(), getStatus()]);
  $('enabled').checked = settings.enabled;
  fillAccountSelect($('default-account'), accounts, settings.labels, {
    empty: 'None — let Google decide (#0)',
    value: settings.defaultAccount || '',
  });
  renderPins(settings, accounts);
  renderAccounts(settings, accounts);
  if (document.activeElement !== $('excluded')) $('excluded').value = settings.excludedDomains.join('\n');

  $('refresh-status').textContent = status.refreshError
    ? `Could not read accounts from Google: ${status.refreshError}`
    : status.lastRefresh
      ? `Last refreshed ${new Date(status.lastRefresh).toLocaleString()}`
      : '';
  $('rule-status').textContent = status.ruleError
    ? `Rules failed to apply: ${status.ruleError}`
    : `${status.ruleCount ?? 0} redirect rules active.`;
}

$('enabled').addEventListener('change', (e) => updateSettings({ enabled: e.target.checked }));
$('default-account').addEventListener('change', (e) => send({ type: 'setDefaultAccount', email: e.target.value }));
$('refresh').addEventListener('click', () => send({ type: 'refreshAccounts' }));

$('pin-add').addEventListener('click', async () => {
  const domain = normalizeDomain($('pin-domain').value);
  const email = $('pin-account').value;
  if (!domain || !email) return showError('Enter a domain and choose an account.');
  if (!(await ensureHostAccess(domain))) return showError(`Access to ${domain} was not granted.`);
  const response = await send({ type: 'setPin', domain, email });
  if (response?.ok) $('pin-domain').value = '';
});

$('manual-add').addEventListener('click', async () => {
  const email = $('manual-email').value.trim().toLowerCase();
  const index = Number.parseInt($('manual-index').value, 10);
  if (!email.includes('@') || !Number.isInteger(index) || index < 0) {
    return showError('Enter an email and its authuser index (0 for the first signed-in account).');
  }
  const accounts = (await getAccounts()).filter((a) => a.email !== email);
  accounts.push({ email, name: '', photo: '', index, signedOut: false, source: 'manual' });
  accounts.sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  await setAccounts(accounts);
  $('manual-email').value = '';
  $('manual-index').value = '';
  showError(null);
});

$('excluded-save').addEventListener('click', () => {
  const domains = $('excluded').value.split(/\s+/).map(normalizeDomain).filter(Boolean);
  updateSettings({ excludedDomains: [...new Set(domains)] });
  $('excluded').blur();
});

chrome.storage.onChanged.addListener(render);
render();
