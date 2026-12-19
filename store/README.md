# Chrome Web Store submission kit

Everything prepared for publishing the extension to the Chrome Web Store.

| File | Purpose |
| --- | --- |
| [`SUBMISSION.md`](SUBMISSION.md) | Step-by-step Chrome Web Store submission guide |
| [`EDGE.md`](EDGE.md) | Step-by-step Microsoft Edge Add-ons submission guide |
| [`LISTING.md`](LISTING.md) | Name, short/long descriptions, category, asset list |
| [`PERMISSIONS.md`](PERMISSIONS.md) | Permission justifications and privacy-practices answers |
| [`PRIVACY.md`](PRIVACY.md) | Privacy policy (host it at a public URL for the store form) |
| `screenshots/` | 1280x800 listing screenshots, rendered from the real UI |
| `promo-440x280.png` | Promo tile |

## Already done

- Extension builds cleanly for Chromium (validated with Chromium's own `--pack-extension`)
- Manifest validated by `npm test` (`scripts/test-manifest.mjs`)
- Listing copy, screenshots, promo tile, privacy policy and permission justifications
- Privacy-preserving design: no remote code, no analytics, no developer server

## Still needs the owner

Publishing itself: a Google account, the US$5 developer registration, and Google's review. See [`SUBMISSION.md`](SUBMISSION.md).
