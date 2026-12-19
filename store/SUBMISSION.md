# Publishing to the Chrome Web Store

The extension is ready to submit, but the actual submission has to be done by you: it requires your Google account, a one-time US$5 developer registration fee, and Google's review. Nothing in this repo can log into your account for you.

## Step by step

1. **Register** at the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole) (US$5 one-time fee, verify your email).
2. **Build the upload**: `npm run package` and use `dist/webgdmodsupport-v<version>-chrome.zip`.
3. Click **New item** and upload the zip. Fix any manifest warnings Chromium reports (there should be none - the manifest is validated by `npm test` and the extension packs cleanly with `chromium --pack-extension`).
4. **Store listing**: fill in the fields from [`LISTING.md`](LISTING.md) and upload:
   - store icon: `extension/icons/icon128.png`
   - screenshots: `screenshots/*.png`
   - promo tile: `promo-440x280.png`
5. **Privacy practices**: use the answers in [`PERMISSIONS.md`](PERMISSIONS.md) and host [`PRIVACY.md`](PRIVACY.md) at a public URL for the privacy policy field.
6. **Distribution**: Public, all regions (or limit as you prefer).
7. **Submit for review.** Reviews usually take a few days. If it is rejected, the reason will point at a policy page - fix, bump, re-upload.

## After the first submission

Later versions can be uploaded the same way from the dashboard (or via the Chrome Web Store API with OAuth credentials). Every release this repo generates is a valid upload candidate.

## Note on `nativeMessaging`

The permission is justified in `PERMISSIONS.md`. Reviewers sometimes ask about it - the extension must keep working without the helper (it does), and no remote code is involved.
