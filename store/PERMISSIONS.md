# Permission justifications

Answers for the Chrome Web Store dashboard's **Privacy practices** tab.

## Single purpose

> Browse, search and download Geometry Dash mods from geometrydash.com, and optionally publish your own mods.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `storage` | Saves the user's GitHub token (only if they choose to upload mods) and small UI preferences locally in the browser. Nothing is sent to the developer. |
| `nativeMessaging` | Talks to an optional native helper that the user builds and registers themselves, so "Install to game" can save a downloaded `.geode` file and hand it to Geode. The extension works without it. |

## Host permission justifications

| Host | Why |
| --- | --- |
| `https://api.geode-sdk.org/*` | Fetches the public Geode mod index (search results and mod details). |
| `https://cdn.geode-sdk.org/*` | Downloads `.geode` files when the user chooses "Install to game". |
| `https://github.com/*` | Downloads community-uploaded `.geode` release assets. |
| `https://objects.githubusercontent.com/*` | Final redirect target for GitHub release asset downloads. |
| `https://api.github.com/*` | Lists community uploads, validates the user's token, and creates releases when the user publishes a mod. |
| `https://uploads.github.com/*` | Uploads the user's `.geode` file when they publish a mod. |

## Data usage answers

- **Does it collect or transmit user data?** It stores one piece of user-provided data locally: a GitHub personal access token, plus the associated GitHub username. The token is sent only to `api.github.com` / `uploads.github.com` over HTTPS, never to the developer (there is no developer server).
- **Personally identifiable information?** The GitHub username is attached to releases the user publishes. Published mods are public by design.
- **Authentication information?** Yes - the GitHub token, stored locally, only when the user opts into uploading.
- **Health, financial, personal communications, location, web history, user activity, website content?** No.
- **Does it sell or transfer data to third parties?** No.
- **Does it use data for purposes unrelated to the single purpose?** No.
- **Does it use remote code?** No - all code ships in the package.

## Privacy policy URL

The store requires a public URL. Host `store/PRIVACY.md` somewhere public first, for example:

- GitHub Pages for this repo (enable Pages, then use `https://<user>.github.io/WebGDModSupport/PRIVACY`), or
- the rendered file URL `https://github.com/UsualGothubGeek92735/WebGDModSupport/blob/main/store/PRIVACY.md`.
