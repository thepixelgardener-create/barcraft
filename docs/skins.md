# Making Barcraft Skins

A Barcraft skin is a single `[bar-skin]` TOML block. Every skin is still (no looping animations), safe to share as plain text, and automatically validated on load.

---

## 1. Craft a skin in Barcraft Studio

The fastest way to build a skin is visually:

1. Click the Barcraft pill on your bar (or run `omarchy-shell shell toggle thepixelgardener.barcraft`).
2. Pick a starting preset in **Skins → Full skin** (hover or move the keyboard cursor to preview live).
3. Tune **Colors**, **Layout**, **Effects**, and **Behavior** live on your bar.
4. Once you change something, a draft bar appears at the bottom of Studio. Enter a name there and press **Save**.
   Barcraft writes `~/.config/omarchy/bar/skins/<slug>.toml` and lists it under **Your skins**.
5. Press **Copy** at the top of Studio to share a skin, or **Paste** to try one from your clipboard; [undo](reference.md#undo) goes back. Shared skins collect in the pinned [Share your skin](https://github.com/thepixelgardener-create/barcraft/issues/4) thread.

Choose **Skins → Artwork only** to try any of the 20 signatures or three Wild Craft designs on your current layout. The preview keeps your size, spacing, opacity and widget style. Artwork runs across the bar in one piece, even on an Islands layout. Choose **Clean** or press Delete on an artwork tile to restore the underlying layout, fill, border, shadow and bezel.

Compact bars such as Liquid and Ethereal treat the selected length as a preference. They can grow to fit the outer widgets and the centered group, up to the space between the screen margins.

Under **Colors**, use **Tint art with theme** or set **Icons** to **Auto** for the artwork’s recommended color. **Layout** shows width and height in the current orientation. **Effects** controls opacity, widget styling and blur, plus borders, shadows and bezels on clean bars. **Behavior** groups visibility, Omarchy integration and updates.

If an assigned skin disappears, the display uses the main skin until the file becomes available again. Select that display and choose **Use main skin** to remove the saved assignment.

---

## 2. Write a standalone TOML skin file

Drop any `.toml` file into `~/.config/omarchy/bar/skins/` (reloads automatically).

### Shorthand (extend a built-in preset)

Set `preset` to any built-in — Essentials (`floating`, `islands`, `frosted`, `capsule`, `editorial`, `statusline`, `liquid`, `crystal`, `tiles`, `keycaps`, `vivid`, `dusk`), Omarchy Signatures (`lumon`, `starship`, `gargantuan`, `retro-82`, `hackerman`, `jade-horse`, `kanagawa`, `farbenlehre`, `golden-spiral`, `fugue`, `matte-black`, `ristretto`, `ethereal`, `last-horizon`, `vantablack`, `tokyo-night`, `nord`, `everforest`, `catppuccin`, `rose-pine`), or Wild Craft (`matrix`, `runeforge`, `amiga`) — or any saved skin ID and override only the keys you want to change:

```toml
[bar-skin]
name        = "Dev Accent"
description = "Compact statusline with a Hyprland border"
preset      = "statusline"
border      = "accent"
border-alpha = 0.55
```

### Theme-native vs fixed colors

Color fields (`custom-background`, `custom-foreground`, `custom-accent`, `gradient-to`) accept either:

- **Theme tokens** (`theme.<colors.toml key>`, e.g. `theme.dark_background`, `theme.blue`, `theme.accent`, `theme.foreground`) — live references that automatically update when you switch Omarchy themes.
- **Fixed hex colors** (`"#rrggbb"`).

Leave `custom-foreground` unset and Barcraft automatically chooses a readable dark or light ink (WCAG 4.5:1) whenever a custom surface or gradient would reduce contrast.

### `"auto"` geometry & alpha

Setting `height`, `edge-margin`, `side-margin`, `radius`, or `background-alpha` to `"auto"` keeps your skin synchronized with Omarchy and Hyprland:

| Key | `"auto"` follows |
| --- | --- |
| `height` | Active theme's `[bar] size-horizontal` / `size-vertical` |
| `edge-margin` | Omarchy's panel gap to the screen edge |
| `side-margin` | Hyprland `gaps_out` so the bar lines up with tiled windows |
| `radius` | Hyprland `decoration:rounding` |
| `background-alpha` | Active theme's `[bar] background-alpha` |

---

## 3. Ship a skin inside an Omarchy theme

Save the skin as `shell.bar-skin.toml` in your theme's folder, next to `colors.toml`. What **Copy** gives you in Studio works as it is, and so does a short one:

```toml
[bar-skin]
name        = "Nord Islands"
preset      = "islands"
radius      = "auto"
border      = "subtle"
border-alpha = 0.25
```

When Barcraft is the bar and **Follow theme skin** is enabled, switching to your theme applies the skin. Without Barcraft, Omarchy ignores it.

- **Don't create a `shell.toml` for this.** Omarchy generates one from your theme's colors, but not if the theme brings its own. A `shell.toml` with only `[bar-skin]` in it costs the theme all its other shell colors. `shell.bar-skin.toml` is added to the generated file instead. If your theme already ships a full `shell.toml`, both ways work.
- **Leave `'` and `"` out of `name` and `description`.** Omarchy's shell skips a line with a quotation mark inside the value, and the skin shows up without its name. A typographic apostrophe (`’`) is fine.

---

## Complete `[bar-skin]` TOML reference

```toml
[bar-skin]
format            = 1                # skin schema version (current: 1)
name              = "Islands"
description       = "Separate floating pills for left, center, and right"
preset            = "islands"        # optional base: any built-in or saved skin id
mode              = "islands"        # edge | floating | islands
art               = "none"           # none | lumon | starship | gargantuan | retro-82 | hackerman | jade-horse | kanagawa | farbenlehre | golden-spiral | fugue | matte-black | ristretto | ethereal | last-horizon | vantablack | tokyo-night | nord | everforest | catppuccin | rose-pine | matrix | runeforge | amiga
theme-tint        = false            # tint signature or Wild Craft art with the theme
bezel             = "none"           # none | raised | inset | ridge | glass
bezel-strength    = 0.75             # 0.15 - 1.00
contrast          = 1.00             # text & icon contrast, 0.50 - 1.50
surface-tone      = 1.00             # surface depth, 0.50 - 1.50
custom-background = "theme.dark_background"   # "#rrggbb" or theme.<colors.toml key>
custom-foreground = "#f2f5fa"        # icons & text; omit for automatic WCAG 4.5:1 ink
custom-accent     = "theme.magenta"

# Geometry: a number, or "auto" to follow Omarchy and Hyprland
height            = "auto"           # 22 - 56, or "auto"
edge-margin       = "auto"           # 0 - 24, or "auto"
side-margin       = "auto"           # 0 - 48, or "auto"
radius            = "auto"           # 0 - 28, or "auto"
width             = 100              # 30 - 100 (% of screen width, centered; floating & islands)
section-gap       = 10               # 0 - 32
inner-padding-x   = 10               # 4 - 24
icon-scale        = 1.00             # 0.80 - 1.50, scales Omarchy's [bar] icon tokens

# Surface & border
background-alpha  = "auto"           # 0.00 - 1.00, or "auto"
fill              = "solid"          # solid | gradient
gradient-to       = "theme.blue"     # far end of gradient; defaults to accent
blur              = true             # syncs Omarchy's Glassy bar (Hyprland blur)
border            = "subtle"         # none | subtle | accent | hyprland
border-alpha      = 0.24             # 0.00 - 1.00
border-width      = 1                # 0 - 4
shadow            = false
shadow-strength   = 0.50             # 0.10 - 1.00
widget-style      = "plain"          # plain | pills | chips

# Behavior
visibility        = "always"         # always | autohide
hover-edge-px     = 4                # 1 - 16
accent-hairline   = true
```

### Backwards & forward compatibility

- Skins from earlier Barcraft versions (including exports without a `format` line) load unchanged: `art = "warcraft"` maps to `runeforge`, a single `contrast` value also drives `surface-tone`, and files in `~/.config/omarchy/bar-skins/` are still discovered alongside `~/.config/omarchy/bar/skins/`.
- **Paste** is strict for `format = 1` (and unversioned skins): any syntax error, unknown key, invalid value, or unresolved `preset` rejects the paste and leaves the current draft and undo history intact. Out-of-range numbers clamp and report the adjustment.
- If you paste a skin whose `format` is higher than your Barcraft version supports (e.g. `format = 2`), Barcraft applies the fields it understands and lists the keys it skipped. Skins on disk and in themes stay tolerant and report diagnostics via `omarchy-shell barcraft doctor`.

---

## Contributing presets and artwork

- For a standard preset, add a `preset({ ... })` entry in [SkinParser.js](../SkinParser.js) with its gallery group.
- For a signature, add a 960×64 PNG under `assets/skins/<id>.png` and an entry in `TEXTURE_ART_META`. Set `cap` in source pixels and the left and right widget insets for a 30px bar. For optional details, put self-contained SVGs in `assets/skins/details/` and register their basenames as `startMark` or `endMark`. The latter mirrors the artwork. [SignatureSurface.qml](../SignatureSurface.qml) loads only registered IDs.
- For procedural art, register the ID in `VALID_ARTS`, add a static canvas to [BarArtLayer.qml](../BarArtLayer.qml) and add a Wild Craft preset with the artwork ID in [SkinParser.js](../SkinParser.js).
- Raise `PRESETS_VERSION` and list the new skin in `PRESET_SINCE`. Someone may wear a saved skin of that name, and an update must not swap it.
- Add the matching labels and descriptions to [English](../i18n/en.json) and [German](../i18n/de.json). Update the gallery tests and run the [CI checks](../.github/workflows/ci.yml) and `omarchy plugin validate .`.
