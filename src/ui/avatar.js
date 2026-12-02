import { accountLabel } from '../lib/accounts.js';

export function avatar(account, labels) {
  if (account.photo) {
    const img = document.createElement('img');
    img.className = 'avatar';
    img.src = account.photo;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    return img;
  }
  const span = document.createElement('span');
  span.className = 'avatar';
  span.textContent = accountLabel(account, labels).charAt(0).toUpperCase();
  return span;
}

export function accountOption(account, labels) {
  const label = accountLabel(account, labels);
  const option = new Option(label === account.email ? label : `${label} — ${account.email}`, account.email);
  if (account.index === null) option.textContent += ' (signed out)';
  return option;
}
