# WebGDModSupport

Geode mod support for [geometrydash.com](https://geometrydash.com): a dependency-free browser extension that adds a Geode mod browser to the official Geometry Dash website.

Open the site, click the **Geode Mods** button (or press <kbd>Alt</kbd>+<kbd>G</kbd>) and you can search the whole Geode index, browse community uploads, and download `.geode` files without leaving the page.

## Features

- **Geode Index tab** – search and browse every mod published on the Geode index (the index is entirely community-made mods)
- **Community Uploads tab** – mods uploaded by players through this extension, hosted in the [community repo](https://github.com/UsualGothubGeek92735/WebGDModSupport-Community)
- **Mod Menus tab** – a curated directory of GD mod menus and tools (Eclipse Menu, Prism Menu, GDH, Mega Hack) with links to their official pages
- **Levels tab** – the classic main levels of Geometry Dash with their level IDs and difficulties
- **Upload your own mods** – publish a `.geode` file straight from the extension with your GitHub token, and everyone using the extension can download it
- **Apply mod** (optional) – a small C++ native helper saves a mod to disk, hands it to Geode and reloads the page; the extension works fine without it
- **My Mods tab** – lists the mods installed locally through the extension and lets you enable, disable or remove them (needs the native helper)
- **Web mods** – CSS/HTML mods that change geometrydash.com itself: add a `.json`/`.css` file, enable or disable it, and the page reloads with it applied. JavaScript is deliberately not supported - see [`webmods/README.md`](webmods/README.md)
- Mod detail view: description, developers, tags, supported platforms, minimum Geode version, links, and every published version
- One-click `.geode` downloads straight from the official CDN or GitHub release assets
- Rendered in a shadow root, so it never clashes with the site's own styles
- No tracking, no external dependencies

## Install

Grab the latest zip from the [Releases](../../releases) page.

### Supported browsers

| Browser | Build |
| --- | --- |
| Chromium, Chrome, Edge, Brave, Opera, Vivaldi | `webgdmodsupport-v*-chrome.zip` (one MV3 build for all Chromium browsers) |
| Firefox 121+ | `webgdmodsupport-v*-firefox.zip` |

**Chromium-based browsers**

1. Unzip `webgdmodsupport-v*-chrome.zip`
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, …) and enable **Developer mode**
3. Click **Load unpacked** and select the unzipped folder

**Firefox**

1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…** and pick `manifest.json` inside the unzipped `webgdmodsupport-v*-firefox.zip`

Once installed, visit geometrydash.com and look for the **Geode Mods** button in the bottom-right corner.

> **Chrome Web Store / Edge Add-ons:** not published yet. Everything needed for the submissions (listing copy, screenshots, promo tile, privacy policy, permission justifications, step-by-step guides) is ready in [`store/`](store/README.md) - publishing itself requires the owner's Google/Microsoft account and, for Chrome, the US$5 developer registration.

## Uploading your own mods

The extension can publish your `.geode` files as releases in the [community repo](https://github.com/UsualGothubGeek92735/WebGDModSupport-Community), where everyone using the extension can find and download them.

1. Create a [fine-grained GitHub token](https://github.com/settings/tokens) with **Contents: read and write** access to the community repo
2. Open the extension, go to **Community Uploads → Upload a mod**, paste the token and save it
3. Fill in the mod details, pick your `.geode` file and publish

The token is stored locally in the extension (`chrome.storage.local`) and is only sent to GitHub. You need write access to the community repo to upload; if you don't have it, open an issue there with your mod attached, or submit to the official [Geode index](https://geode-sdk.org/mods).

## Native helper (optional C++)

Browsers can't run C++, so the "Install to game" button talks to a small native messaging helper written in C++ (`native/geode-bridge.cpp`). When installed, it saves the downloaded `.geode` to `~/Downloads/WebGDMods` and hands it to Geode through the OS file association. Without it, the button tells you it's missing and you can use the normal download.

Build and register it with:

```sh
npm run build:native   # g++ -> dist/geode-bridge
```

See [`native/README.md`](native/README.md) for the browser-specific registration steps (Chrome, Edge, Brave and Firefox, on Linux/macOS/Windows).

## Development

There is nothing to build: plain JavaScript, CSS and JSON in `extension/`.

```sh
npm test          # background bridge tests + native helper tests (compiles the C++ with g++)
npm run icons     # regenerate the PNG icons
npm run package   # build dist/*.zip for Chrome and Firefox
npm run build:native  # compile the C++ helper to dist/geode-bridge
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
- `extension/content/native-client.js` – content-script client for the optional native helper
- `extension/content/mod-menus-data.js` – curated mod menu directory data (edit this to add or update entries)
- `extension/content/levels-data.js` – the main level directory shown in the Levels tab
- `extension/content/webmods.js` – web mod client, sanitizer and page-load applier
- `webmods/` – web mod format docs and an example mod
- `extension/content/browser-ui.js` – the modal UI (tabs, search, list, detail, upload), rendered in a shadow root
- `extension/content/main.js` – mounts the UI and the floating button
- `extension/content/browser.css` – all styles, scoped to the shadow root
- `extension/background/bridge.js` – GitHub API calls for community uploads/downloads plus native messaging; the token never leaves extension storage
- `native/geode-bridge.cpp` – the optional C++ native messaging helper (save + hand off `.geode` files)

## Disclaimer

This is an unofficial fan project. It is not affiliated with Geode or RobTop Games. Mod data comes from the public Geode index API (api.geode-sdk.org); mods are the property of their respective authors. Community uploads are user-generated: download and install them at your own risk.

## License

[MIT](LICENSE)
