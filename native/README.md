# Native helper (C++)

`geode-bridge.cpp` is an optional companion binary for the extension. Browsers can't run C++, so the extension talks to it through [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) instead.

What it does when the extension asks it to **Install to game**:

1. Receives the `.geode` file (base64) over stdin
2. Sanitizes the filename and saves it to `~/Downloads/WebGDMods` (or `%USERPROFILE%\Downloads\WebGDMods`), never overwriting an existing file
3. Hands the file to the OS file association, which Geode's installer picks up on Windows/macOS

If the helper isn't installed, the extension still works: the button just reports that the helper is missing and you can use the normal download instead.

## Commands

The extension sends length-prefixed JSON messages; the helper answers with JSON.

| Command | Fields | What it does |
| --- | --- | --- |
| `ping` | - | Reports version and the default folder |
| `install` | `fileName`, `data` (base64), `modsDir?` | Saves a `.geode` (into `modsDir` when given), never overwriting |
| `list-mods` | `modsDir?` | Lists installed and disabled `.geode` files with sizes |
| `toggle-mod` | `fileName`, `disable` (`"true"`/`"false"`) | Renames to `.disabled` or back |
| `remove-mod` | `fileName` | Deletes a mod file |

File names are sanitized (no path separators), so the mods manager can never touch files outside the mods folder.

## Build

Requires a C++17 compiler.

```sh
# Linux / macOS
npm run build:native
# -> dist/geode-bridge

# Windows (MinGW)
g++ -std=c++17 -O2 native/geode-bridge.cpp -o geode-bridge.exe -lshell32

# Windows (MSVC)
cl /std:c++17 /O2 /EHsc native\geode-bridge.cpp shell32.lib
```

## Register the helper

The host manifest must be named `com.webgdmodsupport.helper.json`, point `path` at the absolute path of the compiled binary, and be placed where your browser looks for it.

### Chrome / Edge / Brave / Chromium

1. Load the extension and copy its ID from `chrome://extensions` (or `edge://extensions`)
2. Edit `native/com.webgdmodsupport.helper.chrome.json`: replace `YOUR_EXTENSION_ID` and the `path`
3. Copy it to the right folder:
   - Linux: `~/.config/google-chrome/NativeMessagingHosts/` (or `~/.config/chromium/`, `~/.config/microsoft-edge/`, `~/.config/BraveSoftware/Brave-Browser/`)
   - macOS: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/` (or `~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/` for Edge)
   - Windows: any location, then add a registry value with the full path to the JSON as its data:
     - Chrome: `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.webgdmodsupport.helper`
     - Edge: `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.webgdmodsupport.helper`
     - Brave: `HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.webgdmodsupport.helper`

### Firefox

1. Edit `native/com.webgdmodsupport.helper.firefox.json`: set `path` to the binary (the `allowed_extensions` id matches the packaged Firefox build)
2. Copy it to:
   - Linux/macOS: `~/.mozilla/native-messaging-hosts/com.webgdmodsupport.helper.json`
   - Windows: `%APPDATA%\Mozilla\NativeMessagingHosts\com.webgdmodsupport.helper.json` (or the registry key `HKCU\Software\Mozilla\NativeMessagingHosts\com.webgdmodsupport.helper`)

Make sure the binary is executable (`chmod +x geode-bridge`).

## Mods folder

The helper saves files to `~/Downloads/WebGDMods` by default. Set the `WEBGD_MODS_DIR` environment variable to use a different folder - the tests use it to write into a temp directory.
