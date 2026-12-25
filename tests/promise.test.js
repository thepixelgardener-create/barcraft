// What every 1.x version keeps, as promised in docs/reference.md ("What 1.x
// keeps"): skins, themes, keybindings and settings made for 1.0 go on working.
// Only ever add to the lists here. A change that needs one of them shortened or
// edited breaks someone's setup and has to wait for 2.0.
// Run: node tests/promise.test.js
"use strict"
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { test } = require("node:test")
const P = require("../SkinParser.js")
const qmlTypes = require("./qml-types.js")

const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8")
const builtin = id => P.builtinSkins().find(skin => skin.id === id) || null
const inspect = text => P.inspectToml("[bar-skin]\n" + text, "mine", "user", builtin)

const SKINS = `floating islands frosted capsule editorial statusline liquid crystal tiles keycaps vivid dusk
  lumon starship gargantuan retro-82 hackerman jade-horse kanagawa farbenlehre golden-spiral fugue matte-black
  ristretto ethereal last-horizon vantablack tokyo-night nord everforest catppuccin rose-pine
  matrix runeforge amiga`.split(/\s+/)
const ARTS = `none lumon starship gargantuan retro-82 hackerman jade-horse kanagawa farbenlehre golden-spiral
  fugue matte-black ristretto ethereal last-horizon vantablack tokyo-night nord everforest catppuccin rose-pine
  matrix runeforge amiga`.split(/\s+/)

// Key: the property it sets, then every value it takes, or [lowest, highest].
const KEYS = {
  "name": ["name", ["Mine"]],
  "description": ["description", ["My own"]],
  "mode": ["mode", ["edge", "floating", "islands"]],
  "art": ["art", ARTS],
  "theme-tint": ["themeTint", [true, false]],
  "bezel": ["bezel", ["none", "raised", "inset", "ridge", "glass"]],
  "bezel-strength": ["bezelStrength", 0.15, 1],
  "contrast": ["contrast", 0.5, 1.5],
  "surface-tone": ["surfaceTone", 0.5, 1.5],
  "custom-background": ["customBackground", ["#112233", "theme.dark_background"]],
  "custom-foreground": ["customForeground", ["#f2f5fa", "theme.foreground"]],
  "custom-accent": ["customAccent", ["#ff8800", "theme.magenta"]],
  "height": ["height", 22, 56, "auto"],
  "edge-margin": ["edgeMargin", 0, 24, "auto"],
  "side-margin": ["sideMargin", 0, 48, "auto"],
  "radius": ["radius", 0, 28, "auto"],
  "width": ["width", 30, 100],
  "section-gap": ["sectionGap", 0, 32],
  "inner-padding-x": ["innerPadding", 4, 24],
  "icon-scale": ["iconScale", 0.8, 1.5],
  "background-alpha": ["backgroundAlpha", 0, 1, "auto"],
  "fill": ["fill", ["solid", "gradient"]],
  "gradient-to": ["gradientTo", ["#204060", "theme.blue"]],
  "blur": ["blur", [true, false]],
  "border": ["border", ["none", "subtle", "accent", "hyprland"]],
  "border-alpha": ["borderAlpha", 0, 1],
  "border-width": ["borderWidth", 0, 4],
  "shadow": ["shadow", [true, false]],
  "shadow-strength": ["shadowStrength", 0.1, 1],
  "widget-style": ["widgetStyle", ["plain", "pills", "chips"]],
  "visibility": ["visibility", ["always", "autohide"]],
  "hover-edge-px": ["hoverEdgePx", 1, 16],
  "accent-hairline": ["accentHairline", [true, false]]
}

test("the built-in skins keep their names", () => {
  for (const id of SKINS) {
    assert.ok(builtin(id), id)
    const themed = inspect("preset = \"" + id + "\"\nname = \"Themed\"\n")
    assert.deepEqual(themed.errors, [])
    assert.deepEqual([themed.skin.name, themed.skin.mode, themed.skin.art], ["Themed", builtin(id).mode, builtin(id).art])
  }
})

test("a skin file keeps every key, with every value it takes", () => {
  for (const [key, [property, ...takes]] of Object.entries(KEYS)) {
    for (const value of takes.flat()) {
      const line = key + " = " + JSON.stringify(value) + "\n"
      // Once for a skin that says so, and once for one without a format.
      for (const text of ["format = 1\n" + line, line]) {
        const result = inspect(text)
        assert.deepEqual([result.errors, result.adjustments], [[], []], line)
        assert.equal(result.skin[property], value, line)
      }
    }
  }
})

test("a theme can ship each of them", () => {
  const values = { "bar-skin.preset": "islands" }
  for (const [key, [, ...takes]] of Object.entries(KEYS)) values["bar-skin." + key] = String(takes.flat()[0])
  const result = P.inspectShellValues(values, builtin)
  assert.deepEqual([result.errors, result.adjustments], [[], []])
  for (const [key, [property, ...takes]] of Object.entries(KEYS)) assert.equal(result.skin[property], takes.flat()[0], key)
})

test("skins from before 1.0 still load", () => {
  const old = inspect("name = \"Old\"\nart = \"warcraft\"\ncontrast = 1.2\ninner-padding = 12\ngradient-to = \"accent\"\nmode = \"stealth\"\n")
  assert.deepEqual([old.errors, old.adjustments], [[], []])
  assert.deepEqual([old.skin.art, old.skin.contrast, old.skin.surfaceTone, old.skin.innerPadding, old.skin.gradientTo, old.skin.visibility],
    ["runeforge", 1.2, 1.2, 12, "theme.accent", "autohide"])
})

test("a skin from a newer version loads with what this one knows", () => {
  const newer = inspect("format = 9\nmode = \"islands\"\nglow = 3\n")
  assert.deepEqual([newer.errors, newer.skin.mode, Array.from(newer.skippedKeys)], [[], "islands", ["glow"]])
})

test("the documented skin is a valid one with every key", () => {
  const example = read("docs/skins.md").split("```toml\n").map(part => part.split("```")[0]).find(part => /^format /m.test(part))
  const result = P.inspectToml(example, "mine", "user", builtin)
  assert.deepEqual([result.errors, result.adjustments], [[], []])
  for (const key of Object.keys(KEYS)) assert.match(example, new RegExp("^" + key + " +=", "m"))
  const arts = example.match(/^art .*# (.*)$/m)[1].split(" | ")
  assert.deepEqual(arts, ["none"].concat(P.builtinSkins().map(skin => skin.art).filter(art => art !== "none")))
})

test("the commands keep their names, arguments and kinds of answer", () => {
  const ipc = read("BarcraftHost.qml").match(/^  ShellIpc \{\n    target: "barcraft"\n([\s\S]*?)^  \}/m)[1]
  const commands = Array.from(ipc.matchAll(/^    function (\w+\([^)]*\): \w+)/gm), match => match[1])
  for (const command of ["ping(): string", "current(): string", "doctor(): string", "reveal(): void", "studio(tab: string): void",
    "restoreButton(): string", "toggleAutoHide(): void", "next(): string", "setSkin(id: string): void", "followTheme(): void",
    "toggleStandard(): void", "undo(): string", "redo(): string"]) assert.ok(commands.includes(command), command)
  // Each is in the docs.
  for (const command of commands) assert.match(read("docs/reference.md"), new RegExp("^omarchy-shell barcraft " + command.split("(")[0] + "\\b", "m"))
})

test("current keeps its answers", () => {
  const body = read("SkinEngine.qml").match(/^  (function currentId\(\) \{[\s\S]*?^  \})/m)[1]
  const current = state => vm.runInNewContext(body + "\ncurrentId()", Object.assign(
    { standard: false, usingThemeSkin: false, hasCustomDraft: false, committedSkin: { id: "islands" } }, state))
  assert.deepEqual([current({}), current({ hasCustomDraft: true }), current({ usingThemeSkin: true }), current({ standard: true })],
    ["islands", "draft", "theme", "standard"])
})

test("studio opens every tab, also by its first name", () => {
  const qml = read("StudioContent.qml")
  const tabs = vm.runInNewContext(qml.match(/readonly property var tabs: (\[.*\])/)[1])
  const body = qml.match(/^  (function setTab\(tab\) \{[\s\S]*?^  \})/m)[1]
  const opened = tab => {
    const studio = vm.createContext({ tabs, activeTab: "", textEditing: false, tabRow: null, engine: null,
      previewTimer: { stop() {} }, body: { flickable: {} } })
    qmlTypes(studio, "StudioContent.qml")
    vm.runInContext(body, studio)
    studio.setTab(tab)
    return studio.activeTab
  }
  const names = { skins: "presets", colors: "colors", layout: "geometry", effects: "surface", behavior: "behavior" }
  for (const [name, first] of Object.entries(names)) {
    assert.ok(opened(name), name)
    assert.equal(opened(name), opened(first))
  }
})

test("settings survive an update", () => {
  const draft = P.skinToJson(Object.assign(P.copySkin(builtin("islands")), { height: 34, radius: "auto" }))
  const saved = {
    skin: "tokyo-night", followTheme: false, standard: true, autohideDelay: 800, autohideWhen: "windows",
    revealOnWorkspace: true, omarchyMenu: true, updateCheck: true, studioButtonPlaced: true, preBlurBackground: "opaque",
    monitors: { "DP-1": "theme", "HDMI-A-1": "matrix" }, draft, monitorDrafts: { "DP-2": draft }
  }
  const state = P.stateFromJson(saved, builtin)
  const again = P.stateToJson(state.activeSkinId, state.followTheme, state.draft, state.prefs, state.monitors, state.standard,
    state.monitorDrafts, { studioButtonPlaced: state.studioButtonPlaced, preBlurBackground: state.preBlurBackground })
  assert.deepEqual(JSON.parse(JSON.stringify(again)), saved)
})

test("Barcraft and its files stay where they are", () => {
  const manifest = JSON.parse(read("manifest.json"))
  assert.equal(manifest.id, "thepixelgardener.barcraft")
  assert.deepEqual(manifest.kinds, ["bar", "bar-widget"])
  const engine = read("SkinEngine.qml")
  assert.match(engine, /configDir: homeDir \+ "\/\.config\/omarchy"/)
  assert.match(engine, /userSkinsDir: configDir \+ "\/bar\/skins"/)
  assert.match(engine, /barConfig\.barcraft/)
  // The code knows its version, to notice when a newer one is installed.
  assert.equal(engine.match(/ pluginVersion: "([^"]+)"/)[1], manifest.version)
})
