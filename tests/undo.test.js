// Undo and redo: every change to a skin can be taken back, on every display,
// and brings back what was there, also when a saved skin's file has changed
// since. Runs the engine's own functions on skin files held in memory.
// Run: node tests/undo.test.js
"use strict"
const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { isDeepStrictEqual } = require("node:util")
const { test } = require("node:test")
const H = require("../SkinHistory.js")
const O = require("../OmarchyFiles.js")
const P = require("../SkinParser.js")
const qmlTypes = require("./qml-types.js")

const engineQml = fs.readFileSync(path.join(__dirname, "..", "SkinEngine.qml"), "utf8")
const functions = Array.from(engineQml.matchAll(/^  (function \w+\([^\n]*\) \{(?:[^\n]*\}$|[\s\S]*?^  \}))/gm), match => match[1])
const md5 = text => crypto.createHash("md5").update(text).digest("hex")
const DISPLAYS = ["DP-1", "DP-2"]

// The engine with saved skins { id: height }, and what the tests do with it.
function createEngine(saved = {}) {
  const files = {}
  const later = []
  const world = { files, now: 1e6, wait: null, notices: [], clipboard: "", clipboardCode: 0, exitFirst: false }
  const engine = vm.createContext(Object.defineProperties({
    SkinParser: P, SkinHistory: H, OmarchyFiles: O, console, Date: { now: () => world.now },
    Qt: { callLater: done => { later.push(done) }, md5 },
    Quickshell: { screens: DISPLAYS.map(name => ({ name })) },
    builtinSkins: P.builtinSkins(), userSkins: [], userSkinsDir: "/skins", legacySkinsDir: "/old", barConfig: null,
    activeSkinId: "floating", followTheme: false, themeSkin: null, standard: false,
    hasCustomDraft: false, customSkin: null, draftBaseHash: "",
    monitorSkins: {}, monitorDrafts: {}, monitorDraftBaseHashes: {},
    previewSkin: null, previewScreen: "", prefs: P.normalizePrefs({}),
    presetsVersion: P.PRESETS_VERSION, revision: 0, stateLoaded: true, settled: true, isPrimary: true, shellApi: null,
    _undoLooks: [], _redoLooks: [], _stepOpen: false, _lastEdit: "", _lastEditAt: 0,
    _editTokens: {}, _tokenEpoch: 0, _recentSavedSlugs: [], userShellJsonPath: "/shell.json",
    preBlurBackground: "", _glassyBack: false, _backgroundPending: "", _backgroundBefore: "", _backgroundChecks: 0, _savedJson: "",
    strings: { t: key => key }, persistDebounce: { restart() { engine.persistState() }, stop() {} },
    saveOverwriteArmed() { assert.fail("nobody else wrote the file") }, skinRenamed() {},
    // wl-paste: its text and its exit come a moment later, in either order.
    pasteProc: { set running(on) {
      const text = () => { engine._pasteText = world.clipboard; engine._pasteStreamDone = true; engine._finishPaste() }
      const exit = () => { engine._pasteExitCode = world.clipboardCode; engine._pasteProcDone = true; engine._finishPaste() }
      later.push(...(world.exitFirst ? [exit, text] : [text, exit]))
    } },
    notice: (key, arg) => { world.notices.push([key, arg]) },
    store: {
      hashForPath: file => file in files ? md5(files[file]) : "",
      readFileHash: (file, done) => { done(file in files ? md5(files[file]) : "missing") },
      legacySiblingPath: () => "",
      rescan() {},
      writeFile(file, text, done, options) {
        const write = () => {
          if (options.noClobber && file in files) return done(false, 2)
          if (options.expect && options.expect !== (file in files ? md5(files[file]) : "missing")) return done(false, 3)
          files[file] = text
          if (options.removeAfter) delete files[options.removeAfter]
          done(true, 0)
        }
        if (world.wait) world.wait.push(write)
        else write()
      },
      removeSkinFiles([file], done) { delete files[file]; done(true, 0) }
    }
  }, {
    essentialsSkins: { get() { return this.builtinSkins.filter(skin => skin.group === "essentials") } },
    activeSkin: { get() { return this.previewSkin && this.previewScreen === "" ? this.previewSkin : this.committedSkin } },
    committedBlur: { get() { return this.anyActiveSkinWantsBlur() } },
    usingThemeSkin: { get() { return this.followTheme && this.themeSkin !== null && !this.hasCustomDraft } },
    committedSkin: { get() {
      if (this.hasCustomDraft) return this.customSkin
      return this.usingThemeSkin ? this.themeSkin : this.findSkinById(this.activeSkinId) || P.defaultSkin()
    } }
  }))
  qmlTypes(engine, "SkinEngine.qml")
  vm.runInContext("'use strict'\nvar engine = this\n" + functions.join("\n"), engine)
  const syncBlur = engine.syncBlur
  engine.syncBlur = () => {}
  engine.persistState = () => { world.saved = world.state() }
  world.engine = engine
  world.read = () => {
    engine.userSkins = Object.keys(files).map(file => {
      const id = path.basename(file, ".toml")
      return Object.assign(P.parseToml(files[file], id, "user"), { id, path: file })
    })
  }
  for (const id in saved) files["/skins/" + id + ".toml"] = P.serializeToml(P.normalizeSkin({ id, name: id, height: saved[id] }, id, "user"))
  world.read()
  // One click, key or command, some time after the one before.
  world.act = (change, pause = 5000) => {
    world.now += pause
    const result = change(engine)
    while (later.length) later.shift()()
    return result
  }
  // Omarchy's background, which its command changes at once, or on `answer`,
  // unless it is one of the next `failures`.
  world.withBackground = background => {
    world.failures = 0
    engine.barConfig = { background }
    engine.syncBlur = syncBlur
    engine.backgroundTimer = { restart() { engine._checkBackground() } }
    engine.runCommand = (argv, done) => {
      world.answer = () => {
        world.answer = null
        const failed = world.failures-- > 0
        if (!failed) engine.barConfig = { background: argv[argv.length - 1] }
        done(failed ? 1 : 0)
        while (later.length) later.shift()()
      }
      if (!world.slow) world.answer()
    }
  }
  world.undo = () => world.act(e => e.undo())
  world.redo = () => world.act(e => e.redo())
  // The engine's state, and what the bars show of it.
  world.state = () => JSON.stringify([engine.standard, engine.followTheme, engine.activeSkinId,
    engine.hasCustomDraft && [engine.customSkin, engine.draftBaseHash],
    DISPLAYS.map(name => [engine.monitorSkins[name], engine.monitorDrafts[name], engine.monitorDraftBaseHashes[name]])])
  world.shown = () => JSON.stringify([engine.standard].concat([""].concat(DISPLAYS).map(name => {
    const { id, name: label, source, path: file, description, group, ...look } = engine.committedSkinFor(name)
    return look
  })))
  world.height = name => engine.committedSkinFor(name).height
  return world
}

const themeSkin = P.normalizeSkin({ id: "theme-skin", name: "From the theme", height: 33 }, "theme-skin", "theme")
const paste = '[bar-skin]\nname = "Pasted"\nheight = 44\n'

test("a Glassy the user picked comes back when Glass blur turned it off", () => {
  const world = createEngine({ mine: 30 })
  const { engine } = world
  const now = () => [engine.barConfig.background, engine.preBlurBackground, engine.committedSkin.blur, engine.committedSkin.height]
  world.withBackground("glassy")
  world.act(e => e.updateField("height", 40))
  world.act(e => e.setBlur(false, ""))
  assert.deepEqual(now(), ["none", "", false, 40])
  assert.ok(world.undo())
  assert.deepEqual(now(), ["glassy", "", false, 40])
  assert.ok(world.redo())
  assert.deepEqual(now(), ["none", "", false, 40])
  world.undo()
  world.undo()
  assert.deepEqual(now(), ["glassy", "", false, "auto"])
  assert.equal(world.undo(), false)

  // Along with a blurred skin's own blur. It is the user's again after that.
  world.act(e => e.selectSkin("frosted"))
  world.act(e => e.setBlur(false, ""))
  assert.deepEqual(now().slice(0, 3), ["none", "", false])
  world.undo()
  assert.deepEqual(now().slice(0, 3), ["glassy", "", true])
  world.act(e => e.selectSkin("capsule"))
  assert.deepEqual(now().slice(0, 3), ["glassy", "", false])

  // Undone and redone while Omarchy is still at it.
  world.slow = true
  world.act(e => e.setBlur(false, ""))
  world.undo()
  while (world.answer) world.answer()
  assert.deepEqual(now().slice(0, 3), ["glassy", "", false])
  world.redo()
  world.undo()
  world.redo()
  while (world.answer) world.answer()
  assert.deepEqual(now().slice(0, 3), ["none", "", false])
  world.slow = false

  // When Omarchy can't turn it on, undo can try again.
  world.failures = 3
  world.undo()
  assert.deepEqual(now().slice(0, 3), ["none", "", false])
  world.undo()
  assert.deepEqual(now().slice(0, 3), ["glassy", "", false])

  // The skin's file has another name since.
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.setBlur(false, ""))
  world.act(e => e.renameUserSkin("mine", "Yours"))
  world.undo()
  assert.deepEqual([engine.activeSkinId, ...now()], ["yours", "glassy", "", false, 30])

  // A background the user changes in Omarchy is no step of Barcraft's.
  world.act(e => e.updateField("height", 50))
  engine.barConfig = { background: "opaque" }
  world.undo()
  assert.equal(engine.barConfig.background, "opaque")
})

test("a dragged slider or color is one step, and every click is its own", () => {
  const world = createEngine()
  const { engine } = world
  for (const height of [30, 31, 32]) world.act(e => e.updateField("height", height), 100)
  for (const color of ["#111111", "#222222"]) world.act(e => e.updateField("customAccent", color), 100)
  for (const color of ["#333333", "#444444"]) world.act(e => e.updateField("gradientTo", color), 100)
  for (let i = 0; i < 2; i++) world.act(e => e.toggleAutoHide(), 100)
  for (const on of [true, false]) world.act(e => e.updateField("shadow", on), 100)
  for (const mode of ["edge", "islands"]) world.act(e => e.updateField("mode", mode), 100)
  const now = () => { const skin = engine.committedSkin; return [skin.height, skin.customAccent + skin.gradientTo, skin.visibility, skin.shadow, skin.mode] }
  const seen = []
  while (world.undo()) seen.push(now())
  const color = "#222222#444444"
  assert.deepEqual(seen, [
    [32, color, "always", false, "edge"], [32, color, "always", false, "floating"],
    [32, color, "always", true, "floating"], [32, color, "always", false, "floating"],
    [32, color, "autohide", false, "floating"], [32, color, "always", false, "floating"],
    [32, "#222222", "always", false, "floating"], [32, "", "always", false, "floating"], ["auto", "", "always", false, "floating"]
  ])
})

test("every kind of change can be undone and redone", () => {
  const changes = {
    "picking a skin": e => e.selectSkin("liquid"),
    "picking a saved skin": e => e.selectSkin("other"),
    "picking Omarchy standard": e => e.selectSkin("standard"),
    "picking the theme's skin": e => e.selectSkin("theme"),
    "the next skin": e => e.cycleSkin(),
    "Omarchy standard": e => e.setStandard(true),
    "following the theme": e => e.setFollowTheme(true),
    "a skin for one display": e => e.selectForScreen("DP-1", "liquid"),
    "a display back on the main skin": e => e.selectForScreen("DP-1", ""),
    "every display back on the main skin": e => e.clearAllMonitorSkins(),
    "a setting": e => e.updateField("height", 40),
    "a setting on one display": e => e.updateField("height", 40, "DP-2"),
    "artwork": e => e.updateField("art", "tokyo-night"),
    "auto-hide": e => e.toggleAutoHide(),
    "blur off everywhere": e => e.setBlur(false, ""),
    "icon size": e => e.setSharedIconScale(1.2),
    "a reset": e => e.resetTarget(""),
    "a reset on one display": e => e.resetTarget("DP-1"),
    "a paste": e => e.importFromClipboard(),
    "a paste on one display": e => e.importFromClipboard("DP-2")
  }
  for (const [name, change] of Object.entries(changes)) {
    const world = createEngine({ mine: 30, other: 50 })
    world.engine.themeSkin = themeSkin
    world.clipboard = paste
    // Unsaved edits on the main skin and on DP-1, blur on two of three.
    world.act(e => e.selectSkin("mine"))
    world.act(e => e.updateField("blur", true))
    world.act(e => e.selectForScreen("DP-1", "frosted"))
    world.act(e => e.updateField("radius", 3, "DP-1"))
    world.act(e => e.selectForScreen("DP-2", "other"))
    const before = world.state()
    world.act(change)
    const after = world.state()
    assert.notEqual(after, before, name)
    for (let i = 0; i < 2; i++) {
      assert.equal(world.undo(), true, name)
      assert.equal(world.state(), before, name + ", undone")
      assert.equal(world.saved, before, name + ", undone and saved")
      assert.equal(world.redo(), true, name)
      assert.equal(world.state(), after, name + ", redone")
      assert.equal(world.saved, after, name + ", redone and saved")
    }
    assert.equal(world.redo(), false, name)
  }
})

test("Paste puts on what the clipboard holds, unless it can't be used or something else was picked meanwhile", () => {
  for (const exitFirst of [false, true]) {
    for (const display of ["", "DP-2"]) {
      const world = createEngine()
      const seen = (code, text, meanwhile) => {
        Object.assign(world, { exitFirst, clipboardCode: code, clipboard: text, notices: [] })
        world.act(e => { e.importFromClipboard(display); if (meanwhile) meanwhile(e) })
        return [world.height(display)].concat(...world.notices)
      }
      const before = world.height(display)
      assert.deepEqual(seen(4, paste), [before, "status.importFailed", ""], "not read to the end")
      assert.deepEqual(seen(3, ""), [before, "status.importTooLarge", ""], "a whole book")
      assert.deepEqual(seen(0, ""), [before, "status.importFailed", ""], "nothing")
      assert.deepEqual(seen(0, "hello"), [before, "status.importError", "Line 1: invalid TOML syntax"], "no skin")
      assert.deepEqual(seen(0, paste, e => e.updateField("height", 28, display)), [28], "changed while it was read")
      assert.deepEqual(seen(0, paste), [44, "status.imported", "Pasted"])
      assert.equal(world.height(display ? "DP-1" : "DP-2"), display ? before : 44)
    }
  }
})

test("a slider is one step however long it moves, and the next time another", () => {
  const world = createEngine()
  const drag = (field, values, pause, display) => values.forEach(value => world.act(e => e.updateField(field, value, display), pause))
  drag("height", [31, 32, 33, 34], 16)
  drag("height", [35, 36], 900)
  assert.equal(world.engine._undoLooks.length, 1)
  drag("height", [40], 1000)
  drag("radius", [9, 8, 7], 16)
  drag("radius", [6, 5], 16, "DP-1")
  assert.equal(world.engine._undoLooks.length, 4)
  world.undo()
  assert.equal(world.engine.committedSkinFor("DP-1").radius, 7)
  world.undo()
  assert.equal(world.height(""), 40)
  world.undo()
  assert.equal(world.height(""), 36)
  // Moving it on right after an undo starts over.
  drag("height", [37, 38], 16)
  world.undo()
  assert.equal(world.height(""), 36)
  world.undo()
  assert.equal(world.engine.hasCustomDraft, false)
  assert.equal(world.undo(), false)
})

test("all that one click changes is one step", () => {
  const world = createEngine()
  world.act(e => { e.updateField("border", "accent"); e.updateField("borderWidth", 3) })
  world.undo()
  assert.equal(world.engine.hasCustomDraft, false)
  assert.equal(world.undo(), false)
})

test("what changes nothing leaves nothing to undo or save, and redo alone", () => {
  const world = createEngine()
  const height = world.height("")
  world.act(e => e.updateField("height", height))
  world.act(e => e.updateField("height", height, "DP-1"))
  world.act(e => e.selectSkin("floating"))
  world.act(e => e.importText("no skin at all"))
  world.act(e => e.clearAllMonitorSkins())
  assert.equal(world.engine.hasCustomDraft, false)
  assert.equal(world.engine.hasMonitorAssignment("DP-1"), false)
  assert.equal(world.engine.canUndo(), false)
  world.act(e => e.selectSkin("liquid"))
  for (let i = 0; i < 60; i++) world.act(e => e.selectSkin("liquid"))
  world.undo()
  assert.equal(world.engine.activeSkinId, "floating")
  world.act(e => e.updateField("height", height))
  assert.equal(world.engine.canRedo(), true)
  // On Omarchy standard it does: any change goes back to the skin.
  world.act(e => e.setStandard(true))
  world.act(e => e.updateField("height", height))
  assert.equal(world.engine.standard, false)
  assert.equal(world.engine.hasCustomDraft, false)
  world.undo()
  assert.equal(world.engine.standard, true)
})

test("a new change ends redo, and 50 steps are kept", () => {
  const world = createEngine()
  for (let i = 0; i < 60; i++) world.act(e => e.updateField("sideMargin", i % 40))
  let steps = 0
  while (world.undo()) steps++
  assert.equal(steps, H.MAX_LOOKS)
  assert.equal(world.engine.committedSkin.sideMargin, 9)
  world.redo()
  world.act(e => e.selectSkin("liquid"))
  assert.equal(world.engine.canRedo(), false)
  assert.equal(world.redo(), false)
})

test("unsaved edits come back after another skin took their place, and still save in place", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.updateField("height", 40))
  for (const id of ["liquid", "crystal"]) world.act(e => e.selectSkin(id))
  world.undo()
  world.undo()
  assert.equal(world.height(""), 40)
  assert.equal(world.act(e => e.saveUserSkin("mine", false, "")).ok, true)
  assert.match(world.files["/skins/mine.toml"], /^height\s*= 40$/m)
  assert.equal(world.engine.hasCustomDraft, false)
})

test("going back past a save shows what the file held then", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.selectForScreen("DP-1", "mine"))
  world.act(e => e.selectForScreen("DP-1", "liquid"))
  world.act(e => e.updateField("height", 40))
  world.act(e => e.saveUserSkin("mine", false, ""))
  assert.equal(world.engine.hasCustomDraft, false)
  world.undo()
  assert.equal(world.height(""), 30)
  world.undo()
  assert.equal(world.height("DP-1"), 30)
  // Saving that again needs no second look: nobody else wrote the file.
  world.redo()
  assert.equal(world.act(e => e.saveUserSkin("mine", false, "")).ok, true)
  assert.match(world.files["/skins/mine.toml"], /^height\s*= 30$/m)
  world.redo()
  assert.equal(world.height(""), 40)
})

test("saving over a skin another display wears is a step, for that display", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectForScreen("DP-1", "mine"))
  world.act(e => e.updateField("height", 40))
  const answer = world.act(e => e.saveUserSkin("mine", false, ""))
  world.act(e => e.saveUserSkin("mine", true, "", answer.confirmHash, answer.confirmDest))
  assert.deepEqual([world.height(""), world.height("DP-1")], [40, 40])
  world.undo()
  assert.deepEqual([world.height(""), world.height("DP-1")], [40, 30])
})

test("pasted edits still ask before they overwrite a file, after undo and redo too", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.importText('[bar-skin]\nname = "mine"\nheight = 44\n'))
  world.undo()
  world.redo()
  const save = () => world.act(e => e.saveUserSkin("mine", false, ""))
  assert.equal(save().needsConfirm, true)
  // And again when they come back after a save.
  world.act(e => e.updateField("height", 45))
  const answer = save()
  world.act(e => e.saveUserSkin("mine", true, "", answer.confirmHash, answer.confirmDest))
  world.undo()
  assert.equal(world.height(""), 44)
  assert.equal(save().needsConfirm, true)
})

test("a deleted skin stays on as unsaved edits, and undo brings it back as those", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.selectForScreen("DP-1", "mine"))
  world.act(e => e.selectSkin("liquid"))
  const shown = world.shown()
  world.act(e => e.deleteUserSkin("mine"))
  assert.equal(world.shown(), shown, "nothing changes on any display")
  assert.equal(world.engine.hasDraftFor("DP-1"), true)
  world.undo()
  assert.equal(world.height(""), 30)
  assert.equal(world.engine.hasCustomDraft, true)
  assert.equal(world.height("DP-1"), 30)
})

test("a renamed skin is found under its new name", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.updateField("height", 40))
  world.act(e => e.selectSkin("liquid"))
  world.act(e => e.renameUserSkin("mine", "Yours"))
  world.undo()
  assert.equal(world.height(""), 40)
  world.act(e => e.saveUserSkin("Yours", false, ""))
  assert.match(world.files["/skins/yours.toml"], /^height\s*= 40$/m)
  world.undo()
  world.undo()
  world.act(e => e.selectSkin("liquid"))
  world.undo()
  assert.equal(world.engine.activeSkinId, "floating")
  world.act(e => e.selectSkin("yours"))
  assert.deepEqual(Object.keys(world.files), ["/skins/yours.toml"])
})

test("a skin file edited by hand counts as it is now", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.act(e => e.selectSkin("liquid"))
  world.files["/skins/mine.toml"] = world.files["/skins/mine.toml"].replace("30", "48")
  world.read()
  world.undo()
  assert.equal(world.height(""), 48)
  assert.equal(world.engine.hasCustomDraft, false)
})

test("a save still being written doesn't put its skin back on after undo", () => {
  const world = createEngine()
  world.act(e => e.updateField("height", 40))
  world.wait = []
  world.act(e => e.saveUserSkin("mine", false, ""))
  world.undo()
  world.act(() => world.wait.forEach(write => write()))
  assert.equal(world.engine.activeSkinId, "floating")
  assert.equal(world.engine.hasCustomDraft, false)
  assert.ok("/skins/mine.toml" in world.files)
})

test("the theme's skin is followed again after undo, whatever it is by then", () => {
  const world = createEngine({ mine: 30 })
  world.act(e => e.selectSkin("mine"))
  world.engine.themeSkin = themeSkin
  world.act(e => e.setFollowTheme(true))
  world.act(e => e.updateField("height", 40))
  world.engine.themeSkin = P.normalizeSkin({ height: 52 }, "theme-skin", "theme")
  world.undo()
  assert.equal(world.engine.usingThemeSkin, true)
  assert.equal(world.height(""), 52)
})

test("settings that come from outside start a new history", () => {
  const world = createEngine()
  world.act(e => e.selectSkin("liquid"))
  world.act(e => e.applyState(P.stateFromJson({ skin: "crystal" }, id => e.findSkinById(id))))
  assert.equal(world.engine.canUndo(), false)
  assert.equal(world.undo(), false)
})

test("undo says what the bar is back to, and on which display", () => {
  const world = createEngine()
  world.act(e => e.selectSkin("liquid"))
  world.act(e => e.selectForScreen("DP-2", "matrix"))
  world.act(e => e.selectForScreen("DP-2", "amiga"))
  world.undo()
  world.undo()
  world.undo()
  world.redo()
  world.redo()
  assert.deepEqual(world.notices.splice(0), [["status.undone", "DP-2 · Matrix"], ["status.undone", "DP-2 · Liquid"],
    ["status.undone", "Floating"], ["status.redone", "Liquid"], ["status.redone", "DP-2 · Matrix"]])

  // Two displays at once, while the main skin stays.
  world.act(e => e.selectForScreen("DP-1", "crystal"))
  world.act(e => e.clearAllMonitorSkins())
  world.undo()
  world.redo()
  assert.deepEqual(world.notices, [["status.undone", "DP-1 · Crystal, DP-2 · Matrix"], ["status.redone", "DP-1 · Liquid, DP-2 · Liquid"]])
})

test("any mix of changes, saves, renames and deletions is undone and redone in order", () => {
  let seed = 7
  const pick = list => list[(seed = (seed * 48271) % 2147483647) % list.length]
  const display = () => pick(["", ...DISPLAYS])
  const withoutRepeats = list => list.filter((item, i) => item !== list[i - 1])
  let steps = 0
  for (let round = 0; round < 300; round++) {
    const world = createEngine({ one: 30, two: 50 })
    world.engine.themeSkin = themeSkin
    const own = () => world.engine.userSkins.map(skin => skin.id)
    let names = 0
    const changes = [
      e => e.selectSkin(pick(["liquid", "tokyo-night", "frosted", "standard", "theme", ...own()])),
      e => e.selectForScreen(pick(DISPLAYS), pick(["", "liquid", "matrix", "theme", ...own()])),
      e => e.setFollowTheme(pick([true, false])),
      e => e.updateField("height", pick([24, 34, 44, 54]), display()),
      e => e.updateField("art", pick(["none", "matrix"]), display()),
      e => e.setBlur(pick([true, false]), display()),
      e => e.resetTarget(display()),
      e => e.clearAllMonitorSkins(),
      e => {
        const target = display()
        if (!e.hasDraftFor(target)) return
        const name = pick([...own(), "new " + names++])
        const answer = e.saveUserSkin(name, false, target)
        if (answer.needsConfirm) e.saveUserSkin(name, true, target, answer.confirmHash, answer.confirmDest)
      },
      e => { if (own().length) e.renameUserSkin(pick(own()), "renamed " + names++) },
      e => { if (own().length) e.deleteUserSkin(pick(own())) }
    ]
    const seen = [world.shown()]
    for (let i = 0; i < 25; i++) {
      world.act(pick(changes))
      seen.push(world.shown())
    }
    const back = [world.shown()]
    while (world.undo()) back.push(world.shown())
    assert.ok(isDeepStrictEqual(withoutRepeats(back), withoutRepeats([...seen].reverse())), "round " + round)
    const forward = [world.shown()]
    while (world.redo()) forward.push(world.shown())
    assert.ok(isDeepStrictEqual(withoutRepeats(forward), withoutRepeats(seen)), "round " + round + ", redone")
    steps += back.length
  }
  assert.ok(steps > 3000)
})
