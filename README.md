<h1 align="center">
  <img src="assets/icon.svg" width="56" height="56" alt=""><br>
  Barcraft Bar
</h1>

<p align="center">
  <strong>27 skins for Omarchy. Keep your widgets, shortcuts and layout.</strong><br>
  Preview changes live, design your own bar and choose a different look for each monitor.
</p>

<p align="center">
  <a href="https://github.com/thepixelgardener-create/barcraft/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/thepixelgardener-create/barcraft"></a>
  <a href="https://github.com/thepixelgardener-create/barcraft/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/thepixelgardener-create/barcraft/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#barcraft-studio">Studio</a> ·
  <a href="docs/skins.md">Skin guide</a> ·
  <a href="https://github.com/thepixelgardener-create/barcraft/issues/4">Share a skin</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

![Twelve Barcraft skins on the same widget layout, including Tokyo Night, Last Horizon, Jade Horse, Liquid and Matrix](assets/skins-showcase.webp)

**New in [0.99.5](CHANGELOG.md)** — `Ctrl+Z` takes back any change to a skin. The bar gets its widgets back by itself when Omarchy empties it. Switching to another bar or uninstalling leaves Omarchy the way it was.

## Install

Barcraft replaces the active bar on **Omarchy 4 (Quattro)**. It uses Omarchy’s own widgets, popups and drag-and-drop layout. Only one bar plugin can run at a time.

```bash
omarchy plugin add https://github.com/thepixelgardener-create/barcraft --enable
```

Click the **Barcraft** button on the right of your bar to open Studio. If you removed it, run `omarchy-shell barcraft restoreButton`.

There is nothing else to install. **Copy** and **Paste** use `wl-clipboard`, and `inotify-tools` notices skin files you edit. Both come with Omarchy.

<details>
<summary><strong>Update, check the installation or switch back to Omarchy</strong></summary>

Update a GitHub installation and restart the shell, which runs the old version until then. The doctor shows the version that runs, the active skin, monitor assignments, widgets and saved-skin folder.

```bash
omarchy plugin update thepixelgardener.barcraft
omarchy restart shell
omarchy-shell barcraft doctor
```

Choose **Omarchy** in Studio for the stock look while keeping Barcraft active. To switch back to the built-in bar, run `omarchy bar use omarchy.bar`.

To uninstall, run

```bash
omarchy plugin remove thepixelgardener.barcraft
```

Either way Omarchy looks the way it did before. Barcraft takes back its blur, icon sizes, menu entries and update hook, and keeps your skins and settings in case you return.

</details>

## Barcraft Studio

Hover over a skin or move with the arrow keys or `hjkl` to preview it on your bar. Press **Enter** to apply it or **Esc** to close Studio. Use **1–5** to switch tabs.

| Full skin | Artwork only |
| --- | --- |
| Choose from 8 Essentials, 16 Omarchy signatures and 3 Wild Craft designs. | Keep your current layout and apply just the artwork. Choose **Clean** to remove it. |
| ![Full skin gallery with Liquid selected](assets/studio-skins.webp) | ![Artwork gallery with Clean and the 19 illustrated designs](assets/studio-artwork.webp) |

**Right-click** the Barcraft button to cycle through Omarchy standard, your theme’s skin when available, Essentials and your saved skins. The full gallery stays in Studio.

<details>
<summary><strong>Explore Colors, Layout, Effects and Behavior</strong></summary>

| Colors | Layout |
| --- | --- |
| Follow your theme, choose icon colors or tint the artwork. | Adjust bar size, spacing and margins for horizontal or vertical bars. |
| ![Studio color controls](assets/studio-colors.webp) | ![Studio layout controls](assets/studio-geometry.webp) |

| Effects | Behavior |
| --- | --- |
| Tune opacity, blur and widget styling. Choose **Clean** for borders, shadows and bezels. | Configure auto-hide, the optional Omarchy menu and update checks. |
| ![Studio effects controls](assets/studio-surface.webp) | ![Studio behavior controls](assets/studio-behavior.webp) |

</details>

### Save and share a skin

1. Pick a preset and change a setting. Name the draft at the bottom of Studio and press **Save**.
2. Find it at the top of **Skins → Full skin → Your skins**. Each saved skin is a TOML file in `~/.config/omarchy/bar/skins/`.
3. Use **Copy** to [share your skin](https://github.com/thepixelgardener-create/barcraft/issues/4). Use **Paste** to try someone else’s design.
4. Press `Ctrl+Z` to take back a change, `Ctrl+Shift+Z` to bring it back. [More about undo](docs/reference.md#undo).

For a separate look on another display, select that monitor in Studio before applying a skin. Choose **Use main skin** to clear its override.

### Include a skin with your theme

Save the skin as `shell.bar-skin.toml` in your theme’s folder, next to `colors.toml`. With **Follow theme skin** enabled, Barcraft applies it when someone switches to your theme. Their widgets and layout stay in place. From 1.0 on, a skin that works [keeps working in every 1.x](docs/reference.md#what-1x-keeps).

```toml
[bar-skin]
name         = "Dev Accent"
preset       = "statusline"
border       = "accent"
border-alpha = 0.55
```

Don’t create a `shell.toml` for it: Omarchy would use that file instead of the colors it generates for your theme. The same block works as a standalone file in the saved-skin folder. See the [complete preset list and TOML guide](docs/skins.md) for live theme colors, automatic sizing and custom artwork.

## Compatibility

Tested on Omarchy 4.6.3 and on its development version of 25 December 2026 (`fea2783`), with Quickshell 0.3.2, Qt 6.12.1 and Hyprland 0.57.2.

- **Widgets and layout** — Barcraft uses Omarchy’s `bar.layout` in `shell.json`. Built-in widgets, the tray drawer and external layout editors work across all four screen edges.
- **Third-party widgets** — Standalone, IPC, command and popup widgets work on replacement bars.
- **What only Omarchy’s own bar can do** — Omarchy doesn’t give a replacement bar every background service, so a widget that asks for one may miss data. About a third of the marketplace’s most-copied bar widgets ask, and some of them have a fallback. Omarchy’s power panel shows no battery history and its agents panel no local models. Fixes for [widgets](https://github.com/omacom/omarchy/pull/13194) and [battery history](https://github.com/omacom/omarchy/pull/21626) are waiting at Omarchy. `omarchy-shell barcraft doctor` names the affected widgets on your bar.
- **Shared settings** — Icon scale and the optional menu integration use guarded edits to `shell.toml` and `omarchy-menu.jsonc`. If the filesystem lacks atomic exchange, Barcraft leaves those files alone. Its lines go again when you switch bars or uninstall. [See every file Barcraft writes](docs/reference.md#what-barcraft-writes).

<details>
<summary><strong>Develop from a local checkout</strong></summary>

For a fresh development install, run these commands from the repository root with no existing Barcraft installation. Changes in the checkout will affect your running bar.

```bash
ln -s "$PWD" ~/.config/omarchy/plugins/thepixelgardener.barcraft
omarchy-shell shell rescanPlugins
omarchy bar use thepixelgardener.barcraft
```

See the [development guide](docs/reference.md#development) for tests and upstream sync.

</details>

[Keyboard shortcuts and IPC](docs/reference.md) · [Omarchy Marketplace](https://omarchyplugins.com/plugin.html?id=thepixelgardener.barcraft) · [MIT license](LICENSE)

Built on [Omarchy’s bar](https://github.com/omacom/omarchy) and [omarchy-ui](https://github.com/omacom/omarchy-ui).
