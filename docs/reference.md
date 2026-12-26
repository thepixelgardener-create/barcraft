# Reference & Development

## Studio keyboard shortcuts

Barcraft Studio is an Omarchy keyboard panel:

- **Arrows** or `hjkl` — move cursor
- `←` / `→` — adjust slider or option
- `Return` / `Space` — pick skin, activate control, or toggle a slider's **Auto**
- `1`–`5` — jump to **Skins · Colors · Layout · Effects · Behavior**
- `R` / `Del` — rename or delete a saved skin
- `Ctrl+Z` / `Ctrl+Shift+Z` — [undo or redo](#undo) a change to a skin
- `Del` on a tile in **Skins → Artwork only** — clear the artwork
- `Esc` — close panel
- `Tab` — move to the next bar panel

---

## Undo

Undo takes back the last change to a skin, whichever display it was on: picking one, each setting you change, **Paste**, **Reset**, **Use main skin** and Omarchy standard. Picking another skin over unsaved edits doesn't lose them either.

Press `Ctrl+Z` in Studio, click the arrows beside the tabs, or run `omarchy-shell barcraft undo`.

- The last 50 changes are kept until the shell restarts.
- A saved skin you have overwritten or deleted since comes back as unsaved edits, with what it held at the time.
- Skin files stay as they are, and so do auto-hide timing, the Omarchy menu and the update check.

---

## Keybindings & IPC

In `~/.config/hypr/bindings.lua`, the same way Omarchy binds its own panels:

```lua
o.bind("SUPER + ALT + B", "Barcraft Studio", { panel = "thepixelgardener.barcraft" })
o.bind("SUPER + B", "Peek the bar", { ipc = "barcraft.reveal" })
o.bind("SUPER + SHIFT + B", "Next bar skin", { ipc = "barcraft.next" })
```

CLI / IPC commands:

```bash
omarchy-shell shell toggle thepixelgardener.barcraft   # open/close the Studio
omarchy-shell barcraft studio layout                   # skins, colors, layout, effects, behavior
# The original names presets, geometry and surface also work.
omarchy-shell barcraft restoreButton                   # put the Studio button back on the bar if removed; prints restored, present or error
omarchy-shell barcraft reveal                          # peek an auto-hidden bar out
omarchy-shell barcraft next                            # cycle Standard, theme, Essentials and saved skins; prints the new one's name
omarchy-shell barcraft setSkin statusline              # any skin id, "standard" or "theme"
omarchy-shell barcraft toggleStandard                  # Omarchy's own bar look on/off
omarchy-shell barcraft toggleAutoHide
omarchy-shell barcraft followTheme
omarchy-shell barcraft undo                            # back to before the last change to a skin; prints the skin now on, or nothing to undo
omarchy-shell barcraft redo                            # and forward again
omarchy-shell barcraft current                         # prints the skin id, "standard", "theme" or "draft"
omarchy-shell barcraft doctor                          # health report, with widgets that didn't load or miss a service
omarchy-shell barcraft ping                            # prints ok while Barcraft is the bar
```

---

## What 1.x keeps

From 1.0.0 on, these only change in a 2.0:

- **Skins.** A skin or theme skin that loads in 1.0 loads in every 1.x and means the same: `format = 1` with every key, value and range in the [TOML reference](skins.md#complete-bar-skin-toml-reference). New keys come with a higher `format`, so an older Barcraft still takes what it knows.
- **Names.** The 35 built-in skins keep their ids, in `preset = "islands"` as well as in `setSkin islands`. Their looks may be refined.
- **Commands.** Every `omarchy-shell barcraft` command above keeps its name, its argument and what it prints. Only the `doctor` report is meant for people and may change.
- **Your setup.** Updates keep the skins in `~/.config/omarchy/bar/skins/` and the settings in `bar.barcraft`.

`tests/promise.test.js` fails when one of these breaks.

---

## How it fits Omarchy

| Omarchy foundation | Barcraft |
| --- | --- |
| Feature settings in `shell.json` | `bar.barcraft`, beside `position`, `background` and `layout`; written via `mutateShellConfig`, so `omarchy bar defaults` resets it too |
| User bar files in `~/.config/omarchy/bar/` | Saved skins in `~/.config/omarchy/bar/skins/` |
| Theme tokens in `shell.toml` / `shell.<section>.toml` | A theme ships its skin as `[bar-skin]` in `shell.bar-skin.toml`, or in a full `shell.toml` it already has |
| `[bar]` icon tokens in `~/.config/omarchy/shell.toml` | Icon scale writes `[bar]` tokens marked `# barcraft`, never overwriting user lines |
| `omarchy-bar background` (Glassy, Hyprland blur) | Glass blur toggle drives the same switch |
| Omarchy menu extensions | Opt-in **Appearance → Menu Bar → Barcraft**, with shortcuts for Studio, Standard, the theme skin when available and Essentials |
| OSD (`omarchy osd`) | Skin switches via keybinding, right-click, or IPC show the skin name |
| `~/.config/omarchy/hooks/post-update.d/` | Opt-in check after Omarchy updates for upstream bar changes |
| [omacom/omarchy-ui](https://github.com/omacom/omarchy-ui) | Studio uses the vendored UI kit (`kit/`), matching Omarchy Control |
| `Style.duration`, `Translations`, `PlainText` | Follows animations toggle, live locale (English & German), and safe plain-text sinks |

---

## What Barcraft writes

- `~/.config/omarchy/shell.json` → `bar.barcraft`: active skin, standard switch, per-monitor skins, preferences, and unsaved draft. (Barcraft 0.2's `~/.config/omarchy/barcraft.toml` migrates once to `barcraft.toml.migrated`. If that state never reached `shell.json`, Barcraft recovers it from `.migrated` once, then renames the file `barcraft.toml.migrated.restored`.)
- `~/.config/omarchy/bar/skins/*.toml`: skins you save in the Studio.
- `~/.config/omarchy/shell.toml`: only when a skin sets `icon-scale` != `1.00`; writes `[bar]` icon tokens marked `# barcraft` and removes them again at `1.00`.
- **Opt-in only** (toggled off by default in Studio → Behavior → Omarchy): a fenced `// barcraft:begin` … `// barcraft:end` block in `~/.config/omarchy/extensions/omarchy-menu.jsonc`, and `~/.config/omarchy/hooks/post-update.d/barcraft-sync`. Turning a toggle off removes its managed entries. Barcraft leaves conflicting sections and modified hooks in place.
- In `shell.toml` and `omarchy-menu.jsonc` Barcraft changes only its own lines, and only if nobody else changed the file meanwhile. On a file system that can't swap two files in one step, it leaves both alone.
- Glass blur invokes `omarchy-bar background glassy|opaque|none`, the same switch as Omarchy's menu. That command and the shell each rewrite all of `shell.json`, so Barcraft saves its settings first and then nothing until the shell shows the new background.

### When another bar takes over

Switching bars and `omarchy plugin remove` both put Omarchy's own look back. Barcraft restores the background from before its blur and removes its icon sizes, menu entries and update hook. Everything comes back when Barcraft does.

- It only removes what it wrote. A background you changed since, a hook you edited and every other line in those files stay.
- `bar.barcraft`, the Studio button's place in `bar.layout` and your saved skins stay too. Only Barcraft reads them.
- The shell has to be running. If you remove Barcraft while it is stopped, the changes above stay until you undo them.

### When Omarchy's defaults replace `shell.json`

Some programs empty a file before they write it. If Omarchy reads `shell.json` at that moment, it shows its own bar until the file has text again, and that bar can save Omarchy's defaults over the file ([omarchy#12990](https://github.com/omacom/omarchy/issues/12990)).

Barcraft watches `shell.json` for four seconds after its bar goes away. If the defaults turn up, it writes back what the program saved or, if the program doesn't finish within three seconds, the settings from before. `journalctl -t barcraft` shows when that happened.

- `omarchy bar defaults`, `omarchy refresh shell`, switching bars, deleting the file and pointing its link elsewhere all do what they say.
- If the program never finishes, the settings from before go back only into the file they were in. The defaults stay when a new file has taken its place, or when your settings have more than 32,000 characters.
- Settings can hold passwords, so they come back with the permissions they had or not at all.

---

## Development

```bash
node tests/security.test.js                            # plain text, shared tooltip and OSD, menu actions, update limits
node tests/barmodel.test.js                            # fullscreen input model, first-run Studio button placement, widget report
node tests/skinparser.test.js                          # parser, diagnostics, TOML, shell.json state, menu block, icon tokens
node tests/skinstore.test.js                           # atomic file I/O, race-safe writes and removals, guarded deletes, rename rollback, slow-save guards
node tests/background.test.js                          # Omarchy's Glassy with blurred skins, picked in any rhythm and saved to slow disks
node tests/leave.test.js                               # what goes back to Omarchy when another bar takes over
node tests/promise.test.js                             # what every 1.x keeps: skin format, names, commands, settings
node tests/undo.test.js                                # undo and redo on every display, also past saves, renames and deletions
./scripts/qmllint.sh                                   # Qt 6 qmllint gate matching Omarchy's shell/.qmllint.ini
tests/qt.sh                                            # the real engine and Studio in Qt, every control by keyboard and mouse, and the parts they are made of
tests/real-shell.sh                                    # installs and uses Barcraft in Omarchy's hidden test session, on the latest release and on dev
omarchy plugin validate .
omarchy agent look plugin .
scripts/sync-upstream.sh --check                       # check if Omarchy's bar changed since last sync
scripts/sync-upstream.sh                               # 3-way merge Omarchy's bar into Bar.qml / BarModel.js
```

### Architecture notes

- **Vendored UI kit**: `kit/` tracks [omacom/omarchy-ui](https://github.com/omacom/omarchy-ui) at a pinned revision (`kit/KIT_REV`, `9d853ab`). `KitTheme.qml` bridges shell theme colors through `kit/Theme/ThemeSource.qml` (no C++ required) and loads lazily in `BarWidget.qml` only while Studio is open. Update with `node tools/vendor-kit.js /path/to/omarchy-ui`.
- **Safe text input**: text fields use `LineField.qml` instead of Qt's `TextInput` to avoid Qt 6.12.0's clipboard-read stall inside the shell.
- **Upstream bar sync**: `Bar.qml` layers Barcraft onto Omarchy's bar (`upstream/VERSION` + `upstream/*.orig`, synced to Omarchy 4.6.3). `BarModel.js` is Omarchy's with stricter input checks. Barcraft's own layout helpers live in `BarcraftLayout.js`. After an Omarchy update, run `scripts/sync-upstream.sh` (and `--mark-synced` after resolving any conflict).
- **Version**: `manifest.json` and `pluginVersion` in `SkinEngine.qml` carry the same one, which `tests/promise.test.js` checks. After `omarchy plugin update` the shell runs the old code with the new manifest until it restarts, so Barcraft compares the two and asks for the restart.
- **Engine lookup**: `BarWidget.qml` locates `barcraftEngine` by walking up its parent bar strip instead of a `.pragma library`, since Omarchy loads bar and widget entry points under distinct QML URLs.

| File | Role |
| --- | --- |
| [`SkinParser.js`](../SkinParser.js) | TOML subset, diagnostics, validation, built-in skins, theme palette parsing, `shell.json` state |
| [`OmarchyFiles.js`](../OmarchyFiles.js) | Verified file I/O & scanner scripts, `shell.toml` icon tokens, `omarchy-menu.jsonc` block, hook digests, clean-up when another bar takes over, semver |
| [`BarcraftLayout.js`](../BarcraftLayout.js) | First-run Studio button placement & `restoreButton` layout helpers, and the doctor's lines about the bar's widgets (kept out of `BarModel.js`, so bar syncs stay small) |
| [`SkinStore.qml`](../SkinStore.qml) | Verified atomic file I/O, saved-skin scanning, and `setpriv --pdeathsig` `inotifywait` directory watching |
| [`SkinEngine.qml`](../SkinEngine.qml), [`BarcraftIntegrations.qml`](../BarcraftIntegrations.qml) | State, per-monitor drafts & saving, live previews, Clear-Bar-safe blur sync, clipboard, doctor, menu/hook/icon/update integrations |
| [`SkinLook.qml`](../SkinLook.qml) | Resolved colors & geometry (`"auto"` included) per bar surface and thumbnail |
| [`Bar.qml`](../Bar.qml), [`BarcraftHost.qml`](../BarcraftHost.qml), [`BarAutoHide.qml`](../BarAutoHide.qml), [`SkinSurface.qml`](../SkinSurface.qml) | Omarchy 4.6 bar (`drawn()`, `BarMistPanel`, Quake console, `underFullscreen`, `sessionLocked`), engine/IPC host, auto-hide sensor, and skinned surfaces |
| [`UpdateNotice.js`](../UpdateNotice.js) | Remembers which installed update was announced, so each is announced once |
| [`WidgetRepair.qml`](../WidgetRepair.qml), [`WidgetRepair.js`](../WidgetRepair.js) | Brings widgets back when Omarchy rebuilds the bar without their components, and limits how often it may ask for a rescan |
| [`BarWidget.qml`](../BarWidget.qml), [`StudioContent.qml`](../StudioContent.qml), [`Studio*Tab.qml`](../StudioColorsTab.qml), [`StudioSkinCard.qml`](../StudioSkinCard.qml) | Bar pill widget, keyboard-driven Studio shell, lazy-loaded secondary tabs, shared Studio rows, and skin card tile |
| [`BarArtLayer.qml`](../BarArtLayer.qml), [`SignatureSurface.qml`](../SignatureSurface.qml), [`BarBezelOverlay.qml`](../BarBezelOverlay.qml), [`SkinThumbnail.qml`](../SkinThumbnail.qml) | Still art renderer, 3D bezels, and live Studio card previews |
| [`kit/`](../kit/), [`KitTheme.qml`](../KitTheme.qml), [`LineField.qml`](../LineField.qml) | Vendored Omarchy UI kit, lazy theme bridge, and clipboard-safe line input |
