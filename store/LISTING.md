# Store listing copy

Everything you need to paste into the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole). Items marked *(generate)* already exist in this repo.

- **Name** (75 char max): `Geode Mod Browser for geometrydash.com`
- **Short description** (132 char max): `Browse, search and download Geode mods for Geometry Dash without leaving geometrydash.com.`
- **Category**: Tools
- **Language**: English
- **Store icon**: `extension/icons/icon128.png` *(generate)*
- **Promo tile (440x280)**: `store/promo-440x280.png` *(generate)*
- **Screenshots** (1280x800, 1-5): `store/screenshots/01-mod-browser.png`, `02-mod-detail.png`, `03-mod-menus.png`, `04-upload.png` *(generate)*

## Detailed description

```
Geode mod support for geometrydash.com.

This extension adds a "Geode Mods" browser to the official Geometry Dash website (Alt+G opens it from anywhere on the page), so you can find and download mods without leaving the site.

FEATURES

• Geode Index: search and browse every mod published on the Geode index, with descriptions, developers, tags, supported platforms, minimum Geode version, links and full version history.
• Community Uploads: browse mods uploaded by players through the extension.
• Upload your own mods: publish a .geode file with your own GitHub token, and everyone using the extension can download it.
• Mod Menus: a curated directory of popular GD mod menus and tools (Eclipse Menu, Prism Menu, GDH, Mega Hack) with links to their official pages.
• One-click .geode downloads, straight from the official CDN or GitHub release assets.
• Optional "Install to game" through a small native helper you can build yourself (see the project README).

The extension renders its UI in a shadow root, so it never interferes with the website's own styles. No tracking, no analytics, no external dependencies.

This is an unofficial fan project, not affiliated with Geode or RobTop Games. Mod data comes from the public Geode index API (api.geode-sdk.org). Mods are the property of their respective authors.

Source code: https://github.com/UsualGothubGeek92735/WebGDModSupport
```

## Notes for review

- Works without any account: browsing and downloading never asks for anything. The GitHub token is only needed for uploading your own mods.
- The `nativeMessaging` permission is used by an optional helper the user installs and registers themselves; the extension works fully without it.
- No remote code is loaded: everything ships inside the package.
