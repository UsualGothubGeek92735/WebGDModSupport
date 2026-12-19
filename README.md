# WebGDModSupport

Geode mod support for [geometrydash.com](https://geometrydash.com): a dependency-free browser extension that adds a Geode mod browser to the official Geometry Dash website.

Open the site, click the **Geode Mods** button (or press <kbd>Alt</kbd>+<kbd>G</kbd>) and you can search the whole Geode index, browse community uploads, and download `.geode` files without leaving the page.

## Features

- **Geode Index tab** – search and browse every mod published on the Geode index (the index is entirely community-made mods)
- **Community Uploads tab** – mods uploaded by players through this extension, hosted in the [community repo](https://github.com/UsualGothubGeek92735/WebGDModSupport-Community)
- **Mod Menus tab** – a curated directory of GD mod menus and tools (Eclipse Menu, Prism Menu, GDH, Mega Hack) with links to their official pages
- **Upload your own mods** – publish a `.geode` file straight from the extension with your GitHub token, and everyone using the extension can download it
- Mod detail view: description, developers, tags, supported platforms, minimum Geode version, links, and every published version
- One-click `.geode` downloads straight from the official CDN or GitHub release assets
- Rendered in a shadow root, so it never clashes with the site's own styles
- No tracking, no external dependencies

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

## Uploading your own mods

The extension can publish your `.geode` files as releases in the [community repo](https://github.com/UsualGothubGeek92735/WebGDModSupport-Community), where everyone using the extension can find and download them.

1. Create a [fine-grained GitHub token](https://github.com/settings/tokens) with **Contents: read and write** access to the community repo
2. Open the extension, go to **Community Uploads → Upload a mod**, paste the token and save it
3. Fill in the mod details, pick your `.geode` file and publish

The token is stored locally in the extension (`chrome.storage.local`) and is only sent to GitHub. You need write access to the community repo to upload; if you don't have it, open an issue there with your mod attached, or submit to the official [Geode index](https://geode-sdk.org/mods).

## Development

There is nothing to build: plain JavaScript, CSS and JSON in `extension/`.

```sh
npm test          # tests the background GitHub bridge with stubbed APIs
npm run icons     # regenerate the PNG icons
npm run package   # build dist/*.zip for Chrome and Firefox
```

Open `preview.html` in a browser (or serve it with any static server) to try the UI without installing the extension. In the preview, browsing works but uploading does not (it needs the extension runtime).

## Releases

Every push that changes files under `extension/`, `scripts/` or `package.json` triggers the [Release workflow](.github/workflows/release.yml):

1. `scripts/next-version.mjs` bumps the patch version (or keeps it if the current version was never tagged), syncing `package.json` and `extension/manifest.json`
2. The background bridge tests run
3. The bump is committed back to `main` with `[skip ci]`
4. `scripts/package.mjs` builds the Chrome and Firefox zips
5. A new GitHub release `vX.Y.Z` is published with both zips attached

So every file change ships as its own release automatically.

## How it works

- `extension/content/geode-api.js` – thin client for the public Geode API at `api.geode-sdk.org`
- `extension/content/github-client.js` – content-script client for the background bridge, with a preview fallback
- `extension/content/mod-menus-data.js` – curated mod menu directory data (edit this to add or update entries)
- `extension/content/browser-ui.js` – the modal UI (tabs, search, list, detail, upload), rendered in a shadow root
- `extension/content/main.js` – mounts the UI and the floating button
- `extension/content/browser.css` – all styles, scoped to the shadow root
- `extension/background/github-bridge.js` – GitHub API calls for community uploads/downloads; the token never leaves extension storage

## Disclaimer

This is an unofficial fan project. It is not affiliated with Geode or RobTop Games. Mod data comes from the public Geode index API (api.geode-sdk.org); mods are the property of their respective authors. Community uploads are user-generated: download and install them at your own risk.

## License

[MIT](LICENSE)
