<img src="assets/icon.svg" width="64" height="64" alt="">

# Barcraft Bar

[![CI](https://github.com/thepixelgardener-create/barcraft/actions/workflows/ci.yml/badge.svg)](https://github.com/thepixelgardener-create/barcraft/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/thepixelgardener-create/barcraft)](https://github.com/thepixelgardener-create/barcraft/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Ship a matching bar with your Omarchy theme — recipients keep their own widgets.**

Barcraft Bar (`thepixelgardener.barcraft`) is a skinnable full-bar replacement built directly on Omarchy's own bar. Theme authors can drop an optional `[bar-skin]` TOML file into a theme so anyone who switches to it gets the matching bar design automatically, while keeping their own widgets, popups, drag-and-drop layout, and per-monitor overrides. Settings live in `shell.json`, and `"auto"` tokens follow your Omarchy theme and Hyprland geometry.

![Barcraft Studio switching between skins](assets/barcraft-demo.webp)

## What's included

- **27 built-in skins** across eight Essentials, 16 Omarchy signatures and three Wild Craft designs. See the [complete preset list](docs/skins.md).
- **Quick access** through right-click cycling or the optional **Appearance → Menu Bar → Barcraft** menu. Open Studio for the full gallery and your saved skins.
- **Omarchy standard switch** — jump back to pixel-identical stock `omarchy.bar` anytime while keeping Studio and saved skins ready.
- **Keyboard-first Studio** — hover or move the cursor (`hjkl`/arrows) to preview live, apply a full skin or just its artwork, edit colors, layout, effects and behavior, and assign per-monitor skins across displays.
- **Share the look, keep your widgets** — **Copy** and **Paste** `[bar-skin]` TOML from the Studio header with strict validation, line-level diagnostics, and one-click **Undo paste**.
- **Theme-native & still** — live `theme.<key>` swatches follow theme switches with automatic WCAG 4.5:1 ink contrast and zero looping animations.

![Selection of Barcraft skins](assets/skins-showcase.webp)

<details>
<summary>Studio screenshots (Skins · Colors · Layout · Effects · Behavior)</summary>

<table>
  <tr>
    <td><img src="assets/studio-skins.webp" alt="Barcraft Studio — Skins tab"></td>
    <td><img src="assets/studio-artwork.webp" alt="Barcraft Studio — Artwork only"></td>
  </tr>
  <tr>
    <td><img src="assets/studio-colors.webp" alt="Barcraft Studio — Colors tab"></td>
    <td><img src="assets/studio-geometry.webp" alt="Barcraft Studio — Layout tab"></td>
  </tr>
  <tr>
    <td><img src="assets/studio-surface.webp" alt="Barcraft Studio — Effects tab"></td>
    <td><img src="assets/studio-behavior.webp" alt="Barcraft Studio — Behavior tab"></td>
  </tr>
</table>

</details>

## Install

Requires **Omarchy 4 (Quattro)** with the Quickshell bar. No external dependencies or elevated privileges are required.

> **Barcraft replaces the bar.** Omarchy runs one bar at a time, so Barcraft can't run together with other bar plugins such as Station. A bar plugin's other features (services, widgets) only load while it is the active bar.

```bash
omarchy plugin add https://github.com/thepixelgardener-create/barcraft --enable
```

Barcraft switches to its bar and places the Studio button in the right section on first run. If you later remove the button and want it back, run `omarchy-shell barcraft restoreButton`.

From a local checkout: `ln -s "$PWD" ~/.config/omarchy/plugins/thepixelgardener.barcraft`, then `omarchy-shell shell rescanPlugins` and `omarchy bar use thepixelgardener.barcraft`.

### Remove

Turn off **Check after Omarchy updates** in Barcraft Studio first if you enabled it (so Barcraft removes only its own hook and leaves any custom hook untouched), then:

```bash
omarchy bar use omarchy.bar
omarchy plugin remove thepixelgardener.barcraft
```

## Compatibility

Tested on **Omarchy 4.6** (`4.6.0.r8743` and `4.6.0.r9000`), **Quickshell 0.3.2**, **Qt 6.12.1**, and **Hyprland 0.57.2**:

- **Stock bar & widgets:** all built-in widgets, popups, tooltips, drag-to-reorder, tray drawer, top/bottom/left/right edges, multi-monitor setups, Clear Bar + speckle mist in **Omarchy standard**, Quake console (`special:qconsole`) transitions, seamless restart cover (`drawn()`), and fullscreen/lock widget pausing (`underFullscreen`, `sessionLocked`).
- **Layout tools:** writes and reads Omarchy's own `bar.layout` in `shell.json`, so external layout editors such as **Settings Manager** work alongside Barcraft skins.
- **Third-party `bar-widget` plugins:** standalone, IPC, command, and popup widgets run identically to stock. Per Omarchy's shell security model (`pluginShellForBarEntry`), replacement bars receive a service-less facade rather than another plugin's live `Service.qml`, so third-party widgets that require a companion background service via `bar.shell` only expose that service on `omarchy.bar`.
- **Shared Omarchy config:** Barcraft writes into two files that other programs also edit: icon sizes in `~/.config/omarchy/shell.toml` and its menu block in `~/.config/omarchy/extensions/omarchy-menu.jsonc`. It swaps its version in atomically with `mv --exchange` (GNU coreutils 9.5+, which Omarchy ships) and checks the file it replaced. If another program saved in the meantime, or is still saving the file in place, its version is put back and Barcraft re-applies its change on top. On a filesystem without atomic exchange, Barcraft leaves these files alone.
- **Clean exit:** `omarchy bar use omarchy.bar` (or `omarchy bar reset`) returns immediately to the stock bar and preserves your `bar.background` setting (including Omarchy 4.6's default Clear Bar).

## Making Skins

Every skin is a plain `[bar-skin]` TOML block. You can make one in three ways:

1. **In Barcraft Studio** — pick a starting preset, tweak colors, layout, effects or widgets live, then **Save** from the draft bar (writes `~/.config/omarchy/bar/skins/<name>.toml`) or press **Copy** at the top of Studio to share it. Post skins in the pinned **[Share your skin](https://github.com/thepixelgardener-create/barcraft/issues/4)** thread; to try one, copy it and press **Paste** in Studio. Your widgets and layout stay, and **Undo paste** goes back.
2. **As a standalone TOML file** — drop a `.toml` file into `~/.config/omarchy/bar/skins/`. Start from any built-in `preset` and override only what you want:

   ```toml
   [bar-skin]
   name         = "Dev Accent"
   preset       = "statusline"
   border       = "accent"
   border-alpha = 0.55
   ```

3. **Inside an Omarchy theme** — add a `[bar-skin]` section to your theme's `shell.toml` or a dedicated `shell.bar-skin.toml`. Omarchy ignores it without Barcraft, and Barcraft applies it automatically when **Follow theme skin** is on.

See the **[Skin Authoring Guide](docs/skins.md)** for the full `[bar-skin]` TOML reference, `"auto"` tokens, `theme.<key>` live colors, and adding custom `BarArtLayer` artwork.

## Docs & Links

- **[Share your skin](https://github.com/thepixelgardener-create/barcraft/issues/4)** — community `[bar-skin]` TOML thread
- **[Skin Authoring Guide & TOML Reference](docs/skins.md)** — creating, sharing, theme-shipping, and contributing skins
- **[Keybindings, IPC, Omarchy Integration & Development](docs/reference.md)** — `bindings.lua`, `omarchy-shell barcraft` commands, files written, tests, and upstream sync
- **[Changelog](CHANGELOG.md)** — release history
- **[MIT License](LICENSE)** — built on Omarchy's bar and [omacom/omarchy-ui](https://github.com/omacom/omarchy-ui)
