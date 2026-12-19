# Web mods

Web mods change **geometrydash.com itself** - not the Geometry Dash game. They are plain JSON (or CSS) files that the extension applies to the page on every load. Unlike `.geode` files they don't need C++ and never touch the game.

## Format

A `.json` web mod looks like this:

```json
{
  "id": "my-mod",
  "name": "My Mod",
  "version": "1.0.0",
  "author": "you",
  "description": "What it does",
  "enabled": true,
  "css": "#some-element { color: pink; }",
  "html": [
    {
      "selector": "body",
      "position": "beforeend",
      "content": "<div id='my-panel'>Hello!</div>"
    }
  ]
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `name` | yes | Shown in the My Mods tab |
| `css` | one of `css`/`html` | Injected as a constructed stylesheet |
| `html` | one of `css`/`html` | Array of injections: `selector` (CSS selector for the target), `position` (`beforeend`, `afterbegin`, `before`, `after`), `content` (HTML string) |
| `id` | no | Generated if missing; reusing an id replaces the old mod |
| `version`, `author`, `description`, `enabled` | no | Metadata |

A plain `.css` file can be added too - the filename becomes the mod name.

Limits: 200 KB of CSS and 200 KB of HTML, at most 20 injections, 50 stored mods.

## No JavaScript, on purpose

Web mods cannot run JavaScript. The extension's sanitizer strips `<script>`, `<iframe>`, event handler attributes (`onclick`, `onerror`, …) and `javascript:` URLs from injected HTML. That keeps mods safe to share and install - a web mod can restyle the page and add markup, but never execute code.

## Install

Open the extension → **My Mods** → **Add web mod**, pick the `.json`/`.css` file, and the page reloads with the mod applied. Toggle or remove it from the same list.

The example [`more-levels.webmod.json`](more-levels.webmod.json) adds a levels panel to the site.
