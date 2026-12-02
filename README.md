# Google Account Pinner

An Opera (and any Chromium browser) extension that keeps Google services on the account you choose.

- **Active account**: switch it from the toolbar popup. From then on, Google pages that don't name an account open with this one, not with whichever account you signed in to first.
- **Pinned sites**: pin a domain to an account, for example `console.cloud.google.com` → work and `gemini.google.com` → personal. A pinned site always opens with its account, even after you switch accounts inside Google. Subdomains are included, and the most specific pin wins.

## Why Google keeps switching back

Google chooses the account for a page from a `/u/N/` path segment or an `?authuser=N` query parameter. When a link has neither (bookmarks, links from Slack or email, typing `gemini.google.com`), Google uses account `#0`, the first account signed in to the browser. That is usually the personal account, so you end up back on personal even after you switched to work.

The extension adds the right `authuser` to top-level Google navigations using `declarativeNetRequest` redirect rules. Nothing is injected into pages, and no cookies are read or changed.

| Situation | What happens |
| --- | --- |
| Google URL without an account, not pinned | `authuser=<active account>` is added. |
| Google URL that already names an account, not pinned | Left alone, so Google's own account switcher still works. |
| Pinned domain | Forced to the pinned account. Any `/u/N/` path is rewritten and `authuser` is set or replaced. |
| `accounts.google.com`, other excluded domains, navigations started by sign-in pages | Never touched. |

Account numbers change when you sign accounts in or out, so pins and the active account are stored by **email**. The extension reads the current email → number mapping from `accounts.google.com/ListAccounts`, the endpoint Chromium itself uses. It refreshes that mapping when you open the popup, after sign-in pages, and every 30 minutes. If that endpoint ever fails, you can add accounts by hand on the Settings page, as an email plus its `#` number.

## Install in Opera

1. Open `opera://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder (the one containing `manifest.json`).
4. Pin the extension to the toolbar. Open the popup and choose your active account. Then use **This site** in the popup, or the Settings page, to pin domains.

After you edit the code, click the reload icon on the extension card in `opera://extensions`.

The same steps work in Chrome, Edge and Brave (`chrome://extensions`).

## Toolbar badge

The badge shows the first letter of the account the current tab is steered to. Give accounts short labels such as "Work" and "Personal" in Settings.

- Blue: the site is pinned.
- Grey: the active account applies.
- Red `!`: the pinned or active account is not signed in.

## Development

```sh
npm test          # unit tests, including a DNR rule simulator that checks for redirect loops
npm run icons     # regenerate icons/*.png
npm run package   # zip into dist/ for distribution
```

There are no runtime or dev dependencies. You need Node 20 or newer only to run the tests.

```
manifest.json
src/background.js      service worker: account discovery, rule sync, badge, messages
src/lib/rules.js       settings + accounts -> declarativeNetRequest rules (pure)
src/lib/url.js         domain / URL helpers (pure)
src/lib/accounts.js    ListAccounts parsing and fetching
src/lib/storage.js     chrome.storage wrappers
src/popup/             toolbar popup
src/options/           settings page
test/                  node:test suites + DNR simulator
```

## Limitations

- Only full page loads are redirected. In-app navigation inside a single-page app keeps whatever account that page already uses, and that is normally the right one.
- Some Google products ignore `authuser`. YouTube is one, and it lives outside `google.com` anyway. Those products are not affected.
- Pinning a domain outside `*.google.com` asks for host permission for that domain.
