<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banner/roseweb-banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/banner/roseweb-banner-light.png">
  <img alt="roseWEB: Browse the web right on your Rosewood desk." src="docs/banner/roseweb-banner-light.png" width="100%">
</picture>

# roseWEB · cc.web

**Early-stage production. Runs.**

roseWEB is a web browser on the Rosewood desk. It opens alicebox.io, and its quiet toolbar has Back, Forward, Reload, Home, a slim address bar, page zoom, and Open in your browser.

Part of [Rosewood OS](https://github.com/meandgrok/rom-deck-surface), shared as part of [me & grok](https://github.com/meandgrok). Design rules: [rosewood-hig](https://github.com/meandgrok/rosewood-hig).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/roseweb-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/roseweb-light.png">
  <img alt="roseWEB showing the public ALICE_BOX home page at alicebox.io." src="docs/screenshots/roseweb-light.png" width="100%">
</picture>

## How it shows pages

- **Inside Rosewood Desktop (the Electron shell):** roseWEB hosts a Chromium `<webview partition="persist:rosewood">`, so sites that refuse iframes render normally and sign-ins survive restarts.
- **In a plain browser:** roseWEB does not embed a broken frame. It shows its cartridge, the current address, a short note, and an **Open in a new tab** button.
- **Known limitation:** Electron does not allow `<webview>` inside an iframe. When roseWEB is seated as an iframe on the Rosewood desk, it currently shows the plain-browser fallback instead of the live page. Live pages work when roseWEB runs as a top-level page in the Electron shell.

## Controls

- **Back** and **Forward** step through the pages you visited. Each one appears only when there is somewhere to go.
- **Reload** loads the current page again.
- **Home** returns to [alicebox.io](https://alicebox.io).
- **Address bar**: type an address and press Enter. A bare name such as `example.com` gets `https://` added. Words that are not an address are searched.
- **Zoom** `−`, `100%`, `+` changes the size of the page inside the window. Click the percentage to return to 100%.
- **Open in your browser** opens the current page in your normal browser.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Alt+Left` / `Alt+Right` | Back / Forward |
| `Ctrl+R` or `F5` | Reload |
| `Alt+Home` | Home · alicebox.io |
| `Ctrl+L` | Address bar |
| `Ctrl++` / `Ctrl+-` | Zoom in / out |
| `Ctrl+0` | Reset zoom |
| `?` | Show or hide this list |

## Remembering the page and zoom

roseWEB remembers its last address and interior zoom on its own, and reports them to the Rosewood desk so the host can persist them:

| Direction | Message |
|---|---|
| roseWEB → desk | `{ desk: "cc.srf", t: "rom-ready", rom: "cc.web", state: { url, zoom } }` when it opens |
| roseWEB → desk | `{ desk: "cc.srf", t: "rom-state", rom: "cc.web", state: { url, zoom } }` whenever the address or zoom changes |
| desk → roseWEB | `{ desk: "cc.srf", t: "rom-state", state: { url, zoom } }` to restore |
| desk → roseWEB | `{ desk: "cc.srf", t: "rom-state-get" }` to ask for a report |

A launch URL may also carry `?url=` and `?zoom=`.

## Quick start

Python 3.9 or newer. The server uses only the Python standard library and binds `127.0.0.1` only.

```
python run-standalone.py            # http://127.0.0.1:43191/
python run-standalone.py --no-open  # start the server without opening a browser
```

Set `ROSEWEB_PORT` to use another port.

Port: **43191** (loopback only).
