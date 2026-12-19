# WebGDModSupport

Geode mod support for [geometrydash.com](https://geometrydash.com): a dependency-free browser extension that adds a Geode mod browser to the official Geometry Dash website.

Open the site, click the **Geode Mods** button (or press <kbd>Alt</kbd>+<kbd>G</kbd>) and you can search the whole Geode index, read mod details, and download `.geode` files without leaving the page.

## Features

- Search and browse every mod published on the Geode index
- Mod detail view: description, developers, tags, supported platforms, minimum Geode version, links, and every published version
- One-click `.geode` downloads straight from the official CDN
- Rendered in a shadow root, so it never clashes with the site's own styles
- No tracking, no external dependencies, no background service worker

## Install

Grab the latest zip from the [Releases](../../releases) page.

**Chrome / Edge / Brave**

1. Unzip `webgdmodsupport-v*-chrome.zip`
2. Open `chrome://extensions` and enable **Developer mode**
3. Click **Load unpacked** and select the unzipped folder

**Firefox**

1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…** and pick `manifest.json` inside the unzipped `webgdmodsupport-v*-firefox.zip`

Once installed, visit geometrydash.com and look for the **Geode Mods** button in the bottom-right corner.

## Development

There is nothing to build: plain JavaScript, CSS and JSON in `extension/`.

```sh
npm run icons     # regenerate the PNG icons
npm run package   # build dist/*.zip for Chrome and Firefox
```

Open `preview.html` in a browser (or serve it with any static server) to try the UI without installing the extension.

## Releases

Every push that changes files under `extension/`, `scripts/` or `package.json` triggers the [Release workflow](.github/workflows/release.yml):

1. `scripts/next-version.mjs` bumps the patch version (or keeps it if the current version was never tagged), syncing `package.json` and `extension/manifest.json`
2. The bump is committed back to `main` with `[skip ci]`
3. `scripts/package.mjs` builds the Chrome and Firefox zips
4. A new GitHub release `vX.Y.Z` is published with both zips attached

So every file change ships as its own release automatically.

## How it works

The extension is a single content script bundle that runs on `geometrydash.com`:

- `extension/content/geode-api.js` – thin client for the public Geode API at `api.geode-sdk.org`
- `extension/content/browser-ui.js` – the modal UI (search, list, detail view), rendered in a shadow root
- `extension/content/main.js` – mounts the UI and the floating button
- `extension/content/browser.css` – all styles, scoped to the shadow root

## Disclaimer

This is an unofficial fan project. It is not affiliated with Geode or RobTop Games. Mod data comes from the public Geode index API (api.geode-sdk.org); mods are the property of their respective authors.

## License

[MIT](LICENSE)
