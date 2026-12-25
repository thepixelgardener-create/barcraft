// Pure JS TOML parser, serializer, and validator for Barcraft skins.
// Follows Omarchy's shell.toml conventions: kebab-case keys, *-alpha
// companions, semantic color roles. [bar-skin] is Barcraft's own section; a
// theme's shell.toml or ~/.config/omarchy/shell.toml may carry it.
//
// No QML imports, so the regression tests in tests/ run it under node.

var VALID_MODES = ["edge", "floating", "islands"]
// This table is the allowlist for packaged art, in Studio display order.
var TEXTURE_WIDTH = 960
var TEXTURE_HEIGHT = 64
var TEXTURE_ART_META = dict({
  "lumon": {
    name: "Lumon", ink: "#e8f6fb", cap: 68, left: 26, right: 8,
    description: "Teal glass with a fine double frame and a blue droplet"
  },
  "starship": {
    name: "Starship", ink: "#f4f7fa", cap: 45, left: 33, right: 8, startMark: "telemetry",
    description: "Brushed steel with calibration marks and three signal lights"
  },
  "gargantuan": {
    name: "Gargantuan", ink: "#f7f3eb", cap: 45, left: 62, right: 8, startMark: "eclipse",
    description: "A black hole with a glowing amber disk on a deep black strip"
  },
  "retro-82": {
    name: "Retro 82", ink: "#f2ede4", cap: 45, left: 31, right: 31, startMark: "reel", endMark: "reel",
    description: "A navy cassette with its tape running between two reels"
  },
  "hackerman": {
    name: "Hackerman", ink: "#e4fbff", cap: 68, left: 32, right: 18, startMark: "prompt", radius: 0,
    description: "Midnight blue with a green terminal prompt and cyan brackets"
  },
  "jade-horse": {
    name: "Jade Horse", ink: "#f4efe2", cap: 75, left: 26, right: 26,
    description: "Polished imperial emerald-jade lacquer framed by antique gold knotwork"
  },
  "kanagawa": {
    name: "Kanagawa", ink: "#ece7dc", cap: 120, left: 42, right: 42,
    description: "Midnight sumi-ink indigo lacquer with Hokusai wave and cloud end-caps"
  },
  "farbenlehre": {
    name: "Farbenlehre", ink: "#1b1d22", cap: 98, left: 38, right: 10,
    description: "Warm Bauhaus gallery white strip with crisp black double frame and primary dots"
  },
  "golden-spiral": {
    name: "Golden Spiral", ink: "#f3ead8", cap: 82, left: 32, right: 32, startMark: "spiral", endMark: "spiral",
    description: "Fine brass spirals on dark walnut"
  },
  "fugue": {
    name: "Fugue", ink: "#f5efe2", cap: 52, left: 51, right: 14, startMark: "score",
    description: "Gold sheet music on a piano-black frame"
  },
  "matte-black": {
    name: "Matte Black", ink: "#f5f6f8", cap: 45, left: 27, right: 27, startMark: "grip", endMark: "grip",
    description: "Graphite grips with amber slashes on matte black"
  },
  "ristretto": {
    name: "Ristretto", ink: "#f6ece0", cap: 45, left: 39, right: 39, startMark: "coffee", endMark: "coffee",
    description: "Copper coffee branches on warm espresso brown"
  },
  "ethereal": {
    name: "Ethereal", ink: "#f8fafc", cap: 82, left: 37, right: 37, startMark: "stars", endMark: "stars", radius: 28, blur: true, width: 72, sectionGap: 16, alpha: 0.88,
    description: "Frosted blue and violet glass with a pearl rim and stars"
  },
  "last-horizon": {
    name: "Last Horizon", ink: "#f0f3f8", cap: 45, left: 72, right: 56, startMark: "sunset", endMark: "ridge",
    description: "A peach sunset over layered violet ridges"
  },
  "vantablack": {
    name: "Vantablack", ink: "#ffffff", cap: 45, left: 8, right: 8,
    description: "Deep black with a single silver highlight"
  },
  "tokyo-night": {
    name: "Tokyo Night", ink: "#c8d6ff", cap: 158, left: 72, right: 72,
    description: "Indigo skyline with a blue and violet neon rim"
  },
  "nord": {
    name: "Nord", ink: "#eceff4", cap: 150, left: 58, right: 60,
    description: "Northern lights over snowy peaks"
  },
  "everforest": {
    name: "Everforest", ink: "#e6dcc3", cap: 150, left: 54, right: 56,
    description: "Misty pines around a cabin with its light on"
  },
  "catppuccin": {
    name: "Catppuccin", ink: "#dce2fb", cap: 150, left: 40, right: 38,
    description: "A cat on dark mocha, with a thread to its ball of yarn"
  },
  "rose-pine": {
    name: "Rose Pine", ink: "#4b4670", cap: 110, left: 48, right: 50,
    description: "A rose and pine sprigs on cream paper"
  }
})
var TEXTURE_ART_IDS = Object.keys(TEXTURE_ART_META)
var VALID_ARTS = ["none", "matrix", "runeforge", "amiga"].concat(TEXTURE_ART_IDS)

// End art scales with thickness, but stays compact on portrait displays.
// Keep enough of the cap in Studio thumbnails to recognize the motif.
function endLimit(length) {
  return Math.round(Math.max(length * 0.08, Math.min(24, length * 0.30)))
}

function artworkInk(art) {
  var texture = textureArtMeta(art)
  if (texture) return texture.ink
  if (art === "matrix") return "#7dffb0"
  if (art === "runeforge") return "#f5e8ce"
  if (art === "amiga") return "#ffffff"
  return ""
}

// Use the same non-mutating edit for gallery thumbnails, previews and drafts.
function withArtwork(base, art) {
  var next = copySkin(base)
  next.art = VALID_ARTS.indexOf(art) >= 0 ? art : "none"
  if (next.art !== base.art && next.customForeground === artworkInk(base.art))
    next.customForeground = ""
  return next
}

function isTextureArt(art) {
  return typeof art === "string" && hasOwn(TEXTURE_ART_META, art)
}

function textureArtMeta(art) {
  return isTextureArt(art) ? TEXTURE_ART_META[art] : null
}
var VALID_BEZELS = ["none", "raised", "inset", "ridge", "glass"]
var VALID_BORDERS = ["none", "subtle", "accent", "hyprland"]
var VALID_VISIBILITY = ["always", "autohide"]
var VALID_WIDGET_STYLES = ["plain", "pills", "chips"]
var VALID_FILLS = ["solid", "gradient"]
var VALID_AUTOHIDE_WHEN = ["always", "windows"]
var RESERVED_SKIN_IDS = ["standard", "draft", "theme", "theme-skin"]
var SKIN_FORMAT_VERSION = 1
// Goes up with every new built-in skin, which is then listed here. A saved skin
// of the same name moves aside, and whoever wears that one moves along, once.
var PRESETS_VERSION = 3
var PRESET_SINCE = { tiles: 3, keycaps: 3, vivid: 3, dusk: 3, nord: 3, everforest: 3, catppuccin: 3, "rose-pine": 3 }

function sanitizeMd5(raw) {
  var s = typeof raw === "string" ? raw.trim().toLowerCase() : ""
  return /^[0-9a-f]{32}$/.test(s) ? s : ""
}

function isReservedSkinId(slug, builtinList) {
  var s = String(slug || "").trim().toLowerCase()
  if (!s) return true
  if (RESERVED_SKIN_IDS.indexOf(s) !== -1) return true
  if (canonicalSkinId(s) !== s) return true
  var list = Array.isArray(builtinList) ? builtinList : builtinSkins()
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === s) return true
  }
  return false
}

// Maximum skin files parsed in a single library scan (matches OmarchyFiles.MAX_SCANNED_SKINS).
var MAX_SCANNED_SKINS = 200

// Collects safe filename slugs that must be scanned before the alphabetical
// pass so active, per-monitor, draft, and recently saved skins can never be
// pushed past MAX_SCANNED_SKINS by a large skin pack.
function pinnedScanSlugs(activeSkinId, monitorSkins, draft, monitorDrafts, userSkins, builtinList, extraSlugs) {
  var out = []
  var seen = Object.create(null)
  var fileById = Object.create(null)
  var list = Array.isArray(userSkins) ? userSkins : []
  for (var i = 0; i < list.length; i++) {
    var s = list[i]
    if (!s || !s.id || !s.path) continue
    var stem = String(s.path).replace(/^.*\//, "").replace(/\.toml$/i, "")
    if (/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(stem)) fileById[s.id] = stem
  }

  function pushRaw(slug) {
    var clean = String(slug || "").trim()
    if (!clean || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(clean)) return
    if (isUnsafeKey(clean) || hasOwn(seen, clean) || out.length >= 32) return
    seen[clean] = true
    out.push(clean)
  }

  function addId(rawId) {
    var id = String(rawId || "").trim()
    if (!id || id === "theme" || id === "theme-skin") return
    if (hasOwn(fileById, id)) {
      pushRaw(fileById[id])
      return
    }
    var m = id.match(/^([a-z0-9][a-z0-9_-]{0,63})-saved(?:-\d+)?$/)
    if (m && isReservedSkinId(m[1], builtinList)) pushRaw(m[1])
    if (id !== "standard" && id !== "draft") pushRaw(id)
  }

  addId(activeSkinId)
  if (monitorSkins && typeof monitorSkins === "object") {
    for (var screen in monitorSkins) {
      if (hasOwn(monitorSkins, screen)) addId(monitorSkins[screen])
    }
  }
  if (draft && typeof draft === "object") addId(draft.id)
  if (monitorDrafts && typeof monitorDrafts === "object") {
    for (var ds in monitorDrafts) {
      if (hasOwn(monitorDrafts, ds) && monitorDrafts[ds]) addId(monitorDrafts[ds].id)
    }
  }
  if (Array.isArray(extraSlugs)) {
    for (var e = 0; e < extraSlugs.length; e++) addId(extraSlugs[e])
  }
  return out
}

function dict(entries) {
  var o = Object.create(null)
  for (var k in entries) {
    if (Object.prototype.hasOwnProperty.call(entries, k)) o[k] = entries[k]
  }
  return o
}

function hasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key)
}

function isUnsafeKey(key) {
  return key === "__proto__" || key === "constructor" || key === "prototype"
}

// Older names that still load.
var ART_ALIASES = dict({ warcraft: "runeforge" })
var SKIN_ID_ALIASES = dict({ warcraft: "runeforge" })
var COLOR_REF_ALIASES = dict({ accent: "theme.accent", foreground: "theme.foreground", background: "theme.background" })

// Picks a target filename slug when saving a user skin:
// - If an existing user skin has the exact same displayed name:
//   * updating the currently active skin (or an explicit confirmed overwrite)
//     keeps that skin's slug in place;
//   * otherwise returns needsConfirm: true so the UI prompts before overwriting.
// - If no user skin has the same displayed name, never silently collides with
//   another skin whose name happens to slugify to the same filename: allocates
//   a unique slug instead.
function resolveSaveTarget(cleanName, userSkins, activeSkinId, builtinTakenFn, forceOverwrite) {
  var list = Array.isArray(userSkins) ? userSkins : []
  var byId = Object.create(null)
  var exactMatch = null
  for (var i = 0; i < list.length; i++) {
    var s = list[i]
    if (!s || !s.id) continue
    byId[s.id] = s
    if (!exactMatch && s.name === cleanName) exactMatch = s
  }

  if (exactMatch) {
    if (exactMatch.id === activeSkinId || forceOverwrite) {
      return { slug: exactMatch.id, overwrite: true, needsConfirm: false, conflictName: "" }
    }
    return { slug: exactMatch.id, overwrite: false, needsConfirm: true, conflictName: exactMatch.name }
  }

  var base = slugify(cleanName)
  if (typeof builtinTakenFn === "function" && builtinTakenFn(base)) base = (base + "-custom").slice(0, 40)
  var candidate = base
  var n = 2
  while (hasOwn(byId, candidate) || (typeof builtinTakenFn === "function" && builtinTakenFn(candidate))) {
    var suffix = "-" + n
    candidate = base.slice(0, Math.max(1, 40 - suffix.length)) + suffix
    n++
  }
  return { slug: candidate, overwrite: false, needsConfirm: false, conflictName: "" }
}

function normalizeHex(raw) {
  var s = safeScalar(raw).trim()
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase()
  return ""
}

// A color is either a fixed "#rrggbb" or a live reference to the active
// theme's palette ("theme.blue"), which follows theme switches.
function normalizeColorRef(raw) {
  var s = safeScalar(raw).trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(s)) return s
  if (hasOwn(COLOR_REF_ALIASES, s)) return COLOR_REF_ALIASES[s]
  if (/^theme\.[a-z][a-z0-9_]{0,31}$/.test(s)) return s
  return ""
}

function normalizeBackground(raw) {
  var s = safeScalar(raw).trim().toLowerCase()
  if (s === "bar.background") return "bar.background"
  var ref = normalizeColorRef(s)
  return ref || "bar.background"
}

// Neutralizes markup-shaped text before passing dynamic strings into shared
// Omarchy-owned sinks (tooltips, OSD) whose Text format this plugin doesn't own.
function neutralizeMarkup(text) {
  return String(text === undefined || text === null ? "" : text).replace(/</g, "<\u200b")
}

// Verifies a skin file path sits directly inside one of the allowed skin
// directories with a safe `.toml` filename and no traversal segments.
function isSafeSkinPath(filePath, allowedDirs) {
  var p = String(filePath || "")
  if (!p || p.indexOf("\0") >= 0) return false
  var dirs = Array.isArray(allowedDirs) ? allowedDirs : []
  for (var i = 0; i < dirs.length; i++) {
    var dir = String(dirs[i] || "").replace(/\/+$/, "")
    if (!dir) continue
    var prefix = dir + "/"
    if (p.indexOf(prefix) !== 0) continue
    var name = p.slice(prefix.length)
    if (name.indexOf("/") >= 0 || name === ".." || name === ".") continue
    if (/^[a-z0-9][a-z0-9_-]{0,63}\.toml$/i.test(name)) return true
  }
  return false
}

function isThemeRef(ref) {
  return String(ref || "").indexOf("theme.") === 0
}

function themeRefKey(ref) {
  return isThemeRef(ref) ? String(ref).slice(6) : ""
}

function defaultSkin() {
  return {
    id: "floating",
    name: "Floating",
    description: "Detached bar that lines up with your windows",
    category: "classic",
    group: "essentials",
    mode: "floating",
    art: "none",
    themeTint: false,
    bezel: "none",
    bezelStrength: 0.75,
    contrast: 1.0,
    surfaceTone: 1.0,
    customBackground: "",
    customForeground: "",
    customAccent: "",
    // "auto" follows Omarchy: the theme's bar size, Omarchy's panel gap,
    // Hyprland's gaps_out (so the bar lines up with windows), Hyprland's
    // rounding, and the theme's bar background alpha.
    height: "auto",
    edgeMargin: "auto",
    sideMargin: "auto",
    width: 100,
    sectionGap: 8,
    innerPadding: 10,
    radius: "auto",
    iconScale: 1.0,
    background: "bar.background",
    backgroundAlpha: "auto",
    fill: "solid",
    gradientTo: "",
    blur: false,
    border: "subtle",
    borderAlpha: 0.22,
    borderWidth: 1,
    shadow: false,
    shadowStrength: 0.5,
    widgetStyle: "plain",
    visibility: "always",
    hoverEdgePx: 4,
    accentHairline: true,
    source: "builtin"
  }
}

function preset(fields) {
  var s = defaultSkin()
  for (var k in fields) s[k] = fields[k]
  s.source = "builtin"
  return s
}

function signaturePreset(id) {
  var meta = TEXTURE_ART_META[id]
  return preset({
    id: id, name: meta.name, description: meta.description, group: "omarchy", art: id,
    width: meta.width || 100, sectionGap: meta.sectionGap || 8, height: 30, edgeMargin: 6, sideMargin: 10, innerPadding: 10,
    radius: meta.radius === undefined ? 6 : meta.radius,
    backgroundAlpha: meta.alpha || 0.99, blur: !!meta.blur, customForeground: meta.ink,
    border: "none", borderAlpha: 0.0, borderWidth: 0
  })
}

function builtinSkins() {
  return [
    // Essentials
    preset({
      id: "floating", name: "Floating", category: "classic", group: "essentials",
      description: "Detached bar that lines up with your windows"
    }),
    preset({
      id: "islands", name: "Islands", category: "classic", group: "essentials", mode: "islands",
      description: "Separate floating pills for left, center, and right",
      sectionGap: 10, innerPadding: 12, radius: 16, backgroundAlpha: 0.88, blur: true, borderAlpha: 0.18
    }),
    preset({
      id: "frosted", name: "Frosted", category: "classic", group: "essentials",
      description: "Softly rounded frosted glass with a fine highlight",
      radius: 9, backgroundAlpha: 0.76, blur: true, contrast: 1.32, borderAlpha: 0.20,
      bezel: "glass", bezelStrength: 0.36
    }),
    preset({
      id: "capsule", name: "Capsule", category: "classic", group: "essentials",
      description: "Rounded bar on a soft shadow with pill-shaped widgets",
      radius: 16, backgroundAlpha: 0.94,
      shadow: true, shadowStrength: 0.55, widgetStyle: "pills", border: "none", borderWidth: 0
    }),
    preset({
      id: "editorial", name: "Editorial", category: "classic", group: "essentials", mode: "edge",
      description: "Sharp 0px corners with a crisp 1px accent rule",
      edgeMargin: 0, sideMargin: 0, sectionGap: 6, innerPadding: 8, radius: 0,
      border: "accent", borderAlpha: 0.65
    }),
    preset({
      id: "statusline", name: "Statusline", category: "classic", group: "essentials", mode: "edge",
      description: "Compact high-contrast developer statusline with outlined widget chips",
      height: 26, edgeMargin: 0, sideMargin: 0, sectionGap: 6, innerPadding: 6, radius: 0,
      backgroundAlpha: 0.98, surfaceTone: 1.15, contrast: 1.18,
      border: "subtle", borderAlpha: 0.28, borderWidth: 1,
      widgetStyle: "chips"
    }),
    preset({
      id: "liquid", name: "Liquid", category: "classic", group: "essentials",
      description: "A centered glass pill with a bright rim and a tinted reflection",
      width: 68, height: 30, radius: 28, innerPadding: 14, sectionGap: 16, contrast: 1.38,
      bezel: "glass", bezelStrength: 0.74, blur: true, backgroundAlpha: 0.72,
      border: "subtle", borderAlpha: 0.16, shadow: true, shadowStrength: 0.32
    }),
    preset({
      id: "crystal", name: "Crystal", category: "classic", group: "essentials", mode: "islands",
      description: "Separate glass islands with bright edges and soft shadows",
      height: 30, radius: 20, sectionGap: 12, innerPadding: 14, contrast: 1.38,
      bezel: "glass", bezelStrength: 0.66, blur: true, backgroundAlpha: 0.74,
      border: "subtle", borderAlpha: 0.16, shadow: true, shadowStrength: 0.30
    }),
    preset({
      id: "tiles", name: "Tiles", category: "classic", group: "essentials", mode: "islands",
      description: "Separate tiles with the border and corners of your windows",
      sectionGap: 10, innerPadding: 12, backgroundAlpha: 0.98,
      border: "hyprland", borderAlpha: 1, borderWidth: 2
    }),
    preset({
      id: "keycaps", name: "Keycaps", category: "classic", group: "essentials", mode: "islands",
      description: "Raised islands like the keys of a keyboard",
      sectionGap: 10, innerPadding: 12, radius: 7, contrast: 1.1,
      customBackground: "theme.selection", backgroundAlpha: 1, bezel: "raised", bezelStrength: 0.8,
      shadow: true, shadowStrength: 0.5, border: "none", borderWidth: 0
    }),
    preset({
      id: "vivid", name: "Vivid", category: "classic", group: "essentials",
      description: "The whole bar in your theme's accent color",
      radius: 10, contrast: 1.1,
      customBackground: "theme.accent", backgroundAlpha: 1, bezel: "glass", bezelStrength: 0.5,
      shadow: true, shadowStrength: 0.35, border: "none", borderWidth: 0
    }),
    preset({
      id: "dusk", name: "Dusk", category: "classic", group: "essentials",
      description: "A soft fade through your theme's quiet colors",
      radius: 12, contrast: 1.1,
      customBackground: "theme.selection", fill: "gradient", gradientTo: "theme.background",
      backgroundAlpha: 0.98, bezel: "raised", bezelStrength: 0.35,
      shadow: true, shadowStrength: 0.4, border: "none", borderWidth: 0
    })
  ].concat(TEXTURE_ART_IDS.map(signaturePreset), [
    // Wild Craft (bespoke procedural still art)
    preset({
      id: "matrix", name: "Matrix", category: "wild", group: "wild", art: "matrix",
      description: "Green digital rain with a dark strip behind the widgets",
      height: 30, edgeMargin: 6, sideMargin: 10, innerPadding: 12, radius: 2,
      backgroundAlpha: 0.98, customForeground: artworkInk("matrix"),
      border: "none", borderAlpha: 0.0, borderWidth: 0
    }),
    preset({
      id: "runeforge", name: "Runeforge", category: "wild", group: "wild", art: "runeforge",
      description: "Brass runes and ivory lettering on dark stone",
      height: 32, edgeMargin: 6, sideMargin: 10, innerPadding: 14, radius: 0,
      backgroundAlpha: 0.98,
      border: "none", borderAlpha: 0.0, borderWidth: 0
    }),
    preset({
      id: "amiga", name: "Amiga", category: "wild", group: "wild", art: "amiga",
      description: "Workbench blue with a checkered ball and orange pinstripe",
      height: 30, edgeMargin: 4, sideMargin: 8, innerPadding: 12, radius: 0,
      backgroundAlpha: 0.98, customForeground: artworkInk("amiga"),
      border: "none", borderAlpha: 0.0, borderWidth: 0
    })
  ])
}

// Omarchy's own bar, as it ships: a flat strip along the edge in the theme's
// bar colors. The bar draws it from Omarchy's tokens (size, background,
// glassy), so this only says "no skin": no gaps, corners, border or art.
function standardSkin() {
  var s = preset({
    id: "standard", name: "Omarchy standard", category: "standard", mode: "edge",
    description: "The bar exactly as Omarchy ships it",
    height: "auto", edgeMargin: 0, sideMargin: 0, sectionGap: 4, innerPadding: 8, radius: 0,
    backgroundAlpha: "auto", border: "none", borderWidth: 0, borderAlpha: 0
  })
  s.category = "standard"
  return s
}

function clamp(val, min, max, fallback) {
  if (val === undefined || val === null || val === "") return fallback
  if (typeof val !== "number" && typeof val !== "string") return fallback
  var n = Number(val)
  if (!isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function safeScalar(raw) {
  if (typeof raw === "string") return raw
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw)
  return ""
}

function parseBool(raw, fallback) {
  if (typeof raw === "boolean") return raw
  var s = safeScalar(raw).trim().toLowerCase()
  if (s === "true" || s === "1" || s === "yes") return true
  if (s === "false" || s === "0" || s === "no") return false
  return fallback
}

function oneOf(raw, list, fallback) {
  var s = safeScalar(raw).trim().toLowerCase()
  return list.indexOf(s) === -1 ? fallback : s
}

function slugify(text) {
  // Bounded input and a linear trim: /^-+|-+$/ backtracks quadratically on a
  // long run of dashes, and ids come from untrusted skin files and pastes.
  // Also trim leading underscores so every generated slug satisfies
  // isSafeSkinPath's /^[a-z0-9][a-z0-9_-]{0,63}\.toml$/i grammar.
  var s = safeScalar(text).slice(0, 256).trim().toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
  var a = 0, b = s.length
  while (a < b && (s.charCodeAt(a) === 45 || s.charCodeAt(a) === 95)) a++
  while (b > a && s.charCodeAt(b - 1) === 45) b--
  return s.slice(a, b).slice(0, 40) || "custom-skin"
}

function canonicalSkinId(id) {
  var s = slugify(id)
  return hasOwn(SKIN_ID_ALIASES, s) ? SKIN_ID_ALIASES[s] : s
}

function sanitizeLabel(text, maxLen) {
  var s = safeScalar(text)
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .trim()
  return s.slice(0, maxLen || 48)
}

function round2(n) {
  return Math.round(n * 100) / 100
}

function isAuto(raw) {
  return safeScalar(raw).trim().toLowerCase() === "auto"
}

// A number in range, or "auto" (follow Omarchy). A missing value falls back,
// and the fallback may itself be "auto".
function autoOr(raw, min, max, fallback, whole) {
  if (isAuto(raw)) return "auto"
  var v = clamp(raw, min, max, fallback)
  if (v === "auto") return "auto"
  return whole ? Math.round(v) : round2(v)
}

function normalizeSkin(raw, fallbackId, source) {
  var base = defaultSkin()
  var obj = raw && typeof raw === "object" ? raw : {}

  var rawMode = (safeScalar(obj.mode) || base.mode).trim().toLowerCase()
  var mode = rawMode === "stealth" ? "floating" : rawMode
  if (VALID_MODES.indexOf(mode) === -1) mode = base.mode

  var art = (safeScalar(obj.art) || base.art).trim().toLowerCase()
  art = hasOwn(ART_ALIASES, art) ? ART_ALIASES[art] : art
  if (VALID_ARTS.indexOf(art) === -1) art = "none"

  var border = (safeScalar(obj.border) || base.border).trim().toLowerCase()
  if (border === "hyprland.active-border" || border === "hyprland.active-border-foreground") border = "hyprland"
  if (VALID_BORDERS.indexOf(border) === -1) border = base.border

  var visibility = oneOf(safeScalar(obj.visibility) || (rawMode === "stealth" ? "autohide" : base.visibility), VALID_VISIBILITY, base.visibility)

  var id = slugify(safeScalar(obj.id) || fallbackId || "custom")
  var name = sanitizeLabel(safeScalar(obj.name) || id, 40)
  var description = sanitizeLabel(obj.description, 120)
  var contrast = round2(clamp(obj.contrast, 0.5, 1.5, base.contrast))
  // Skins from before the split had one Contrast for text and surface alike.
  var tone = obj.surfaceTone !== undefined && obj.surfaceTone !== null && obj.surfaceTone !== "" ? obj.surfaceTone : contrast

  return {
    id: id,
    name: name,
    description: description,
    category: obj.category === "wild" || obj.category === "classic" ? obj.category : (art !== "none" ? "wild" : "classic"),
    mode: mode,
    art: art,
    themeTint: parseBool(obj.themeTint, false),
    bezel: oneOf(obj.bezel || base.bezel, VALID_BEZELS, "none"),
    bezelStrength: round2(clamp(obj.bezelStrength, 0.15, 1.0, base.bezelStrength)),
    contrast: contrast,
    surfaceTone: round2(clamp(tone, 0.5, 1.5, base.surfaceTone)),
    customBackground: normalizeColorRef(obj.customBackground),
    customForeground: normalizeColorRef(obj.customForeground),
    customAccent: normalizeColorRef(obj.customAccent),
    height: autoOr(obj.height, 22, 56, base.height, true),
    edgeMargin: autoOr(obj.edgeMargin, 0, 24, base.edgeMargin, true),
    sideMargin: autoOr(obj.sideMargin, 0, 48, base.sideMargin, true),
    width: Math.round(clamp(obj.width, 30, 100, base.width)),
    sectionGap: Math.round(clamp(obj.sectionGap, 0, 32, base.sectionGap)),
    innerPadding: Math.round(clamp(obj.innerPadding, 4, 24, base.innerPadding)),
    radius: autoOr(obj.radius, 0, 28, base.radius, true),
    iconScale: round2(clamp(obj.iconScale, 0.8, 1.5, base.iconScale)),
    background: normalizeBackground(obj.background),
    backgroundAlpha: autoOr(obj.backgroundAlpha, 0, 1, base.backgroundAlpha, false),
    fill: oneOf(obj.fill || base.fill, VALID_FILLS, base.fill),
    gradientTo: normalizeColorRef(obj.gradientTo),
    blur: parseBool(obj.blur, base.blur),
    border: border,
    borderAlpha: round2(clamp(obj.borderAlpha, 0, 1, base.borderAlpha)),
    borderWidth: Math.round(clamp(obj.borderWidth, 0, 4, base.borderWidth)),
    shadow: parseBool(obj.shadow, base.shadow),
    shadowStrength: round2(clamp(obj.shadowStrength, 0.1, 1.0, base.shadowStrength)),
    widgetStyle: oneOf(obj.widgetStyle || base.widgetStyle, VALID_WIDGET_STYLES, base.widgetStyle),
    visibility: visibility,
    hoverEdgePx: Math.round(clamp(obj.hoverEdgePx, 1, 16, base.hoverEdgePx)),
    accentHairline: parseBool(obj.accentHairline, true),
    source: source || obj.source || "user"
  }
}

// ---------------------------------------------------------------------------
// TOML subset: [sections], bare or "quoted" keys, "basic" strings with
// escapes, 'literal' strings, numbers, booleans and bare words. Enough for
// skin files; anything else on a line is skipped rather than guessed at.

function parseTomlString(rest) {
  var quote = rest.charAt(0)
  var out = ""
  var i = 1
  if (quote === "'") {
    var end = rest.indexOf("'", 1)
    if (end < 0) return null
    return { value: rest.slice(1, end), tail: rest.slice(end + 1) }
  }
  while (i < rest.length) {
    var ch = rest.charAt(i)
    if (ch === "\\") {
      var nx = rest.charAt(i + 1)
      if (nx === "b") out += "\b"
      else if (nx === "f") out += "\f"
      else if (nx === "n") out += "\n"
      else if (nx === "t") out += "\t"
      else if (nx === "r") out += "\r"
      else if (nx === "\"" || nx === "\\") out += nx
      else if (nx === "u" && /^[0-9a-fA-F]{4}$/.test(rest.substr(i + 2, 4))) {
        out += String.fromCharCode(parseInt(rest.substr(i + 2, 4), 16))
        i += 4
      } else return null
      i += 2
      continue
    }
    if (ch === "\"") return { value: out, tail: rest.slice(i + 1) }
    out += ch
    i++
  }
  return null
}

function parseTomlValue(rest) {
  var s = String(rest || "").trim()
  if (!s) return null
  var c = s.charAt(0)
  if (c === "\"" || c === "'") {
    var str = parseTomlString(s)
    if (!str || !/^\s*(#.*)?$/.test(str.tail)) return null
    return str.value
  }
  var num = s.match(/^(-?\d+(?:\.\d+)?)\s*(#.*)?$/)
  if (num) return num[1]
  var bare = s.match(/^([A-Za-z][A-Za-z0-9_.-]*)\s*(#.*)?$/)
  if (bare) return bare[1]
  return null
}

// { "<section>": { key: "raw value" } }, top-level keys under "".
// Uses null-prototype maps and drops prototype-chain keys to prevent
// Object.prototype pollution from untrusted TOML input.
function parseTomlSectionsWithLines(text) {
  var out = Object.create(null)
  var linesMap = Object.create(null)
  out[""] = Object.create(null)
  linesMap[""] = Object.create(null)
  var section = ""
  var ignoreSection = false
  var syntaxErrors = []
  var syntaxErrorCount = 0
  function recordSyntaxError(lineNo, key, message, duplicate) {
    syntaxErrorCount++
    if (syntaxErrors.length >= MAX_REPORTED_ERRORS) return
    var entry = {
      line: lineNo,
      key: sanitizeLabel(key, 40),
      message: sanitizeLabel(message, 160)
    }
    if (duplicate) entry.duplicate = true
    syntaxErrors.push(entry)
  }
  var lines = String(text || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var lineNo = i + 1
    var line = lines[i].trim()
    if (!line || line.charAt(0) === "#") continue
    var sec = line.match(/^\[([A-Za-z0-9_.-]+)\]\s*(#.*)?$/)
    if (sec) {
      if (isUnsafeKey(sec[1])) {
        ignoreSection = true
        continue
      }
      ignoreSection = false
      section = sec[1]
      if (!out[section]) {
        out[section] = Object.create(null)
        linesMap[section] = Object.create(null)
      }
      continue
    }
    if (ignoreSection) continue
    var kv = line.match(/^(?:"([^"\\]{1,64})"|([A-Za-z0-9_-]{1,64}))\s*=\s*(.*)$/)
    if (!kv) {
      if (section === "bar-skin" || section === "") {
        recordSyntaxError(lineNo, "", "Line " + lineNo + ": invalid TOML syntax", false)
      }
      continue
    }
    var key = kv[1] !== undefined ? kv[1] : kv[2]
    if (isUnsafeKey(key)) continue
    if ((section === "bar-skin" || section === "") && hasOwn(out[section], key)) {
      recordSyntaxError(lineNo, key, "Line " + lineNo + ": duplicate key \"" + sanitizeLabel(key, 40) + "\"", true)
      continue
    }
    var value = parseTomlValue(kv[3])
    if (value === null) {
      if (section === "bar-skin" || section === "") {
        recordSyntaxError(lineNo, key, "Line " + lineNo + ": invalid value for \"" + sanitizeLabel(key, 40) + "\"", false)
      }
      continue
    }
    out[section][key] = value
    linesMap[section][key] = lineNo
  }
  return { sections: out, lines: linesMap, syntaxErrors: syntaxErrors, syntaxErrorCount: syntaxErrorCount }
}

function parseTomlSections(text) {
  return parseTomlSectionsWithLines(text).sections
}

// Damerau-Levenshtein <= 2 so single transpositions like "heigth" -> "height" match with distance 1.
function closestKeySuggestion(badKey) {
  var target = String(badKey || "").toLowerCase()
  if (!target || target.length > 40) return ""
  var best = ""
  var bestDist = 3
  var candidates = ["format", "preset"]
  for (var k in KEY_MAP) if (hasOwn(KEY_MAP, k)) candidates.push(k)
  for (var i = 0; i < candidates.length; i++) {
    var c = candidates[i]
    if (Math.abs(c.length - target.length) > 2) continue
    var m = target.length
    var n = c.length
    var d = []
    for (var a = 0; a <= m; a++) {
      d[a] = [a]
    }
    for (var b = 0; b <= n; b++) d[0][b] = b
    for (var r = 1; r <= m; r++) {
      for (var col = 1; col <= n; col++) {
        var cost = target.charAt(r - 1) === c.charAt(col - 1) ? 0 : 1
        var v = Math.min(d[r - 1][col] + 1, d[r][col - 1] + 1, d[r - 1][col - 1] + cost)
        if (r > 1 && col > 1 && target.charAt(r - 1) === c.charAt(col - 2) && target.charAt(r - 2) === c.charAt(col - 1)) {
          v = Math.min(v, d[r - 2][col - 2] + 1)
        }
        d[r][col] = v
      }
    }
    if (d[m][n] < bestDist) {
      bestDist = d[m][n]
      best = c
    }
  }
  return bestDist <= 2 ? best : ""
}

function formatLinePrefix(lineNo) {
  return lineNo > 0 ? ("Line " + lineNo + ": ") : ""
}

var NUMERIC_SPECS = dict({
  "bezel-strength": { min: 0.15, max: 1.0, allowAuto: false, whole: false },
  "contrast": { min: 0.5, max: 1.5, allowAuto: false, whole: false },
  "surface-tone": { min: 0.5, max: 1.5, allowAuto: false, whole: false },
  "height": { min: 22, max: 56, allowAuto: true, whole: true },
  "edge-margin": { min: 0, max: 24, allowAuto: true, whole: true },
  "side-margin": { min: 0, max: 48, allowAuto: true, whole: true },
  "width": { min: 30, max: 100, allowAuto: false, whole: true },
  "section-gap": { min: 0, max: 32, allowAuto: false, whole: true },
  "inner-padding": { min: 4, max: 24, allowAuto: false, whole: true },
  "inner-padding-x": { min: 4, max: 24, allowAuto: false, whole: true },
  "radius": { min: 0, max: 28, allowAuto: true, whole: true },
  "icon-scale": { min: 0.8, max: 1.5, allowAuto: false, whole: false },
  "background-alpha": { min: 0, max: 1.0, allowAuto: true, whole: false },
  "border-alpha": { min: 0, max: 1.0, allowAuto: false, whole: false },
  "border-width": { min: 0, max: 4, allowAuto: false, whole: true },
  "shadow-strength": { min: 0.1, max: 1.0, allowAuto: false, whole: false },
  "hover-edge-px": { min: 1, max: 16, allowAuto: false, whole: true }
})

var BOOL_KEYS = dict({
  "theme-tint": true,
  "blur": true,
  "shadow": true,
  "accent-hairline": true
})

var COLOR_REF_KEYS = dict({
  "custom-background": true,
  "custom-foreground": true,
  "custom-accent": true,
  "gradient-to": true
})

function validateRawEntry(key, rawVal, lineNo, errors, adjustments) {
  var prefix = formatLinePrefix(lineNo)
  var str = String(rawVal === undefined || rawVal === null ? "" : rawVal).trim()
  var low = str.toLowerCase()

  if (key === "name" || key === "description" || key === "id") {
    return true
  }
  if (key === "mode") {
    if (low === "stealth" || VALID_MODES.indexOf(low) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid mode \"" + str + "\"" })
    return false
  }
  if (key === "art") {
    var artVal = hasOwn(ART_ALIASES, low) ? ART_ALIASES[low] : low
    if (VALID_ARTS.indexOf(artVal) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid art \"" + str + "\"" })
    return false
  }
  if (key === "bezel") {
    if (VALID_BEZELS.indexOf(low) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid bezel \"" + str + "\"" })
    return false
  }
  if (key === "border") {
    var bVal = (low === "hyprland.active-border" || low === "hyprland.active-border-foreground") ? "hyprland" : low
    if (VALID_BORDERS.indexOf(bVal) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid border \"" + str + "\"" })
    return false
  }
  if (key === "fill") {
    if (VALID_FILLS.indexOf(low) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid fill \"" + str + "\"" })
    return false
  }
  if (key === "widget-style") {
    if (VALID_WIDGET_STYLES.indexOf(low) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid widget-style \"" + str + "\"" })
    return false
  }
  if (key === "visibility") {
    if (VALID_VISIBILITY.indexOf(low) !== -1) return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid visibility \"" + str + "\"" })
    return false
  }
  if (key === "background") {
    if (low === "bar.background" || normalizeColorRef(str) !== "") return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid background color \"" + str + "\"" })
    return false
  }
  if (hasOwn(COLOR_REF_KEYS, key)) {
    if (str === "" || normalizeColorRef(str) !== "") return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid color \"" + str + "\" for " + key })
    return false
  }
  if (hasOwn(BOOL_KEYS, key)) {
    if (typeof rawVal === "boolean" || low === "true" || low === "false" || low === "1" || low === "0" || low === "yes" || low === "no") return true
    errors.push({ line: lineNo, key: key, message: prefix + "invalid boolean \"" + str + "\" for " + key })
    return false
  }
  if (hasOwn(NUMERIC_SPECS, key)) {
    var spec = NUMERIC_SPECS[key]
    if (spec.allowAuto && low === "auto") return true
    var num = Number(str)
    if (str === "" || !isFinite(num)) {
      errors.push({ line: lineNo, key: key, message: prefix + "invalid number \"" + str + "\" for " + key })
      return false
    }
    var clamped = Math.max(spec.min, Math.min(spec.max, num))
    var applied = spec.whole ? Math.round(clamped) : round2(clamped)
    if (num < spec.min || num > spec.max) {
      adjustments.push({
        line: lineNo,
        key: key,
        applied: applied,
        message: prefix + key + " adjusted to " + applied
      })
    }
    return true
  }
  return false
}

function tomlString(text) {
  return "\"" + String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, "\\\"")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029") + "\""
}

var KEY_MAP = dict({
  "id": "id",
  "name": "name",
  "description": "description",
  "mode": "mode",
  "art": "art",
  "theme-tint": "themeTint",
  "bezel": "bezel",
  "bezel-strength": "bezelStrength",
  "contrast": "contrast",
  "surface-tone": "surfaceTone",
  "custom-background": "customBackground",
  "custom-foreground": "customForeground",
  "custom-accent": "customAccent",
  "height": "height",
  "edge-margin": "edgeMargin",
  "side-margin": "sideMargin",
  "section-gap": "sectionGap",
  "inner-padding": "innerPadding",
  "inner-padding-x": "innerPadding",
  "radius": "radius",
  "width": "width",
  "icon-scale": "iconScale",
  "background": "background",
  "background-alpha": "backgroundAlpha",
  "fill": "fill",
  "gradient-to": "gradientTo",
  "blur": "blur",
  "border": "border",
  "border-alpha": "borderAlpha",
  "border-width": "borderWidth",
  "shadow": "shadow",
  "shadow-strength": "shadowStrength",
  "widget-style": "widgetStyle",
  "visibility": "visibility",
  "hover-edge-px": "hoverEdgePx",
  "accent-hairline": "accentHairline"
})

function copySkin(skin) {
  var out = {}
  for (var k in skin) {
    if (hasOwn(skin, k) && !isUnsafeKey(k)) out[k] = skin[k]
  }
  return out
}

// `lookup(id)` resolves `preset = "<skin id>"`, so a theme can name a skin
// in one line and override only what it wants on top of it.
var MAX_REPORTED_ERRORS = 20
var MAX_KEY_SUGGESTIONS = 5
var MAX_REPORTED_SKIPPED = 8
var MAX_LIBRARY_DIAGNOSTICS = 50
var MAX_THEME_SKIN_KEYS = 100
var MAX_THEME_VALUE_LEN = 512

function skippedSummary(keys, totalCount) {
  var total = totalCount !== undefined ? Math.max(totalCount, keys.length) : keys.length
  var shown = keys.slice(0, MAX_REPORTED_SKIPPED).join(", ")
  return total > MAX_REPORTED_SKIPPED ? shown + " +" + (total - MAX_REPORTED_SKIPPED) : shown
}

function inspectKvMap(map, lineMap, fallbackId, source, lookup, extraErrors, extraErrorCount) {
  var tokenErrors = Array.isArray(extraErrors) ? extraErrors : []
  var tokenTotal = extraErrorCount !== undefined ? Math.max(Number(extraErrorCount) || 0, tokenErrors.length) : tokenErrors.length
  // Cap retained error and adjustment objects during accumulation so a
  // malformed skin pack never allocates thousands of transient diagnostics.
  var errors = []
  var errorCount = 0
  var adjustments = []
  var adjustmentCount = 0
  var errorSink = {
    push: function(e) {
      errorCount++
      if (errors.length < MAX_REPORTED_ERRORS) {
        errors.push({
          line: e.line || 0,
          key: sanitizeLabel(e.key, 40),
          suggestion: e.suggestion || "",
          message: sanitizeLabel(e.message, 160)
        })
      }
    }
  }
  var adjustmentSink = {
    push: function(a) {
      adjustmentCount++
      if (adjustments.length < MAX_REPORTED_ERRORS) {
        adjustments.push({
          line: a.line || 0,
          key: sanitizeLabel(a.key, 40),
          applied: a.applied,
          message: sanitizeLabel(a.message, 160)
        })
      }
    }
  }
  var noopSink = { push: function() {} }
  var skippedKeys = []
  var skippedSet = Object.create(null)
  var skippedCount = 0
  var appliedCount = 0
  var styleCount = 0
  var suggestions = 0
  var formatVersion = SKIN_FORMAT_VERSION
  function skip(key) {
    var label = sanitizeLabel(key, 32)
    if (!label || hasOwn(skippedSet, label)) return
    skippedSet[label] = true
    skippedCount++
    if (skippedKeys.length < MAX_REPORTED_SKIPPED) skippedKeys.push(label)
  }
  if (map["format"] !== undefined) {
    var rawFmt = String(map["format"] || "").trim()
    var fmtLine = lineMap && lineMap["format"] ? lineMap["format"] : 0
    if (!/^[1-9]\d{0,5}$/.test(rawFmt)) {
      errorSink.push({
        line: fmtLine,
        key: "format",
        message: formatLinePrefix(fmtLine) + "invalid format \"" + sanitizeLabel(rawFmt, 12) + "\""
      })
    } else {
      formatVersion = parseInt(rawFmt, 10)
    }
  }
  var newerFormat = formatVersion > SKIN_FORMAT_VERSION
  // A newer format may use values or syntax this version cannot read: those
  // lines are skipped and reported, everything else still applies.
  for (var t = 0; t < tokenErrors.length; t++) {
    var te = tokenErrors[t]
    if (newerFormat) skip(te.key ? te.key : "line " + te.line)
    else errorSink.push(te)
  }
  if (tokenTotal > tokenErrors.length) {
    var extraOverflow = tokenTotal - tokenErrors.length
    if (newerFormat) skippedCount += extraOverflow
    else errorCount += extraOverflow
  }
  var base = null
  if (map["preset"] !== undefined) {
    var presetName = String(map["preset"] || "").trim()
    var pLine = lineMap && lineMap["preset"] ? lineMap["preset"] : 0
    if (typeof lookup === "function") base = lookup(presetName)
    if (base) {
      appliedCount++
      styleCount++
    } else if (newerFormat) {
      skip("preset")
    } else {
      errorSink.push({
        line: pLine,
        key: "preset",
        message: formatLinePrefix(pLine) + "unknown preset \"" + sanitizeLabel(presetName, 40) + "\""
      })
    }
  }
  var merged = base ? copySkin(base) : {}
  var named = false
  for (var key in map) {
    if (!hasOwn(map, key) || isUnsafeKey(key) || key === "preset" || key === "format") continue
    var lineNo = lineMap && lineMap[key] ? lineMap[key] : 0
    var field = hasOwn(KEY_MAP, key) ? KEY_MAP[key] : ""
    if (!field) {
      if (newerFormat) {
        skip(key)
        continue
      }
      if (errors.length < MAX_REPORTED_ERRORS) {
        var sug = suggestions < MAX_KEY_SUGGESTIONS ? closestKeySuggestion(key) : ""
        suggestions++
        errorSink.push({
          line: lineNo,
          key: key,
          suggestion: sug,
          message: formatLinePrefix(lineNo) + "unknown key \"" + sanitizeLabel(key, 40) + "\"" + (sug ? " (did you mean \"" + sug + "\"?)" : "")
        })
      } else {
        errorCount++
      }
      continue
    }
    if (key === "inner-padding" && map["inner-padding-x"] !== undefined) continue
    if (newerFormat) {
      if (!validateRawEntry(key, map[key], lineNo, noopSink, adjustmentSink)) {
        skip(key)
        continue
      }
    } else if (!validateRawEntry(key, map[key], lineNo, errorSink, adjustmentSink)) {
      continue
    }
    merged[field] = map[key]
    appliedCount++
    if (key !== "name" && key !== "description" && key !== "id") styleCount++
    if (field === "name") named = true
  }
  if (newerFormat && skippedCount > 0) {
    adjustmentSink.push({
      line: 0,
      key: "format",
      message: "format " + formatVersion + " is newer than this Barcraft; skipped: " + skippedSummary(skippedKeys, skippedCount)
    })
  }
  if (errorCount > MAX_REPORTED_ERRORS) {
    errors.push({ line: 0, key: "", message: "…and " + (errorCount - MAX_REPORTED_ERRORS) + " more" })
  }
  if (adjustmentCount > MAX_REPORTED_ERRORS) {
    adjustments.push({ line: 0, key: "", message: "…and " + (adjustmentCount - MAX_REPORTED_ERRORS) + " more" })
  }
  if (!named && !base) merged.name = fallbackId
  if (!merged.id) merged.id = fallbackId
  // Files and theme skins load whenever any key applied, as in 0.7. Paste
  // additionally requires a style key (styleCount); see SkinEngine.importText.
  var skin = appliedCount > 0 ? normalizeSkin(merged, fallbackId, source) : null
  return {
    skin: skin,
    appliedCount: appliedCount,
    styleCount: styleCount,
    formatVersion: formatVersion,
    newerFormat: newerFormat,
    skippedKeys: skippedKeys,
    skippedCount: skippedCount,
    skippedSummary: skippedSummary(skippedKeys, skippedCount),
    errors: errors,
    errorCount: errorCount,
    adjustments: adjustments,
    adjustmentCount: adjustmentCount
  }
}

function skinFromKvMap(map, fallbackId, source, lookup) {
  var base = null
  if (map["preset"] !== undefined && typeof lookup === "function") base = lookup(String(map["preset"]))
  var merged = base ? copySkin(base) : {}
  var named = false
  for (var key in map) {
    if (!hasOwn(map, key) || isUnsafeKey(key)) continue
    var field = hasOwn(KEY_MAP, key) ? KEY_MAP[key] : ""
    if (!field) continue
    if (key === "inner-padding" && map["inner-padding-x"] !== undefined) continue
    merged[field] = map[key]
    if (field === "name") named = true
  }
  if (!named && !base) merged.name = fallbackId
  if (!merged.id) merged.id = fallbackId
  return normalizeSkin(merged, fallbackId, source)
}

function extractSkinKvMapWithLines(text) {
  var raw = String(text || "")
  if (!raw.trim()) return null
  var parsed = parseTomlSectionsWithLines(raw)
  var sections = parsed.sections
  var lines = parsed.lines
  var map = Object.create(null)
  var lineMap = Object.create(null)
  var found = false
  var top = sections[""] || Object.create(null)
  var topLines = lines[""] || Object.create(null)
  var skinSec = sections["bar-skin"] || Object.create(null)
  var skinLines = lines["bar-skin"] || Object.create(null)
  var hasSkinSection = hasOwn(sections, "bar-skin")
  var k
  var typoChecks = 0
  for (k in top) {
    var known = hasOwn(KEY_MAP, k) || k === "preset" || k === "format"
    // Without a [bar-skin] header, other top-level keys are ignored, except
    // one that is a near-miss of a skin key ("heigth"): that is a typo, and
    // passing it on lets the strict paste report it.
    var typo = !known && !hasSkinSection && typoChecks++ < 50 && closestKeySuggestion(k) !== ""
    if (known || typo) {
      map[k] = top[k]
      lineMap[k] = topLines[k] || 0
      if (known) found = true
    }
  }
  for (k in skinSec) {
    if (!isUnsafeKey(k)) {
      map[k] = skinSec[k]
      lineMap[k] = skinLines[k] || 0
      found = true
    }
  }
  if (!found && !hasSkinSection) {
    return parsed.syntaxErrorCount ? {
      map: map,
      lineMap: lineMap,
      syntaxErrors: parsed.syntaxErrors,
      syntaxErrorCount: parsed.syntaxErrorCount,
      hasSection: false
    } : null
  }
  return {
    map: map,
    lineMap: lineMap,
    syntaxErrors: parsed.syntaxErrors,
    syntaxErrorCount: parsed.syntaxErrorCount,
    hasSection: hasSkinSection
  }
}

function extractSkinKvMap(text) {
  var extracted = extractSkinKvMapWithLines(text)
  if (!extracted) return null
  for (var k in extracted.map) {
    if (hasOwn(extracted.map, k)) return extracted.map
  }
  return null
}

function inspectToml(text, fallbackId, source, lookup) {
  var extracted = extractSkinKvMapWithLines(text)
  if (!extracted) {
    return {
      skin: null,
      appliedCount: 0,
      styleCount: 0,
      formatVersion: SKIN_FORMAT_VERSION,
      newerFormat: false,
      skippedKeys: [],
      skippedCount: 0,
      skippedSummary: "",
      errors: [],
      errorCount: 0,
      adjustments: [],
      adjustmentCount: 0
    }
  }
  return inspectKvMap(extracted.map, extracted.lineMap, fallbackId, source, lookup,
    extracted.syntaxErrors, extracted.syntaxErrorCount)
}

function parseToml(text, fallbackId, source, lookup) {
  var map = extractSkinKvMap(text)
  if (!map) return null
  return skinFromKvMap(map, fallbackId, source, lookup)
}

// Disambiguates an existing user skin file whose filename slug collides with a
// reserved action id ("standard", "theme", "theme-skin", "draft"), a built-in
// preset id, or a built-in alias so a user file never shadows a built-in card.
function safeUserSlug(baseSlug, usedMap, builtinById) {
  function isTaken(s) {
    if (RESERVED_SKIN_IDS.indexOf(s) !== -1) return true
    if (canonicalSkinId(s) !== s) return true
    if (builtinById && hasOwn(builtinById, s)) return true
    return false
  }
  var slug = baseSlug
  if (!isTaken(slug)) return slug
  var candidate = (slug + "-saved").slice(0, 40)
  var n = 2
  while (hasOwn(usedMap, candidate) || isTaken(candidate)) {
    var suffix = "-" + n
    candidate = (slug + "-saved").slice(0, Math.max(1, 40 - suffix.length)) + suffix
    n++
  }
  return candidate
}

// Indexes all skin files first, then resolves `preset = "<id>"` inheritance
// across the whole library in one pass (handling arbitrary file order,
// multi-level chains, and cycles cleanly). Earlier rows win a slug clash;
// if the primary row fails validation, a later fallback row (e.g. legacy dir)
// for the same filename slug can still load.
function parseSkinLibraryDetailed(rows, allowedDirs, builtinList) {
  var list = Array.isArray(rows) ? rows : []
  var builtins = Array.isArray(builtinList) ? builtinList : builtinSkins()
  var builtinById = Object.create(null)
  for (var b = 0; b < builtins.length; b++) {
    if (builtins[b] && builtins[b].id) builtinById[builtins[b].id] = builtins[b]
  }
  function lookupBuiltin(id) {
    var target = String(id || "").trim()
    if (!target) return null
    if (hasOwn(builtinById, target)) return builtinById[target]
    var alias = canonicalSkinId(target)
    if (hasOwn(builtinById, alias)) return builtinById[alias]
    return null
  }

  var order = []
  var rawBySlug = Object.create(null)
  var candidatesByFileSlug = Object.create(null)
  var fileOrder = []
  var renamedIds = Object.create(null)
  var diagnostics = []
  var diagnosticFileCount = 0
  function pushDiagnostic(entry) {
    diagnosticFileCount++
    if (diagnostics.length < MAX_LIBRARY_DIAGNOSTICS) diagnostics.push(entry)
  }
  var maxRows = Math.min(list.length, MAX_SCANNED_SKINS)
  for (var i = 0; i < maxRows; i++) {
    var row = list[i]
    if (!row || typeof row !== "object") continue
    var file = String(row.path || "")
    if (!isSafeSkinPath(file, allowedDirs)) continue
    var slash = file.lastIndexOf("/")
    var baseName = slash >= 0 ? file.slice(slash + 1) : file
    var fileSlug = slugify(baseName.replace(/\.toml$/i, ""))
    var extracted = extractSkinKvMapWithLines(row.text)
    if (!extracted) {
      var empty = String(row.text || "").trim() === ""
      pushDiagnostic({ path: file, errors: [{ line: 0, key: "", message: empty ? "File is empty" : "No [bar-skin] section found" }], adjustments: [] })
      continue
    }
    var candidate = {
      fileSlug: fileSlug,
      path: file,
      map: extracted.map,
      lineMap: extracted.lineMap,
      syntaxErrors: extracted.syntaxErrors,
      syntaxErrorCount: extracted.syntaxErrorCount
    }
    if (hasOwn(candidatesByFileSlug, fileSlug)) {
      candidatesByFileSlug[fileSlug].push(candidate)
      continue
    }
    candidatesByFileSlug[fileSlug] = [candidate]
    fileOrder.push(fileSlug)
  }

  // Reserve real filenames before assigning synthetic IDs. A pinned scan can
  // visit liquid.toml before liquid-saved.toml or vice versa.
  var taken = dict(candidatesByFileSlug)
  for (var idx = 0; idx < fileOrder.length; idx++) {
    var original = fileOrder[idx]
    var slug = safeUserSlug(original, taken, builtinById)
    taken[slug] = true
    if (slug !== original) renamedIds[original] = slug
    rawBySlug[slug] = candidatesByFileSlug[original]
    order.push(slug)
  }

  var resolved = Object.create(null)
  var visiting = Object.create(null)

  function resolveSlug(slug) {
    if (hasOwn(resolved, slug)) return resolved[slug]
    if (hasOwn(visiting, slug) || !hasOwn(rawBySlug, slug)) return null
    visiting[slug] = true
    var listForSlug = rawBySlug[slug]
    var skin = null
    for (var c = 0; c < listForSlug.length; c++) {
      var entry = listForSlug[c]
      var inspected = inspectKvMap(entry.map, entry.lineMap, slug, "user", function(parentId) {
        var target = String(parentId || "").trim()
        if (!target) return null
        var targetSlug = slugify(target)
        var directUser = hasOwn(rawBySlug, target) ? target
          : (hasOwn(rawBySlug, targetSlug) ? targetSlug : "")
        if (directUser && !hasOwn(visiting, directUser)) {
          var fromUser = resolveSlug(directUser)
          if (fromUser) return fromUser
        }
        var fromBuiltin = lookupBuiltin(target)
        if (fromBuiltin) return fromBuiltin
        var renamedKey = hasOwn(renamedIds, targetSlug) ? renamedIds[targetSlug] : ""
        if (renamedKey && !hasOwn(visiting, renamedKey)) {
          var fromRenamed = resolveSlug(renamedKey)
          if (fromRenamed) return fromRenamed
        }
        return null
      }, entry.syntaxErrors, entry.syntaxErrorCount)
      if (inspected.errors.length > 0 || inspected.adjustments.length > 0) {
        pushDiagnostic({
          path: entry.path,
          errors: inspected.errors,
          adjustments: inspected.adjustments
        })
      }
      if (inspected.skin) {
        skin = inspected.skin
        skin.id = slug
        skin.source = "user"
        skin.path = entry.path
        skin.category = skin.art !== "none" ? "wild" : "classic"
        break
      }
    }
    delete visiting[slug]
    resolved[slug] = skin
    return skin
  }

  var parsed = []
  for (var j = 0; j < order.length; j++) {
    var s = resolveSlug(order[j])
    if (s) parsed.push(s)
  }
  if (diagnosticFileCount > MAX_LIBRARY_DIAGNOSTICS) {
    diagnostics.push({
      path: "(skin library)",
      errors: [{ line: 0, key: "", message: "…and " + (diagnosticFileCount - MAX_LIBRARY_DIAGNOSTICS) + " more files with diagnostics" }],
      adjustments: []
    })
  }
  // old file slug -> id it loads under, for reserved names moved aside.
  var renamed = {}
  for (var oldId in renamedIds) {
    if (resolved[renamedIds[oldId]]) renamed[oldId] = renamedIds[oldId]
  }
  return { skins: parsed, diagnostics: diagnostics, renamedIds: renamed }
}

function parseSkinLibrary(rows, allowedDirs, builtinList) {
  return parseSkinLibraryDetailed(rows, allowedDirs, builtinList).skins
}

// Classifies one `inotifywait --format '%w|%e|%f'` line against the skin
// directories and their parents: "rescan", "rewatch", or "ignore".
function classifySkinWatchEvent(line, userSkinsDir, legacySkinsDir, configDir) {
  var raw = String(line || "")
  var first = raw.indexOf("|")
  if (first < 0) return "ignore"
  var second = raw.indexOf("|", first + 1)
  if (second < 0) return "ignore"
  var dir = raw.slice(0, first).replace(/\/+$/, "")
  var events = raw.slice(first + 1, second).split(",")
  var name = raw.slice(second + 1).replace(/[\r\n]+$/, "")

  function hasEvent(ev) { return events.indexOf(ev) !== -1 }

  var userDir = String(userSkinsDir || "").replace(/\/+$/, "")
  var legacyDir = String(legacySkinsDir || "").replace(/\/+$/, "")
  var cfgDir = String(configDir || "").replace(/\/+$/, "")
  var barDir = cfgDir ? (cfgDir + "/bar") : ""

  if (dir === userDir || dir === legacyDir) {
    if (hasEvent("DELETE_SELF") || hasEvent("MOVE_SELF")) return "rewatch"
    if (/^[a-z0-9][a-z0-9_-]{0,63}\.toml$/i.test(name)) return "rescan"
    return "ignore"
  }
  if (barDir && dir === barDir) {
    if (hasEvent("DELETE_SELF") || hasEvent("MOVE_SELF")) return "rewatch"
    if (name === "skins" && (hasEvent("CREATE") || hasEvent("MOVED_TO") || hasEvent("DELETE") || hasEvent("MOVED_FROM"))) {
      return "rewatch"
    }
    return "ignore"
  }
  if (cfgDir && dir === cfgDir) {
    if ((name === "bar" || name === "bar-skins") && (hasEvent("CREATE") || hasEvent("MOVED_TO") || hasEvent("DELETE") || hasEvent("MOVED_FROM"))) {
      return "rewatch"
    }
    return "ignore"
  }
  return "ignore"
}

function inspectShellValues(shellValues, lookup) {
  if (!shellValues || typeof shellValues !== "object") {
    return {
      skin: null,
      appliedCount: 0,
      styleCount: 0,
      formatVersion: SKIN_FORMAT_VERSION,
      newerFormat: false,
      skippedKeys: [],
      skippedCount: 0,
      skippedSummary: "",
      errors: [],
      errorCount: 0,
      adjustments: [],
      adjustmentCount: 0
    }
  }
  var map = Object.create(null)
  var found = false
  var keyCount = 0
  var overflowErrors = []
  var overflowErrorCount = 0
  var prefix = "bar-skin."
  for (var k in shellValues) {
    if (!hasOwn(shellValues, k)) continue
    if (k.indexOf(prefix) === 0) {
      var sub = k.slice(prefix.length)
      if (!sub || sub.length > 64 || isUnsafeKey(sub)) continue
      var known = hasOwn(KEY_MAP, sub) || sub === "preset" || sub === "format"
      if (!known && keyCount >= MAX_THEME_SKIN_KEYS) {
        overflowErrorCount++
        if (overflowErrors.length < MAX_REPORTED_ERRORS) {
          overflowErrors.push({
            line: 0,
            key: sub,
            message: "unknown key \"" + sanitizeLabel(sub, 40) + "\""
          })
        }
        continue
      }
      var rawVal = shellValues[k]
      if (typeof rawVal === "string" && rawVal.length > MAX_THEME_VALUE_LEN) {
        rawVal = rawVal.slice(0, MAX_THEME_VALUE_LEN)
      }
      map[sub] = rawVal
      keyCount++
      found = true
    }
  }
  if (!found && overflowErrorCount === 0) {
    return {
      skin: null,
      appliedCount: 0,
      styleCount: 0,
      formatVersion: SKIN_FORMAT_VERSION,
      newerFormat: false,
      skippedKeys: [],
      skippedCount: 0,
      skippedSummary: "",
      errors: [],
      errorCount: 0,
      adjustments: [],
      adjustmentCount: 0
    }
  }
  var res = inspectKvMap(map, null, "theme-skin", "theme", lookup, overflowErrors, overflowErrorCount)
  if (res.skin) res.skin.id = "theme-skin"
  return res
}

function parseFromShellValues(shellValues, lookup) {
  return inspectShellValues(shellValues, lookup).skin
}

function tomlNumberOrAuto(value, fixed) {
  if (value === "auto") return "\"auto\""
  return fixed ? Number(value).toFixed(2) : String(value)
}

// `options.compact` (Copy TOML) leaves out sub-keys whose feature is off.
// Skin files and stored drafts keep them, so switching a feature back on
// brings back the user's values.
function serializeToml(skin, options) {
  var s = normalizeSkin(skin, skin ? skin.id : "custom", "user")
  var full = !(options && options.compact)
  var lines = [
    "# Barcraft skin. Save as ~/.config/omarchy/bar/skins/<name>.toml,",
    "# or ship it in a theme as shell.bar-skin.toml, next to colors.toml.",
    "[bar-skin]",
    "format           = " + SKIN_FORMAT_VERSION,
    "name             = " + tomlString(s.name),
    s.description ? "description      = " + tomlString(s.description) : null,
    "mode             = \"" + s.mode + "\"",
    "art              = \"" + s.art + "\"",
    (full || s.art !== "none") ? ("theme-tint       = " + (s.themeTint ? "true" : "false")) : null,
    "bezel            = \"" + s.bezel + "\"",
    (full || s.bezel !== "none") ? ("bezel-strength   = " + s.bezelStrength.toFixed(2)) : null,
    "contrast         = " + s.contrast.toFixed(2),
    "surface-tone     = " + s.surfaceTone.toFixed(2),
    s.customBackground ? "custom-background = \"" + s.customBackground + "\"" : null,
    s.customForeground ? "custom-foreground = \"" + s.customForeground + "\"" : null,
    s.customAccent ? "custom-accent    = \"" + s.customAccent + "\"" : null,
    "",
    "# Geometry (\"auto\" follows Omarchy and Hyprland)",
    "height           = " + tomlNumberOrAuto(s.height),
    "edge-margin      = " + tomlNumberOrAuto(s.edgeMargin),
    "side-margin      = " + tomlNumberOrAuto(s.sideMargin),
    "width            = " + s.width,
    "section-gap      = " + s.sectionGap,
    "inner-padding-x  = " + s.innerPadding,
    "radius           = " + tomlNumberOrAuto(s.radius),
    "icon-scale       = " + s.iconScale.toFixed(2),
    "",
    "# Surface & Border",
    "background       = " + tomlString(s.background),
    "background-alpha = " + tomlNumberOrAuto(s.backgroundAlpha, true),
    "fill             = \"" + s.fill + "\"",
    s.gradientTo ? "gradient-to      = \"" + s.gradientTo + "\"" : null,
    "blur             = " + (s.blur ? "true" : "false"),
    "border           = \"" + s.border + "\"",
    (full || s.border !== "none") ? ("border-alpha     = " + s.borderAlpha.toFixed(2)) : null,
    (full || s.border !== "none") ? ("border-width     = " + s.borderWidth) : null,
    "shadow           = " + (s.shadow ? "true" : "false"),
    (full || s.shadow) ? ("shadow-strength  = " + s.shadowStrength.toFixed(2)) : null,
    "widget-style     = \"" + s.widgetStyle + "\"",
    "",
    "# Behavior",
    "visibility       = \"" + s.visibility + "\"",
    (full || s.visibility === "autohide") ? ("hover-edge-px    = " + s.hoverEdgePx) : null,
    (full || s.visibility === "autohide") ? ("accent-hairline  = " + (s.accentHairline ? "true" : "false")) : null,
    ""
  ]
  return lines.filter(function(l) { return l !== null }).join("\n")
}

// ---------------------------------------------------------------------------
// ~/.config/omarchy/barcraft.toml: the chosen skin, preferences that hold for
// every skin, per-monitor skins, and an unsaved draft.

function defaultPrefs() {
  return {
    autohideDelay: 320,
    autohideWhen: "always",
    revealOnWorkspace: false,
    omarchyMenu: false,
    updateCheck: false
  }
}

function normalizePrefs(raw) {
  var base = defaultPrefs()
  var p = raw && typeof raw === "object" ? raw : {}
  return {
    autohideDelay: Math.round(clamp(p.autohideDelay, 100, 3000, base.autohideDelay)),
    autohideWhen: oneOf(p.autohideWhen, VALID_AUTOHIDE_WHEN, base.autohideWhen),
    revealOnWorkspace: parseBool(p.revealOnWorkspace, base.revealOnWorkspace),
    omarchyMenu: parseBool(p.omarchyMenu, base.omarchyMenu),
    updateCheck: parseBool(p.updateCheck, base.updateCheck)
  }
}

function sanitizeScreenName(name) {
  var s = String(name || "").trim()
  if (isUnsafeKey(s)) return ""
  return /^[A-Za-z0-9_.:-]{1,48}$/.test(s) ? s : ""
}

function parseStateToml(text) {
  var sections = parseTomlSections(text)
  var main = sections["barcraft"] || sections[""] || {}
  var mons = sections["barcraft-monitors"] || {}
  var state = {
    activeSkinId: main["active-skin"] !== undefined ? slugify(main["active-skin"]) : "floating",
    followTheme: parseBool(main["follow-theme"], true),
    standard: parseBool(main["standard"], false),
    prefs: normalizePrefs({
      autohideDelay: main["autohide-delay"],
      autohideWhen: main["autohide-when"],
      revealOnWorkspace: main["reveal-on-workspace"]
    }),
    monitors: {}
  }
  for (var screen in mons) {
    var name = sanitizeScreenName(screen)
    var id = String(mons[screen] || "").trim()
    if (!name || !id) continue
    state.monitors[name] = id === "theme" ? "theme" : slugify(id)
  }
  return state
}

function serializeStateToml(activeSkinId, followTheme, draft, prefs, monitors, standard) {
  var p = normalizePrefs(prefs)
  var lines = [
    "# Barcraft configuration",
    "[barcraft]",
    "# true shows Omarchy's own bar; your skins stay for when you switch back",
    "standard            = " + (standard ? "true" : "false"),
    "active-skin         = \"" + slugify(activeSkinId) + "\"",
    "follow-theme        = " + (followTheme ? "true" : "false"),
    "autohide-delay      = " + p.autohideDelay,
    "autohide-when       = \"" + p.autohideWhen + "\"",
    "reveal-on-workspace = " + (p.revealOnWorkspace ? "true" : "false"),
    ""
  ]
  var names = []
  for (var screen in (monitors || {})) {
    if (sanitizeScreenName(screen) && monitors[screen]) names.push(screen)
  }
  if (names.length > 0) {
    names.sort()
    lines.push("# Skins for single screens; the rest use active-skin")
    lines.push("[barcraft-monitors]")
    for (var i = 0; i < names.length; i++) {
      var id = monitors[names[i]] === "theme" ? "theme" : slugify(monitors[names[i]])
      lines.push(tomlString(names[i]) + " = \"" + id + "\"")
    }
    lines.push("")
  }
  var header = lines.join("\n")
  return draft ? header + "\n" + serializeToml(draft) : header
}

// ---------------------------------------------------------------------------
// Parses Omarchy's active theme colors.toml into an ordered, deduplicated
// array of { name, key, hex } entries (surfaces first, then semantic hues).
function parseThemeColorsToml(text) {
  return paletteFromMap(themeColorMap(text))
}

function paletteFromMap(map) {
  var order = [
    "darker_background", "dark_background", "background", "lighter_background",
    "selection", "muted", "dark_foreground", "foreground", "light_foreground", "bright_foreground",
    "accent", "red", "orange", "yellow", "green", "cyan", "blue", "magenta", "brown",
    "bright_red", "bright_yellow", "bright_green", "bright_cyan", "bright_blue", "bright_magenta"
  ]

  var out = []
  var seen = Object.create(null)
  for (var j = 0; j < order.length; j++) {
    var key = order[j]
    var val = map[key]
    if (!val || seen[val]) continue
    seen[val] = true
    out.push({ name: key.replace(/_/g, " "), key: key, hex: val })
  }
  return out
}

// key -> "#rrggbb" for every color the theme defines, duplicates included,
// so a "theme.<key>" reference resolves even when its hex repeats another.
function themeColorMap(text) {
  var map = Object.create(null)
  var raw = String(text || "")
  if (raw.length > 1024 * 1024) return map
  var lines = raw.split("\n")
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].trim().match(/^([A-Za-z][A-Za-z0-9_]{0,31})\s*=\s*(["'])(#?[0-9a-fA-F]{6})\2\s*(?:#.*)?$/)
    if (!m) continue
    var key = m[1].toLowerCase()
    if (isUnsafeKey(key)) continue
    map[key] = (m[3].charAt(0) === "#" ? m[3] : "#" + m[3]).toLowerCase()
  }
  return map
}

// ---------------------------------------------------------------------------
// shell.json: Barcraft's state lives in the `bar.barcraft` object, beside
// Omarchy's own bar settings, and the host writes it like every other
// setting (shell.mutateShellConfig). Plain JSON, camelCase like shell.json.

var SKIN_JSON_FIELDS = [
  "name", "description", "mode", "art", "themeTint", "bezel", "bezelStrength",
  "contrast", "surfaceTone", "customBackground", "customForeground", "customAccent",
  "height", "edgeMargin", "sideMargin", "width", "sectionGap", "innerPadding", "radius",
  "iconScale", "backgroundAlpha", "fill", "gradientTo", "blur", "border", "borderAlpha",
  "borderWidth", "shadow", "shadowStrength", "widgetStyle", "visibility", "hoverEdgePx",
  "accentHairline"
]

function skinToJson(skin) {
  var s = normalizeSkin(skin, skin ? skin.id : "custom", "custom")
  var out = { id: s.id }
  for (var i = 0; i < SKIN_JSON_FIELDS.length; i++) {
    var key = SKIN_JSON_FIELDS[i]
    if (s[key] === "" && (key === "description" || key.indexOf("custom") === 0 || key === "gradientTo")) continue
    out[key] = s[key]
  }
  return out
}

function sanitizeBarBackground(value) {
  var s = String(value || "").trim().toLowerCase()
  return (s === "none" || s === "opaque") ? s : ""
}

// Displays are in alphabetical order, as Omarchy sorts them whenever it changes
// shell.json. In any other order Barcraft would take its own settings for new
// ones, and drop what was picked since.
function stateToJson(activeSkinId, followTheme, draft, prefs, monitors, standard, monitorDrafts, meta) {
  var p = normalizePrefs(prefs)
  var extra = meta && typeof meta === "object" && !Array.isArray(meta) ? meta : {}
  var out = {
    standard: !!standard,
    skin: slugify(activeSkinId),
    followTheme: !!followTheme,
    autohideDelay: p.autohideDelay,
    autohideWhen: p.autohideWhen,
    revealOnWorkspace: p.revealOnWorkspace,
    omarchyMenu: p.omarchyMenu,
    updateCheck: p.updateCheck
  }
  if (extra.studioButtonPlaced) out.studioButtonPlaced = true
  var preBlur = sanitizeBarBackground(extra.preBlurBackground)
  if (preBlur) out.preBlurBackground = preBlur
  var pv = Number(extra.presetsVersion)
  if (isFinite(pv) && pv >= 1) out.presetsVersion = Math.floor(pv)
  var mons = {}
  var any = false
  var screens = Object.keys(monitors || {}).sort()
  for (var i = 0; i < screens.length; i++) {
    var name = sanitizeScreenName(screens[i])
    var id = monitors[screens[i]]
    if (!name || !id) continue
    mons[name] = id === "theme" ? "theme" : slugify(id)
    any = true
  }
  if (any) out.monitors = mons
  if (draft) {
    out.draft = skinToJson(draft)
    var mainHash = sanitizeMd5(extra.draftBaseHash)
    if (mainHash) out.draftBaseHash = mainHash
  }
  var mDrafts = {}
  var anyDraft = false
  var draftScreens = Object.keys(monitorDrafts || {}).sort()
  for (var j = 0; j < draftScreens.length; j++) {
    var dName = sanitizeScreenName(draftScreens[j])
    var dSkin = monitorDrafts[draftScreens[j]]
    if (!dName || !dSkin || typeof dSkin !== "object") continue
    mDrafts[dName] = skinToJson(dSkin)
    anyDraft = true
  }
  if (anyDraft) {
    out.monitorDrafts = mDrafts
    var rawHashes = extra.monitorDraftBaseHashes && typeof extra.monitorDraftBaseHashes === "object" && !Array.isArray(extra.monitorDraftBaseHashes)
      ? extra.monitorDraftBaseHashes : null
    if (rawHashes) {
      var mHashes = {}
      var anyHash = false
      for (var hScreen in mDrafts) {
        if (!hasOwn(mDrafts, hScreen)) continue
        var hVal = sanitizeMd5(rawHashes[hScreen])
        if (hVal) {
          mHashes[hScreen] = hVal
          anyHash = true
        }
      }
      if (anyHash) out.monitorDraftBaseHashes = mHashes
    }
  }
  return out
}

function parseDraftObject(rawDraft, fallbackId, lookup) {
  if (!rawDraft || typeof rawDraft !== "object" || Array.isArray(rawDraft)) return null
  var base = null
  if (typeof rawDraft.preset === "string" && rawDraft.preset && typeof lookup === "function") base = lookup(rawDraft.preset)
  var merged = base ? copySkin(base) : {}
  for (var k in rawDraft) {
    if (hasOwn(rawDraft, k) && !isUnsafeKey(k)) merged[k] = rawDraft[k]
  }
  return normalizeSkin(merged, fallbackId, "custom")
}

function stateFromJson(obj, lookup) {
  var o = obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {}
  var state = {
    activeSkinId: typeof o.skin === "string" ? slugify(o.skin) : "floating",
    followTheme: parseBool(o.followTheme, true),
    standard: parseBool(o.standard, false),
    studioButtonPlaced: parseBool(o.studioButtonPlaced, false),
    preBlurBackground: typeof o.preBlurBackground === "string" ? sanitizeBarBackground(o.preBlurBackground) : "",
    // Skins saved before 0.99 come without one. So does a new install, which has
    // no skin saved yet and chooses from all the built-ins there are now.
    presetsVersion: (typeof o.presetsVersion === "number" && isFinite(o.presetsVersion) && o.presetsVersion >= 1)
      ? Math.floor(o.presetsVersion) : (hasPersistedState(o) ? 1 : PRESETS_VERSION),
    prefs: normalizePrefs(o),
    monitors: {},
    draft: null,
    draftBaseHash: "",
    monitorDrafts: {},
    monitorDraftBaseHashes: {}
  }
  var mons = o.monitors && typeof o.monitors === "object" && !Array.isArray(o.monitors) ? o.monitors : {}
  for (var screen in mons) {
    if (!hasOwn(mons, screen)) continue
    var name = sanitizeScreenName(screen)
    var id = typeof mons[screen] === "string" ? mons[screen].trim() : ""
    if (!name || !id) continue
    state.monitors[name] = id === "theme" ? "theme" : slugify(id)
  }
  state.draft = parseDraftObject(o.draft, state.activeSkinId, lookup)
  if (state.draft && typeof o.draftBaseHash === "string") state.draftBaseHash = sanitizeMd5(o.draftBaseHash)
  var mDrafts = o.monitorDrafts && typeof o.monitorDrafts === "object" && !Array.isArray(o.monitorDrafts) ? o.monitorDrafts : {}
  var mHashes = o.monitorDraftBaseHashes && typeof o.monitorDraftBaseHashes === "object" && !Array.isArray(o.monitorDraftBaseHashes) ? o.monitorDraftBaseHashes : {}
  for (var dScreen in mDrafts) {
    if (!hasOwn(mDrafts, dScreen)) continue
    var dName = sanitizeScreenName(dScreen)
    if (!dName) continue
    var fallback = state.monitors[dName] || state.activeSkinId
    var parsedDraft = parseDraftObject(mDrafts[dScreen], fallback, lookup)
    if (parsedDraft) {
      state.monitorDrafts[dName] = parsedDraft
      var dh = typeof mHashes[dScreen] === "string" ? sanitizeMd5(mHashes[dScreen]) : ""
      if (dh) state.monitorDraftBaseHashes[dName] = dh
    }
  }
  return state
}

var PERSISTED_STATE_KEYS = [
  "skin", "followTheme", "standard",
  "autohideDelay", "autohideWhen", "revealOnWorkspace", "omarchyMenu", "updateCheck",
  "monitors", "draft", "monitorDrafts"
]

// True when `bar.barcraft` holds actual persisted Barcraft settings rather than
// an empty stub or a placement-only `{ studioButtonPlaced: true }` marker.
function hasPersistedState(block) {
  if (!block || typeof block !== "object" || Array.isArray(block)) return false
  for (var i = 0; i < PERSISTED_STATE_KEYS.length; i++) {
    var k = PERSISTED_STATE_KEYS[i]
    if (hasOwn(block, k) && block[k] !== undefined) return true
  }
  return false
}

// True when raw `shell.json` text parses cleanly and carries persisted
// `bar.barcraft` state on disk.
function shellJsonHasBarcraftState(rawJson) {
  var text = String(rawJson || "").trim()
  if (!text) return false
  var parsed = null
  try { parsed = JSON.parse(text) } catch (e) { return false }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false
  if (!parsed.bar || typeof parsed.bar !== "object" || Array.isArray(parsed.bar)) return false
  return hasPersistedState(parsed.bar.barcraft)
}

if (typeof module !== "undefined") {
  module.exports = {
    normalizeColorRef: normalizeColorRef,
    normalizeSkin: normalizeSkin,
    builtinSkins: builtinSkins,
    defaultSkin: defaultSkin,
    standardSkin: standardSkin,
    parseToml: parseToml,
    inspectToml: inspectToml,
    parseTomlSections: parseTomlSections,
    parseSkinLibrary: parseSkinLibrary,
    parseSkinLibraryDetailed: parseSkinLibraryDetailed,
    classifySkinWatchEvent: classifySkinWatchEvent,
    copySkin: copySkin,
    serializeToml: serializeToml,
    parseFromShellValues: parseFromShellValues,
    inspectShellValues: inspectShellValues,
    RESERVED_SKIN_IDS: RESERVED_SKIN_IDS,
    TEXTURE_WIDTH: TEXTURE_WIDTH,
    TEXTURE_HEIGHT: TEXTURE_HEIGHT,
    TEXTURE_ART_IDS: TEXTURE_ART_IDS,
    isTextureArt: isTextureArt,
    textureArtMeta: textureArtMeta,
    artworkInk: artworkInk,
    endLimit: endLimit,
    withArtwork: withArtwork,
    SKIN_FORMAT_VERSION: SKIN_FORMAT_VERSION,
    PRESETS_VERSION: PRESETS_VERSION,
    PRESET_SINCE: PRESET_SINCE,
    sanitizeMd5: sanitizeMd5,
    sanitizeBarBackground: sanitizeBarBackground,
    isReservedSkinId: isReservedSkinId,
    MAX_SCANNED_SKINS: MAX_SCANNED_SKINS,
    MAX_LIBRARY_DIAGNOSTICS: MAX_LIBRARY_DIAGNOSTICS,
    MAX_THEME_SKIN_KEYS: MAX_THEME_SKIN_KEYS,
    pinnedScanSlugs: pinnedScanSlugs,
    parseStateToml: parseStateToml,
    serializeStateToml: serializeStateToml,
    normalizePrefs: normalizePrefs,
    parseThemeColorsToml: parseThemeColorsToml,
    paletteFromMap: paletteFromMap,
    themeColorMap: themeColorMap,
    canonicalSkinId: canonicalSkinId,
    skinToJson: skinToJson,
    stateToJson: stateToJson,
    stateFromJson: stateFromJson,
    hasPersistedState: hasPersistedState,
    shellJsonHasBarcraftState: shellJsonHasBarcraftState,
    slugify: slugify,
    sanitizeLabel: sanitizeLabel,
    neutralizeMarkup: neutralizeMarkup,
    isSafeSkinPath: isSafeSkinPath,
    resolveSaveTarget: resolveSaveTarget
  }
}
