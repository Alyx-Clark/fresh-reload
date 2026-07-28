# Fresh Reload

Fresh Reload is a one-click Chrome extension for web developers and anyone who needs a truly fresh page load.

Explore Fresh Reload and the rest of the Owlexio collection at:

https://owlexio-extensions.pages.dev

Click its toolbar icon to:

1. Clear Chrome's browser cache.
2. Reload the active tab with cache bypassed.
3. Show a short success or error badge on the extension icon.

## Important scope note

Chrome's extension API clears the browser cache for the whole Chrome profile. It cannot clear cache for only the active website. Fresh Reload hard-reloads only the active tab.

The extension does not clear cookies, site storage, passwords, form data, history, downloads, or saved logins.

## Install locally

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the `fresh-reload` folder.
5. Pin **Fresh Reload** to the toolbar.
6. Open a normal website and click the extension icon.

## Permissions

- `browsingData`: required to clear Chrome's cache.
- `activeTab`: grants temporary access to reload the tab whose toolbar button was clicked.

Fresh Reload does not read page content, collect browsing activity, or transmit data.

## Development

Run the checks:

```sh
npm test
npm run check
```

Build the Chrome Web Store ZIP:

```sh
npm run package
```

## Support

If Fresh Reload saves you time, you can support future extensions at:

https://www.buymeacoffee.com/owlexio
