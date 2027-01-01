# Changelog

All notable changes to Barcraft are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.99.6] - 2027-01-01

### Security

- When the bar closes, Barcraft now keeps the contents of `shell.toml` and `omarchy-menu.jsonc` off command lines that other local users could read (omacom/omarchy-plugin-marketplace#19777).

## [0.99.5] - 2026-12-26

**After this update, run `omarchy restart shell` once.** Until then the shell keeps running the version from before.

### Added

- Eight new skins, which makes 35.
  - Essentials: **Tiles** wears the border of your windows, **Keycaps** has raised islands like the keys of a keyboard, **Vivid** is in your accent color, and **Dusk** fades from the theme's selection color into its background.
  - Omarchy signatures: **Nord** with northern lights over snowy peaks, **Everforest** with a cabin between misty pines, **Catppuccin** with a cat and its ball of yarn, and **Rose Pine** with a rose and pine sprigs on cream paper.
- The [animated marketplace preview](preview.gif) shows the same widgets in four skins — Tokyo Night, Last Horizon, Jade Horse and Gargantuan.
- The reference says [what 1.x keeps](docs/reference.md#what-1x-keeps): the skin format, the names of the built-in skins, the `omarchy-shell barcraft` commands and your settings.
- Undo and redo for every change to a skin: picking one, each setting, **Paste**, **Reset** and Omarchy standard, on every display. Press `Ctrl+Z` and `Ctrl+Shift+Z` in Studio, click the arrows beside the tabs, or run `omarchy-shell barcraft undo` and `redo`. Picking another skin no longer loses unsaved edits. This replaces **Undo paste**.
- **Your skins** also shows while it is empty, with a line on how to save one.
- After an update Barcraft reminds you to restart the shell: in a notification with a **Restart shell** button, in Studio under **Behavior**, and in the doctor. Until then Omarchy keeps running the old version (omacom/omarchy#6981), although the doctor used to name the new one.
- `omarchy-shell barcraft doctor` names widgets that didn't load, and widgets that may miss data because Omarchy keeps a background service to its own bar. The README explains that limit and links the fixes proposed to Omarchy.

### Changed

- The gallery in Studio is all pictures, evenly spaced. A tile shows the name of its skin when you point at it or reach it by keyboard, and the chosen skin has a frame in the accent color.
- Omarchy looks the way it did before when you switch to another bar or uninstall Barcraft. The background from before a blurred skin comes back, and Barcraft's icon sizes, menu entries and update hook go. They return when Barcraft does. Saved skins and settings stay. Uninstalling is now a single command, `omarchy plugin remove thepixelgardener.barcraft`.
- The theme guide recommends `shell.bar-skin.toml` only. It used to offer a `[bar-skin]` section in `shell.toml` first, but Omarchy stops generating shell colors for a theme that brings its own `shell.toml`. Themes that already ship a full one can keep the section there.
- Retro 82 has a design of its own, a navy cassette with its tape running between two reels, in the colors of Omarchy's theme of that name. It used to be a plain charcoal strip.
- The bar is in step with Omarchy 4.6.3. Omarchy's "close everything" also closes popups of custom widgets, and on Omarchy's development version the menu hides panels that have nothing to show, such as Power on a PC without a battery.

### Fixed

- Your settings survive a program that saves `shell.json` in place. Such a program empties the file first, and under any replacement bar Omarchy could then put its defaults there: skin, widgets and everything else in the file were gone (omacom/omarchy#12990). Barcraft now puts back what the program saved.
- **Paste** works again. Since 0.9.3 the button did nothing and didn't say so either, so a skin someone sent as text only worked when saved as a file.
- Widgets that go missing come back by themselves in about a second. Saving `shell.json` in place, as many editors do, or switching from another replacement bar right after a shell start could leave only the Studio button until you restarted the shell (omacom/omarchy#12516, #22666). Barcraft now notices and has Omarchy load them again, without closing open panels.
- Floating, the default skin, and Editorial are solid again after a blurred skin. Once Frosted or another blurred one had been worn, they stayed see-through until the shell restarted. They also no longer turn see-through because another display wears a blurred skin.
- **Glass blur** in Studio turns off a Glassy bar you picked in Omarchy. The switch showed it as on, but pressing it did nothing. It also works while every display has a skin of its own, and with Omarchy standard on.
- The gallery keeps the selected skin in view when you move through it by keyboard. When a message such as "Saved" went away, the key hints could cover the last row.
- A Glassy bar you pick yourself stays. If you had used a blurred skin before, the next shell start set the background back to what it was before that skin.
- Skins picked quickly one after the other end up right. Going from a blurred skin to a plain one and back within a moment could leave the bar blurred or the blur missing, and on a slow disk even bring back the skin you had just left. Barcraft and Omarchy's `omarchy-bar background` each rewrite all of `shell.json`, so now one waits for the other.
- A skin picked with a command or shortcut right after the bar starts stays. For almost half a second the saved settings weren't read yet, and then replaced it.
- The blur of a skin always turns on. On Omarchy 4.6.3 the bar and `omarchy-bar background glassy` turn it on at the same moment, and now and then that made the command fail and undo the change.
- Deleting a saved skin leaves the displays that wear it as they are. Each keeps the look as unsaved edits, as the main skin already did, instead of switching to the main skin.
- Right after installing, a built-in skin you pick stays on although a saved skin has the same name. The first shell restart used to switch to the saved one.
- Letting go of a slider where you picked it up no longer counts as an edit.
- **Auto-hide** turns on at the first press while Omarchy standard is on. If the skin under it hides too, the first press used to show the skin with auto-hide off.
- When a skin file changes just as you save over it, Studio asks again and remembers the name. The second **Save** used to write a new file named after the skin you started from.
- Studio stays where it opened. It used to move along with its button, which every skin puts in a slightly different place, so pointing at one skin could preview the one beside it.
- Studio and the panels of other plugins keep the same distance from a floating bar as Omarchy's own panels. They used to touch it.
- The line under the button of an open panel also shows on a bar in the accent color.
- Gallery tiles show the frame of a signature along its whole length, islands no longer overlap in them, and the scrollbar no longer covers their right edge.
- German: the hint for the Omarchy menu names the place it really has there, **Aussehen → Menüleiste**, and several texts are clearer.

## [0.99.1] - 2026-12-13

### Fixed

- Include `presetsVersion` in `applyConfigBlock()`'s echo-suppression snapshot so Barcraft's own `shell.json` writes no longer re-run `applyState()`, preserving **Undo paste** snapshots, avoiding in-flight token invalidation, and eliminating redundant integration syncs.
- Re-enable Hyprland Glassy blur and preserve `preBlurBackground` if a blur skin becomes active while a background restore is still in flight.
- Avoid reporting an `omarchy-menu.jsonc` conflict on startup when **Show in Omarchy menu** is disabled and the file cannot be read (e.g. symlinked dotfiles), and surface write/remove failures for the optional post-update hook.
- Match signature `themeTint` overlay corner rounding to the signature's own silhouette (preventing square tint corners on rounded signatures like Ethereal in Edge or Artwork-only modes), and clamp Matrix's corner radius to `2 px` when turning **Auto** off.
- Treat crashed/signaled `freshReadProc` exits as errors (`status === 0 ? code : -1`) and guard `BarWidget`'s deferred `locateEngine` callback against destruction during fast reloads.

## [0.99.0] - 2026-12-12

### Added

- Compact bars can expand to fit the widget groups. Glass presets have stronger contrast, and signature details stay inside the space reserved at the ends. Wild Craft artwork now rotates with side bars.
- Liquid, Crystal and 16 Omarchy signatures bring the gallery to 27 presets. Each signature uses a bundled PNG. The center stretches while the ends scale with bar thickness, including on vertical bars.
- Studio previews now show bezels, Hyprland border colors, auto-hide markers and the stock Clear Bar. In Skins, choose Artwork only to preview a design on the current layout. Delete on an artwork tile clears the art.
- English and German descriptions cover the entire gallery. The doctor report identifies unavailable monitor assignments that fall back to the main skin.

### Changed

- Studio puts saved skins first, followed by Essentials, Omarchy signatures and Wild Craft. Layout and Effects replace the Geometry and Surface labels. Theme tint moves to Colors. The original IPC tab names still work.
- Right-click cycles through Standard, the theme skin when available, Essentials and saved skins. The optional Omarchy menu offers Studio, Standard, the theme skin and Essentials.
- Barcraft uses Omarchy’s `Util.execArgv` when available for external links and the update terminal. The widget waits for the host engine before creating a fallback.

### Security

- A failed rename checks the destination’s file identity, permissions and contents before rolling back. A concurrent replacement survives even when it contains identical bytes.
- Failed or incomplete scans preserve the previous library and file hashes. The scanner validates pinned filenames, limits work on rejected entries and checks the current directory before legacy files.
- Menu edits stop on ambiguous markers, malformed JSONC and conflicting user entries. Icon scaling leaves unfinished multiline TOML values and conflicting bar definitions alone.
- Timed-out file jobs wait for the swap to finish before reporting the result, with a 30-second cleanup limit. CI checks plain-text rendering, tooltip and OSD handling, menu commands and update request limits.

### Fixed

- A saved file that shares a built-in ID gets a distinct ID. Existing selections migrate once. Real filenames take precedence over generated IDs regardless of scan order. A broken primary file no longer hides a valid legacy copy.
- Runeforge uses light icons on dark stone even with a light desktop theme. Switching artwork clears the previous preset’s default icon color. Studio loads with the bundled button controls. The color picker edits the selected visible field after a skin or monitor switch. A missing monitor assignment can be cleared individually.
- Auto-hide recovers after a brief edge hover and tracks popouts on the correct display. Borders follow the inward edge, bezels rotate on side bars, and relocated center widgets on notched displays get matching island backgrounds.
- Translucent gradients no longer double their opacity. Main previews respect monitor overrides, explicit opacity survives Glassy on another monitor, and blur restoration survives notification bursts and retries after a failed command.
- Per-monitor paste undo respects subsequent changes to Standard. Failed theme loads clear stale colors, and changes in theme-skin availability refresh the Omarchy menu.

## [0.9.5] - 2026-12-05

### Fixed

- **Cross-name rename preserves the original skin if destination changes concurrently**: `take()` now checks `[ "$tmp" -ef "$dest" ]` alongside content/open-writer checks both before and after `copy_meta "$aside" "$tmp"`. If a concurrent save replaces or edits `$dest` during a rename, `$old` is restored in place, `$dest` is left untouched, and `WRITE_FILE_SCRIPT` exits `3` (conflict) instead of discarding `$old` and reporting success. Reported in omacom/omarchy-plugin-marketplace#15654.

## [0.9.4] - 2026-12-05

### Fixed

- **Cross-name rename metadata copy is bound to Barcraft's own inode**: `WRITE_FILE_SCRIPT` now keeps the private temporary hard link (`$tmp`) alive until `take()` verifies the old file, verifies `$tmp` is still Barcraft's unmodified, unheld inode, and applies `$aside`'s mode, group, and POSIX ACLs to `$tmp` instead of `$dest` by path. A concurrent save replacing `$dest` can never receive the old file's permissions or ACLs. Reported in omacom/omarchy-plugin-marketplace#15654.

## [0.9.3] - 2026-12-05

### Security & Hardening

- **Self-contained, data-only post-update hook**: `updateHookScript()` now compares `upstream/Bar.qml.orig` and `upstream/BarModel.js.orig` directly via `cmp -s --` (skipping symlinks) instead of executing `scripts/sync-upstream.sh` from the mutable plugin checkout under Omarchy's update hook context. Existing pristine hooks upgrade automatically on next sync, and `README.md` documents guarded hook removal via Studio.
- **Delete & overwrite confirmation pinning**: Delete confirmation now snapshots `{ id, path, hash, legacyPath, legacyHash }` on first click so external edits + watcher rescans between clicks cannot authorize deleting a newer file. Shadowed `bar-skins/` copies are auto-removed only when their content matches the visible skin; divergent hidden legacy skins are preserved with `status.legacyCopyKept`. Overwrite confirmation now pins destination path and request sequence alongside the hash.
- **Private rename staging, permission/ACL/ownership preservation, and race hardening**: `WRITE_FILE_SCRIPT` keeps cross-name rename staging at `0600` until the source file's hash and permissions/ACLs are verified (then applies verified metadata to the destination), preserves mode/group/ACLs on both rename and replacement, rejects read-only (`0444`) or non-owned targets, applies `0755` only on initial hook creation, requires `expectOld` whenever `removeAfter` is set, uses `ln -T` / `mv -T`, bounds `md5sum` reads with `timeout -s KILL 5`, fails closed when extended ACLs are present without `getfacl`, and fixes a shared `rc` variable in `take()` during batch deletes.
- **Clipboard byte-limit & transfer integrity**: Full-skin clipboard import enforces the 32,768-byte limit in UTF-8 bytes (`wc -c`), checks `PIPESTATUS` so interrupted/failed `wl-paste` transfers never apply partial TOML, and drops stale pastes if the target was edited while reading. Field pastes also check `PIPESTATUS`.
- **Parser, shared-config, script, and CI hardening**: Unified filename grammar (`slugify` trims leading `_`, scanner matches `*.[Tt][Oo][Mm][Ll]`, basename extraction uses `lastIndexOf("/")`); hardened `applyBarIconOverrides` (exact ownership markers, TOML multiline strings, quoted keys and table headers) and `applyMenuBlock` (ignores fences inside `/* ... */` block comments); hardened `stateFromJson`, `normalizeSkin`, `parseRemoteManifestVersion`, `parseCutouts`, `entrySettings`, and `CustomModule.update` against wrong-shaped JSON; tightened `scripts/sync-upstream.sh` error handling; installed `acl` in CI; pinned `upstream-check.yml` to a single resolved SHA and sanitized commit subjects.

## [0.9.2] - 2026-12-05

### Fixed

- **Confirmed overwrite pins the exact warning-time hash**: Studio now snapshots the exact raw-byte MD5 on disk (`readFileHash`) when a save fails with an external change (or synchronously captures the warned hash on name/shared-skin conflicts) and passes that pinned hash on the second Save. `SkinEngine.saveUserSkin()` no longer falls back to the latest watcher hash, so an edit landing after the confirmation warning (even after `inotifywait` rescans it) is never silently discarded. Reported in omacom/omarchy-plugin-marketplace#15654.
- **Shared-file swaps preserve POSIX ACLs and detect permission-only changes**: `WRITE_FILE_SCRIPT` now copies mode bits and POSIX ACLs with `cp --attributes-only --preserve=mode` and verifies the permission/ACL fingerprint (`stat` + `getfacl`, falling back to `ls -ld`) after the atomic swap. Concurrent `chmod` or `setfacl` changes during a save are restored and retried instead of silently overwritten. Reported in omacom/omarchy-plugin-marketplace#15654.
- **Independently enabled global Glassy background is preserved**: switching to a skin without blur now only restores `preBlurBackground` when Barcraft itself recorded `"none"` or `"opaque"` before enabling `glassy`, leaving an independently enabled global Glassy background untouched instead of replacing it with `"opaque"`. Reported in omacom/omarchy-plugin-marketplace#15654.

## [0.9.1] - 2026-12-04

### Fixed

- **Concurrent saves are never overwritten or deleted**: every hash-guarded write or removal used to check the file and then replace or remove it in a second step. That covered icon sizes in `~/.config/omarchy/shell.toml`, the Barcraft block in `omarchy-menu.jsonc`, saved skins, the post-update hook, the old file of a renamed skin, and rollbacks. Writes now swap the new file in with `mv --exchange` (renameat2 `RENAME_EXCHANGE`), and removals first rename the file aside. In both cases Barcraft checks the file it took out afterwards. If another program saved it in between, or still holds it open for writing (an in-place save in progress), it goes straight back, and `editSharedFile` re-applies Barcraft's change on top. A save that lands right after the swap is reported as a conflict instead of a failure. When several saves race one step, nothing is deleted: the newest version stays in place and the other is kept beside it as a hidden `.barcraft.*` file. That includes an editor that opened the file in the moment Barcraft's copy was there. Once a step touches the file, it ignores the watchdog's stop signal and finishes, so it never deletes the previous version halfway through. The open-file check matches inode numbers from `/proc/*/fdinfo` first, so it never stats files on other, possibly hung, network mounts. Without atomic exchange, nothing is written (new exit code 6). Reported in omacom/omarchy-plugin-marketplace#15654.

### Changed

- **Skin deletes only remove what Barcraft last read**: deleting a skin in Studio removes its file only while it is still the version Barcraft last scanned or saved. If it changed on disk, it is kept and Studio says "changed on disk. Delete canceled."; delete again once the list has refreshed. The cleanup of a skin's older copy in `bar-skins/` after a delete or rename follows the same rule, and Studio says when it kept one.
- **Confirmed overwrites only replace the version you were warned about**: after "changed on disk. Press Save again to overwrite.", the second Save replaces only the version Barcraft read at that warning. An edit that lands after the warning stops the save again with the same notice.

## [0.9.0] - 2026-12-01

### Added

- **Omarchy 4.6 bar sync (`r8442` → `r8743`)**: adopted Omarchy 4.6's seamless shell-restart cover hook (`drawn()`), Clear Bar speckle mist (`BarMistPanel` / `EdgeMist` + `omarchy-bar-text-color --spans` + `bootIntro` holding), Quake console (`special:qconsole`) `consoleBlend`, `PluginBarApi.barHidden` / `sessionLocked`, `WidgetHost.underFullscreen` injection (pausing marquee/background widgets under fullscreen and lock), and `HoverHandler` pointer hit-testing.
- **`qmllint` CI gate (`.qmllint.ini` + `scripts/qmllint.sh`)**: matches Omarchy 4.6's `shell/.qmllint.ini` baseline (`MaxWarnings=0`) across all 29 QML files in both full-shell and standalone CI modes.
- **Refreshed `1600×900` marketplace preview (`preview.webp`) & Compatibility section**: demonstrates theme-bundled `shell.bar-skin.toml` applying cleanly across two different widget layouts with a native popup, and documents the tested Omarchy 4.6 / Quickshell / Qt / Hyprland compatibility envelope.

### Changed

- **Marketplace `Bar` category discovery (`manifest.json`)**: renamed display name to **`Barcraft Bar`** (keeping plugin ID `thepixelgardener.barcraft` and bar widget display name `Barcraft`) and tightened description so the marketplace's **Bar** category includes Barcraft automatically.
- **Refreshed vendored `omarchy-ui` kit (`2f35eae` → `9d853ab`)**: brings in partial `colors.toml` palette resets on theme switch (`Color.qml`), split-track `PanelSlider`, optical glyph/button alignment across kit controls, and ports the clamped two-tone SV-square knob ring into `ColorPickerField.qml`.
- **Modular architecture & lazy Studio loading**:
  - Extracted `BarcraftLayout.js` out of `BarModel.js` so `BarModel.js` is now zero-diff from upstream Omarchy.
  - Extracted `OmarchyFiles.js` (~490 lines out of `SkinParser.js`) and `BarcraftIntegrations.qml` (~250 lines out of `SkinEngine.qml`).
  - Split `StudioContent.qml` (~750 lines removed) into lazy-loaded `StudioColorsTab.qml`, `StudioGeometryTab.qml`, `StudioSurfaceTab.qml`, and `StudioBehaviorTab.qml` with shared row primitives, so opening Studio on **Skins** skips instantiating hidden sliders/pickers.
  - Gated `KitTheme` behind a `Loader` in `BarWidget.qml` (active only while Studio is open, with `blockLoading: true`) to eliminate idle per-monitor `FileView` watchers.

### Fixed

- **Clear Bar preservation across Glass blur & Omarchy standard**: Barcraft now records `preBlurBackground` (`"none"` or `"opaque"`) before enabling `glassy`, restoring Omarchy 4.6's default Clear Bar when leaving `Frosted`/`Islands` or toggling **Omarchy standard** on, while leaving manual Glassy settings in **Omarchy standard** untouched.
- **Clear-bar mist, wallpaper sampling, and Quake console scoped to Omarchy standard**: `BarMistPanel`, `omarchy-bar-text-color --spans`, and the full-strip `consoleBlend` backdrop activate only in **Omarchy standard** mode so active Barcraft skins on default Clear Bar installs keep their own surfaces and spawn zero background contrast probes.
- **Skins rendering on Omarchy's clear bar (`bar.background = "none"`)**: restricted clear-bar transparency and transparent-foreground overrides to **Omarchy standard** mode (`barWindow.screenTransparent`) so non-art skins keep their fill, border, shadow, bezel, widget pills/chips, and ink contrast.
- **Per-monitor Glass blur & multi-monitor Studio targeting**: `committedBlur` inspects every connected display, toggling **Glass blur** updates the active overridden monitor or clears all displays requesting it, opening Studio on an overridden monitor targets that monitor by default, and selecting **Main skin** while all displays are overridden shows an inline notice with **Use main on all**.
- **Orphaned `inotifywait` watcher prevention**: wrapped `SkinStore.qml`'s `inotifywait` watcher with `setpriv --pdeathsig TERM` (when available, matching Omarchy `#19999`) so a shell crash never leaves background watchers running.
- **Auto-hide hairline anchor conflict**: replaced conflicting horizontal/vertical center + edge anchors in `BarAutoHide.qml` with explicit `x`/`y` expressions.

## [0.8.0] - 2026-11-28

### Added

- **Unified Copy/Paste in the Studio header & contextual Draft bar**: **Copy** and **Paste** now sit once in the Studio hero header (acting on the selected display across every tab), and a single contextual Draft bar (**Save as skin name…**, **Save**, plus **Undo paste** or **Reset**) appears on every tab—including **Skins**—only while an unsaved edit or paste is active.
- **Visible theme `[bar-skin]` errors**: when the active theme ships a `[bar-skin]` with validation errors (even if the error prevents it from loading), the **Skins** tab now shows a one-line diagnostic hint with the full list on hover.
- **Share skins in Studio → About**: a **Share skins** button opens the pinned [Share your skin](https://github.com/thepixelgardener-create/barcraft/issues/4) thread, and **Check updates** / **Update** are now one button that changes with the update state.
- **Animated WebP demo & refreshed 0.8 screenshots**: added `assets/barcraft-demo.webp` to the README and refreshed `assets/skins-showcase.webp`, `preview.webp`, and all five Studio tab screenshots for 0.8.0.

### Changed

- **Synced upstream Omarchy bar (`r8313` → `r8442`) & extracted bar helpers**: adopted Omarchy's strip-sized `PanelWindow` and two-frame `frameSwapped` resize-settle state machine (shrinking the `omarchy-bar` Wayland layer surface from full-screen to the bar strip plus floating gap and shadow padding), fixed floating-bar clearance in `thicknessFor()` so panels, popups, notifications, and widget drag removal clear the floating edge gap cleanly, and extracted `BarcraftHost.qml`, `BarAutoHide.qml`, `SkinSurface.qml`, and `StudioSkinCard.qml` to reduce the upstream merge footprint.
- **Bar stays in view while you edit**: while Studio is open the bar holds its surface at full screen (input still only on the strip), so dragging a size slider or previewing skins no longer blanks the strip on every step; it shrinks back to the strip once Studio closes.
- **Calmer Colors tab**: moved **Fixed colors** inside the expandable **Custom** drawer so the default view highlights live `theme.<key>` swatches.
- **Lazy art and bezel canvases**: `BarArtLayer` and `BarBezelOverlay` now instantiate their 2D `Canvas` on demand via `Loader` (skipping hidden island/main surfaces and destroying unused canvases immediately), avoiding hidden Canvas allocations across the bar and Studio thumbnails.

### Security

- **Bounded diagnostic accumulation & theme skin input**: capped `syntaxErrors`, validation `errors`, `adjustments` (20 per file), library diagnostics (50 files, diagnosing broken inherited presets only once), and theme `[bar-skin]` entries (`MAX_THEME_SKIN_KEYS = 100`, 512-char value cap) during parsing so malformed skin packs cannot allocate millions of diagnostic objects.
- **External-edit protection on Rename**: `renameUserSkin` now checks the scanned file's MD5 hash on both same-file and cross-file renames (`expect` / `expectOld` in `WRITE_FILE_SCRIPT`), refusing or rolling back with a notice instead of overwriting or deleting external edits, and verifying `$dest` still matches our write before any rollback unlink.
- **Hardened skin scanner & shared-file reads**: `SCAN_SKINS_SCRIPT` now validates safe basenames before counting toward the 200-file scan quota and hard-bounds reads to `head -c 32769` + `jq` byte-length check so growing files cannot bypass the 32 KiB cap; `READ_FILE_SCRIPT` enforces the 1 MiB byte cap in-script before writing stdout so growing multi-byte UTF-8 files can never return a truncated prefix.
- **Safe legacy `barcraft.toml` migration**: `loadState()` now recovers legacy `barcraft.toml` / `.migrated` even when `bar.barcraft` only holds `{ studioButtonPlaced: true }`, and verifies persisted `bar.barcraft` state has actually landed in `shell.json` on disk before moving `barcraft.toml` to `.migrated`.
- **No shell freeze from crafted skin ids**: `slugify` trimmed dashes with a regex that took quadratic time, so a skin file or paste with `id` or `preset` set to a long run of dashes froze the shell (about 1 s per paste, minutes for a folder of such files). It now trims in linear time on input capped at 256 characters, with the same results for real ids.
- **Skin scan can't stall**: every file the scan looks at counts toward one hard cap (200 + 1000), so a folder of oversized files no longer keeps it busy for minutes. A 60 s watchdog stops a stuck scan and keeps the skins already listed, a failed scan no longer empties the library, and the scan's temp file is removed even when the scan is killed.
- **Supply-chain & subprocess hardening**: `tools/vendor-kit.js` reads directly from `git show HEAD:<path>` so `kit/` always matches `kit/KIT_REV`; CI workflows pin GitHub Actions to commit SHAs and isolate `issues: write` in a separate checkout-free job; added `timeout -k 1 2` SIGKILL fallback for `wl-paste`, `set -o pipefail` + `--connect-timeout 4 --max-redirs 3` on the explicit `curl` update check, `[ ! -L "$dest" ]` guard before `chmod --reference`, `--` on `inotifywait`, and safe `formatNotice()` substitution.

### Fixed

- **Studio keyboard shortcuts after mouse Save**: clicking **Save**, **Reset**, or **Undo paste** while the skin name field had focus (or closing the Draft bar) now clears field focus and hands keyboard control back to the panel key catcher instead of trapping focus in a hidden input.
- **Bottom and right bar opening Studio**: `Bar.qml` now animates only the edge-slide offset (`animatedEdgeOffset`) instead of `barStrip`'s `x`/`y`, so expanding or shrinking the layer surface when Studio opens or closes keeps bottom and right bars anchored at their screen edge instead of sliding across the desktop.
- **Copy disabled in Omarchy standard mode**: **Copy** in the Studio header (and `copyToml`) now refuses to silently export the hidden skin underneath Omarchy standard, showing a clear hint instead.
- **Shared edits visible when targeting a clean monitor**: changing shared settings (**Icon size**, **Glass blur**) while editing a clean display now surfaces a footer notice with **Edit main** and **Reset** controls so the resulting Main-skin draft isn't hidden.
- **Accurate theme `[bar-skin]` error overflow count**: the **Skins** tab diagnostic hint now reports the true total error count (`errorCount - 1`) instead of counting the capped display array.
- **Old 0.2 settings stay gone after a reset**: recovering 0.2 settings from `barcraft.toml.migrated` now happens once. After the state reaches `shell.json`, the file is renamed `barcraft.toml.migrated.restored`, so `omarchy bar defaults` (or removing `bar.barcraft`) no longer brings the old skin back on every start.
- **Rename and overwrite of non-UTF-8 skin files**: the scan now hashes the bytes on disk rather than the decoded text, so a skin saved in Latin-1 no longer reports "changed on disk" on every rename or save.
- **Reset keeps Omarchy standard on**: **Reset** on the Main draft (from Main or from the notice on a monitor tab) discards the unsaved edits only; it no longer also switches Omarchy standard off on every bar.
- **Studio polish**: **Copy** no longer blinks on and off while hovering skins in Omarchy standard, **Edit main** puts the keyboard cursor on Main's name field instead of a hidden button, and the German label reads "Haupt-Skin bearbeiten".
- **Quiet shell log**: the Studio button fallback no longer logs a binding loop on every shell start or a `TypeError` when the shell reloads, and a bezel loaded under a hidden parent now paints once shown.
- **Studio button fallback on Omarchy `r8499+`**: falls back to loading Barcraft's own `BarWidget.qml` when Omarchy's `PluginRegistry.inBar()` returns `false` for dual-kind `bar` + `bar-widget` plugins and leaves the registry entry with `component: null`.

## [0.7.1] - 2026-11-25

### Added

- **First-run Studio button placement & `restoreButton` IPC**: Barcraft now places its Studio button in the `right` section on first activation (preserving stock widgets even when `bar.layout` is absent from `shell.json`, and keeping customized layouts untouched on upgrade from 0.7.0 so deliberately removed buttons stay removed). Calling `omarchy-shell barcraft studio <tab>` or `omarchy-shell shell toggle thepixelgardener.barcraft` when the button is off the bar now sends a notification naming `omarchy-shell barcraft restoreButton`, which also rescues a button left in the drawer of a tray that is no longer on the bar. If Omarchy's stock layout can't be read, Barcraft writes no layout at all rather than a partial one.
- **Skin format versioning (`format = 1`)**: TOML exports now include `format = 1` under `[bar-skin]`. Pasting a skin with a higher `format` applies the fields this version understands, reports the skipped keys, and keeps **Undo paste**; unversioned skins from 0.7 and earlier continue to paste cleanly.
- **`tests/barmodel.test.js`**: added Node regression coverage for `BarModel.fullscreenOn` and first-run Studio button placement, wired into CI.

### Fixed

- **Strict paste validation (correction to 0.7.0 notes)**: 0.7.0's changelog stated that pasting a skin with a typo or unresolved `preset` preserved the current draft, which was not true when another key such as `name` parsed cleanly. **Paste skin** now rejects any hard error (syntax error, unknown key, duplicate key, invalid value, or unresolved `preset`, plus near-miss keys such as `heigth` in a paste without a `[bar-skin]` header), ignores metadata-only pastes (`name`/`description` alone), and preserves the selected display's draft and undo history untouched while still applying valid out-of-range clamped values with an adjustment notice.
- **Prevent Save from silently overwriting external edits after a rescan**: drafts now record the MD5 hash of the on-disk skin file they started from (persisted in `bar.barcraft` across restarts) rather than checking against the live post-rescan hash. External edits are blocked both before and after `inotifywait` rescans and across shell restarts; drafts restored from 0.7.0 state without a recorded base hash ask before overwriting.
- **Synced upstream Omarchy bar (`r8098` → `r8313`)**: brought in Omarchy's updated fullscreen geometry, special-workspace, and scrolling-column checks so a visible bar no longer stops accepting clicks when a fullscreen window sits offscreen or beneath a special workspace.
- **Save conflict edge cases**: saving a skin that still lives in the legacy `~/.config/omarchy/bar-skins/` folder, renaming a skin while a draft of it is open, and editing while a save is still being written no longer produce a false "changed on disk" warning. A skin scan that overlaps one of Barcraft's own writes is discarded and rerun, so it can't pair an old skin with the new file. A save still in flight when settings are reloaded from `shell.json` no longer clears the reloaded draft.
- **Overwrite confirmation stays with its display**: confirming an overwrite only applies to the display the warning was about, so switching or unplugging displays can't force-overwrite a skin with another display's look.
- **First-run detection on startup**: Barcraft no longer writes its settings before loading them, and waits for the 0.5-era `barcraft.toml` to finish loading, so an early IPC call can't hide a first run or skip the legacy migration.
- **Diagnostics stay bounded**: a skin file, theme or paste reports at most 20 problems ("…and N more") with short, control-character-free messages, so a hostile skin pack can no longer stall the shell. Skipped keys from newer-format skins on disk or in a theme now show up in `omarchy-shell barcraft doctor`, and a skin file with only a `name` loads again as it did in 0.7.0.
- **Active and saved skins survive large skin packs**: skin scanning now prioritizes the active skin, per-monitor skins, drafts, and skins saved or renamed in the current session ahead of the 200-file scan cap, and `omarchy-shell barcraft doctor` reports how many extra files were skipped past the limit instead of truncating silently.
- **Line separators in skin names**: U+2028/U+2029 in a name or description no longer break **Copy TOML** or saved files; bidi and zero-width control characters are stripped from names.
- **Unplugging the monitor being edited**: disconnecting the display currently selected in Studio now resets the target back to **Main skin** (clearing stale previews and overwrite confirmations) while preserving that display's saved `monitorSkins` and `monitorDrafts` for when it reconnects. The display selector also stays visible while a display is targeted, so unplugging the *other* monitor no longer hides the way back to **Main skin**.
- **README accuracy**: updated the built-in skin count from 8 to 9 (adding `Amiga`) and simplified the install command now that Barcraft activates and places its Studio button without the broken `omarchy bar put` step.

## [0.7.0] - 2026-11-23

### Added

- **Unified per-screen editing across all Studio tabs**: the monitor selector (**Main skin** or any display) stays pinned across **Skins**, **Colors**, **Geometry**, **Surface**, and **Behavior**. Editing a display creates a persisted per-screen draft (`bar.barcraft.monitorDrafts` in `shell.json`) without altering other displays, and **Copy TOML**, **Paste skin**, **Undo paste**, **Reset**, and **Save** all operate on the selected display. Shared controls (icon size, glass blur, and global auto-hide timing) are clearly labeled when targeting a single screen.
- **Actionable TOML diagnostics**: pasting a skin with typos (e.g. `heigth = 34`) or an unresolved preset preserves the current draft and reports the offending line, key, and closest suggestion. Clamped out-of-range values (e.g. `height = 999` → `56`) apply and report the adjusted value and line. `omarchy-shell barcraft doctor` reports diagnostics for both watched skin files and the active theme's `[bar-skin]`.
- **Extracted `SkinStore.qml` & filesystem test suite (`tests/skinstore.test.js`)**: isolates atomic file I/O, directory watching, and skin scanning from `SkinEngine.qml`, with temp-directory regression tests covering failed deletes, legacy sibling cleanup, concurrent external edits, rename rollback, and slow-save token guards.
- **About & Update section in Studio → Behavior**: displays version, license, author, GitHub/Issues links, an explicit on-demand **Check updates** button (strict HTTPS + semver validation, no background network calls), and an **Update** action that launches Omarchy's interactive `omarchy plugin update thepixelgardener.barcraft` terminal flow.
- **Amiga Wild Craft preset & upgraded Matrix / Runeforge art**: added the new **Amiga** preset (Workbench blue pixel bevels, OCS/ECS copper sheen, checkered Boing Ball gadget, and front-to-back depth gadget) and upgraded **Matrix** (multi-depth rain with glowing trails, aperture grille, PCB signal rails, telemetry pips, and bloom HUD brackets) and **Runeforge** (hammered basalt sheen, forged rivets, dwarven rail fretwork, keystone crests, and glowing Elder Futhark rune medallions).

### Changed

- **Reliable save, rename, and delete**: deleting a skin now confirms file removal (including shadowed copies in `~/.config/omarchy/bar-skins/`) before updating Studio state or reporting success; renaming verifies old-file removal and rolls back cleanly on failure; overwriting a skin modified externally warns before clobbering; and slow async saves no longer clear newer edits or skin switches.
- **Tighter `BarcraftMark` bar icon**: reduced default mark width from `1.4 × iconCanvas` (22×11 px) to `1.25 × iconSize` (15×9 px) with balanced inner proportions so it sits cleanly inside Omarchy's 27 px `iconSlot` alongside standard bar glyphs.
- **Cleaner TOML exports**: **Copy TOML** now mentions `shell.bar-skin.toml` in its header comment and omits inactive sub-keys (`theme-tint`, `bezel-strength`, `shadow-strength`, `border-alpha`/`border-width`, `hover-edge-px`/`accent-hairline`) when their parent feature is off.
- **Per-monitor Barcraft pill tooltip**: hovering the Barcraft widget on any display now reports the skin that display is wearing.

### Fixed

- Aligned all Studio slider limits with `SkinParser.js` (`height` 22–56, `edge-margin` 0–24, `side-margin` 0–48, `radius` 0–28, `bezel-strength` 0.15–1.0, `autohide-delay` 100–3000 ms).
- Disambiguated reserved skin names (`standard`, `draft`, `theme`, `theme-skin`) on both new saves and existing files on disk so a saved skin named `Standard` can no longer trigger **Omarchy standard** mode. A skin saved as `Draft` or `Standard` in 0.6 loads as `draft-saved` / `standard-saved`, and the bar and per-monitor choices that wore it move over with it.
- A broken or empty skin file no longer hides a working skin of the same name in the other skins folder, and `doctor` reports empty files as empty.
- Saving a skin keeps values for features that are switched off (e.g. `hover-edge-px` while the bar is always shown), so switching the feature back on restores them; only **Copy TOML** leaves them out.
- The **Amiga** preset shows its own Workbench blue and orange; tinting with the theme stays available through **Tint art with theme**.

## [0.6.0] - 2026-11-21

### Added

- **Live skin reload**: Barcraft watches `~/.config/omarchy/bar/skins` (and the legacy `bar-skins` folder) with `inotifywait`, so a skin saved, renamed or deleted from an editor or a theme install shows up in Studio without a restart. It also notices when those folders are created or removed later. Without `inotifywait`, skins still load at startup as before.
- **Undo paste**: **Paste skin** saves a one-step checkpoint. **Undo paste** (Skins tab and Craft footer) restores the previous skin, draft and theme-follow state. Choosing, saving or resetting a skin clears it.

### Changed

- **Per-screen skins are fully per-screen**: a screen with its own skin now uses its own bar height, icon color and reserved space, for first-party widgets, custom commands and plugin widgets alike. Icon size and glass blur stay shared.
- Saved skins that inherit from each other (`preset = "<id>"`) resolve in one pass regardless of file order, including chains, cycles and user skins named after a built-in.
- Hook ownership checks recognise a 0.5.0/0.5.1 hook written in any shipped language, not only the current one.

## [0.5.2] - 2026-11-21

### Fixed

- **No lost edits to shared files**: Barcraft rewrites `omarchy-menu.jsonc` and `shell.toml` only while they still match what it read. The check runs right before the atomic rename; if another program saved in between, Barcraft reads the file again and retries (at most three times) instead of overwriting it.
- **Update hook ownership by content, not header**: the hook Barcraft writes now carries an MD5 digest of its own body. Barcraft replaces or removes it only while that digest still matches and the file is unchanged at that moment, so an edited hook is left alone even if it keeps the header. A hook from 0.5.0 or 0.5.1 counts as Barcraft's only when it is byte-identical to what that version wrote.
- **No file contents on command lines**: file writes and **Copy TOML** pass the content over stdin. Command lines carry only the path, an MD5 and flags.
- Rewritten files keep their permissions (0.5.1's temp-file writer left them at 0600).
- A hook conflict no longer leaves the hook sync stuck.

## [0.5.1] - 2026-11-21

### Fixed

- **Fresh `omarchy-menu.jsonc` reads**: `syncMenu()` now always reads the current on-disk `omarchy-menu.jsonc` before applying or removing Barcraft's fenced block, preventing stale startup snapshots from clobbering later user edits.
- **Ownership check on `post-update.d/barcraft-sync`**: Barcraft now inspects the existing hook for its ownership header (`# Added by Barcraft (thepixelgardener.barcraft).`) before overwriting or removing it, leaving user-maintained scripts untouched.
- **Verified atomic skin writes & renames**: `writeFile()` now writes via `mktemp` + `mv` in the target directory and byte-verifies the committed file (`cmp -s`) before reporting success or unlinking an old renamed skin, avoiding Quickshell `FileView` false-`saved` data loss.
- **Collision-safe skin saving**: distinct skin names that slugify to the same filename now allocate a unique slug (`-2`, `-3`, …) instead of silently overwriting, saving over a different skin with the same display name requires a second Save confirmation, and newly created skin files refuse to clobber existing unindexed files on disk.
- **Preserve user keys in `[bar]` on icon-scale reset**: `applyBarIconOverrides()` keeps a plain `[bar]` header in `~/.config/omarchy/shell.toml` whenever user-added keys exist under Barcraft's `[bar] # barcraft` section, and `applyIconScale()` now uses fresh on-disk read-modify-write.

## [0.5.0] - 2026-11-21

### Added

- **Preset #8 — `Statusline`**: a compact (26px), edge-to-edge, high-contrast developer statusline preset with outlined `chips` widgets and a subtle 1px divider rule that adapts live to any Omarchy theme.
- **Skin authoring documentation** (`docs/skins.md`) and full reference (`docs/reference.md`), keeping the root `README.md` concise and easy to scan.
- **Marketplace root preview** (`preview.webp`) for `plugins.omarchy.org`.

### Changed

- Updated the saved-skin path notice and TOML header comment to `~/.config/omarchy/bar/skins/<name>.toml`.

## [0.4.0] - 2026-11-20

Initial public release of Barcraft (`thepixelgardener.barcraft`) for Omarchy.

### Added

- **Skinnable Omarchy bar** (`Bar.qml`, `BarModel.js`, `SkinEngine.qml`, `SkinLook.qml`, `SkinParser.js`): wraps Omarchy's own bar plugin so every built-in and third-party `bar-widget`, popup, tooltip, drag-and-drop reorder, and multi-monitor layout works unchanged.
- **7 built-in skins** (all still, zero looping animations):
  - Classic: `Floating`, `Islands`, `Frosted`, `Capsule`, `Editorial`.
  - Wild Craft: `Matrix` (CRT phosphor terminal), `Runeforge` (chamfered obsidian and etched brass).
- **Omarchy standard switch**: toggle back to pixel-identical stock `omarchy.bar` appearance while keeping the Barcraft pill, Studio, and saved skins available.
- **Keyboard-driven Barcraft Studio** (`StudioContent.qml`, `BarWidget.qml`) built on the vendored Omarchy UI kit (`kit/`):
  - Five compact tabs: **Skins**, **Colors**, **Geometry**, **Surface**, and **Behavior**.
  - Live bar preview on hover or keyboard cursor movement, click/Enter to apply.
  - Full keyboard navigation (arrows / `hjkl`, `1`–`5` tabs, `Return` toggles Auto, `R` rename, `Del` delete, `Esc` close).
  - Theme-linked color swatches (`theme.<key>`), custom color picker (`ColorPickerField.qml`), automatic WCAG 4.5:1 text/icon contrast with optional manual override, separate text/icon contrast and surface depth controls, and 3D bezeling (`none`, `raised`, `inset`, `ridge`, `glass`).
  - Save, rename, delete, and share skins as `[bar-skin]` TOML via clipboard.
  - Per-monitor skin assignments ("Apply to").
- **Omarchy foundation integration**:
  - State stored under `bar.barcraft` in `~/.config/omarchy/shell.json` via `mutateShellConfig`.
  - Saved skins in `~/.config/omarchy/bar/skins/*.toml` and theme-shipped `[bar-skin]` support in `shell.toml` / `shell.bar-skin.toml`.
  - Automatic geometry tokens following theme `[bar] size-horizontal`, Omarchy panel gaps, Hyprland `gaps_out`, `decoration:rounding`, and theme bar alpha.
  - Icon scaling via `# barcraft`-marked `[bar]` tokens in `~/.config/omarchy/shell.toml`.
  - Glass blur synced with `omarchy-bar background`, OSD notifications on skin switches, IPC commands (`omarchy-shell barcraft ...`), optional Omarchy menu entries, and optional post-update drift hook (`scripts/sync-upstream.sh`).
- **Translations**: English (`i18n/en.json`) and German (`i18n/de.json`).
- **Security hardening & tests**:
  - Prototype-pollution guards, TOML injection hardening, symlink- and count-bounded skin scanning, `LineField.qml` (Wayland clipboard-safe text input), bounded clipboard/command timeouts, markup neutralization on OSD/tooltip sinks.
  - Automated parser/security suite (`tests/skinparser.test.js`) and offscreen Qt Quick test suite (`tests/tst_colorpicker.qml`, `tests/tst_linefield.qml`).
