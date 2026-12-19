# Publishing to Microsoft Edge Add-ons

Microsoft Edge runs the same Chromium MV3 build as Chrome, so `dist/webgdmodsupport-v<version>-chrome.zip` is the package to submit. Registration is free, but the submission needs your Microsoft account and Microsoft's certification review.

## Step by step

1. **Register** at [partner.microsoft.com/dashboard](https://partner.microsoft.com/dashboard) with a Microsoft account (Edge program, no fee).
2. **Build the upload**: `npm run package` and use `dist/webgdmodsupport-v<version>-chrome.zip`.
3. In the dashboard, create a **new extension** project and upload the zip.
4. **Properties**: name `Geode Mod Browser for geometrydash.com`, category Tools, language English.
5. **Store listing**: reuse the copy in [`LISTING.md`](LISTING.md) - Edge asks for a short description (132 chars), a detailed description, the store logo (`extension/icons/icon128.png`) and screenshots (`screenshots/*.png`).
6. **Privacy**: point at your hosted [`PRIVACY.md`](PRIVACY.md) URL and fill in the data-usage questions using [`PERMISSIONS.md`](PERMISSIONS.md).
7. **Submission options**: public visibility, all markets.
8. **Certify and submit.** Microsoft's certification usually takes a few days. Rejection reasons arrive by email and in the dashboard.

## Notes

- Edge Add-ons does not charge for registration and does not use the Chrome Web Store listing - it is a separate marketplace, so it needs its own submission even if the Chrome one is live.
- Later versions: upload a new package in the dashboard (or via the Edge Add-ons API with credentials).
- Everything in the package is already validated by `npm test` and by Chromium's own `--pack-extension`, so manifest rejections are unlikely.
