// Omarchy's Glassy with a blurred skin, and the background from before after
// it. Omarchy's command and the shell each write all of shell.json, so the two
// must never overlap, however fast skins are picked and however slow the disk.
// Run: node tests/background.test.js
"use strict"
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const vm = require("node:vm")
const { spawnSync } = require("node:child_process")
const { isDeepStrictEqual } = require("node:util")
const { test } = require("node:test")
const H = require("../SkinHistory.js")
const O = require("../OmarchyFiles.js")
const P = require("../SkinParser.js")
const qmlTypes = require("./qml-types.js")

const engineQml = fs.readFileSync(path.join(__dirname, "..", "SkinEngine.qml"), "utf8")
const METHODS = ["currentOmarchyBackground", "_wantsGlassy", "_ownGlassy", "_setOwnGlassy", "syncBlur", "_changeBackground", "_askForBackground",
  "_checkBackground", "_backgroundDone", "stateJson", "persistState", "applyState", "applyConfigBlock"]
const skins = P.builtinSkins()
const isBlurred = id => skins.find(skin => skin.id === id).blur
const copy = config => JSON.parse(JSON.stringify(config))
// Omarchy's own changes sort the keys (jq -S).
const sorted = value => !value || typeof value !== "object" ? value : Array.isArray(value) ? value.map(sorted)
  : Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]))

// Barcraft's engine with the functions from SkinEngine.qml and `world` around it.
function createEngine(world) {
  const context = vm.createContext(Object.defineProperties({
    SkinParser: P, SkinHistory: H, OmarchyFiles: O, console, Qt: { callLater() {} },
    isPrimary: true, settled: true, stateLoaded: true,
    userShellJsonPath: "/shell.json",
    activeSkinId: "floating", followTheme: false, standard: false, studioButtonPlaced: true,
    preBlurBackground: "", presetsVersion: P.PRESETS_VERSION, prefs: P.normalizePrefs({}),
    hasCustomDraft: false, customSkin: null, draftBaseHash: "",
    monitorSkins: {}, monitorDrafts: {}, monitorDraftBaseHashes: {},
    revision: 0, _tokenEpoch: 0, _undoLooks: [], _look: () => ({ targets: {} }),
    _backgroundPending: "", _backgroundBefore: "", _backgroundChecks: 0, _lastConfigJson: "", _savedJson: "",
    findSkinById: id => skins.find(skin => skin.id === id) || null
  }, Object.assign({
    committedBlur: { get() { return isBlurred(this.activeSkinId) } },
    configBlock: { get() { return this.barConfig.barcraft || null } }
  }, Object.getOwnPropertyDescriptors(world))))
  qmlTypes(context, "SkinEngine.qml")
  for (const name of METHODS) {
    const body = engineQml.match(new RegExp("^  (function " + name + "\\([^\\n]*\\) \\{(?:[^\\n]*\\}$|[\\s\\S]*?^  \\}))", "m"))
    assert.ok(body, name + " must exist in SkinEngine.qml")
    vm.runInContext(body[1], context)
  }
  // As in QML, an id is in scope by its name but is no member of the engine.
  vm.runInContext(`var engine = new Proxy(this, {
    get: (item, name) => /^(persistDebounce|backgroundTimer)$/.test(name) ? undefined : item[name],
    set: (item, name, value) => { item[name] = value; return true }
  })`, context)
  return context
}

// ---------------------------------------------------------------------------
// One change after the other, each answered at once, or once `answer` is called

function answering() {
  const world = {
    config: { bar: { background: "none", barcraft: { skin: "floating" } } },
    code: 0, calls: [], saves: 0, wait: false, answer: null, written() {},
    // The Studio's switch for a Glassy the user picked, and undo.
    own(on) { world.engine._setOwnGlassy(on); world.engine.persistState(); world.engine.syncBlur() },
    // What a bar that starts now makes of shell.json.
    restarted() {
      const next = answering()
      next.config = copy(world.config)
      next.engine.applyConfigBlock()
      next.engine.syncBlur()
      return next.state()
    },
    pick(id) { world.engine.activeSkinId = id; world.engine.persistState(); world.engine.syncBlur() },
    // shell.json edited by something else.
    edit(changes) { world.config = { bar: Object.assign({}, world.config.bar, changes) }; world.engine.applyConfigBlock() },
    // The background now, the one to return to, and the one saved for that.
    state: () => [world.config.bar.background, world.engine.preBlurBackground, world.config.bar.barcraft.preBlurBackground || ""]
  }
  world.engine = createEngine({
    get barConfig() { return world.config.bar },
    persistDebounce: { stop() {}, restart() {} },
    backgroundTimer: { restart() { world.engine._checkBackground() } },
    shellApi: { mutateShellConfig(change) { world.saves++; const next = copy(world.config); change(next); world.config = copy(next) } },
    runCommand(argv, done) {
      const [saved, background] = argv.slice(-2)
      assert.deepEqual(Array.from(argv), O.backgroundCommand("/shell.json", saved, background))
      // It waits for a save only when shell.json is going to hold exactly that,
      // and the background to return to is part of it.
      if (saved) assert.deepEqual(JSON.parse(saved), world.config.bar.barcraft)
      if (background === "glassy" && !world.engine._glassyBack) assert.equal(world.config.bar.barcraft.preBlurBackground, world.config.bar.background)
      world.calls.push(background)
      world.answer = () => {
        if (world.code === 0) world.config = { bar: Object.assign({}, world.config.bar, { background }) }
        world.written()
        done(world.code)
      }
      if (!world.wait) world.answer()
    }
  })
  return world
}

test("a blurred skin turns on Glassy, and the background from before returns after it", () => {
  for (const before of ["none", "opaque"]) {
    const world = answering()
    world.config.bar.background = before
    world.pick("capsule")
    assert.deepEqual(world.calls, [], "a plain skin leaves the background alone")
    world.pick("frosted")
    assert.deepEqual(world.state(), ["glassy", before, before])
    world.pick("capsule")
    assert.deepEqual(world.state(), [before, "", ""])
    // The Studio's blur switch, which saves a moment later by itself.
    world.engine.activeSkinId = "frosted"
    world.engine.syncBlur()
    assert.deepEqual(world.state(), ["glassy", before, before])
    // Straight to Omarchy standard.
    world.engine.standard = true
    world.engine.syncBlur()
    assert.deepEqual(world.state(), [before, "", ""])
    assert.deepEqual(world.calls, ["glassy", before, "glassy", before])
  }
})

test("a blurred skin written into shell.json by hand turns on Glassy too", () => {
  const world = answering()
  world.pick("capsule")
  world.edit({ barcraft: { skin: "frosted", preBlurBackground: "none", note: "mine" } })
  assert.equal(world.engine.activeSkinId, "frosted")
  world.engine.syncBlur()
  assert.deepEqual(world.state(), ["glassy", "none", "none"])
})

test("a Glassy the user picked is never changed", () => {
  const world = answering()
  world.pick("frosted")
  world.pick("capsule")
  world.edit({ background: "glassy" })
  const calls = world.calls.length
  for (const id of ["frosted", "capsule"]) {
    world.pick(id)
    assert.deepEqual(world.state(), ["glassy", "", ""])
  }
  world.engine.standard = true
  world.engine.syncBlur()
  assert.deepEqual(world.state(), ["glassy", "", ""])
  assert.equal(world.calls.length, calls)
})

test("a change that keeps failing is given up after three tries, forgets nothing, and comes with the next skin", () => {
  const world = answering()
  world.code = 1
  world.pick("frosted")
  assert.deepEqual(world.state(), ["none", "none", "none"])
  assert.deepEqual(world.calls, ["glassy", "glassy", "glassy"])
  world.pick("capsule")
  assert.deepEqual(world.state(), ["none", "", ""])
  assert.equal(world.calls.length, 3)

  world.code = 0
  world.pick("frosted")
  world.code = 1
  world.pick("capsule")
  assert.deepEqual(world.state(), ["glassy", "none", "none"])
  world.code = 0
  world.pick("floating")
  assert.deepEqual(world.state(), ["none", "", ""])

  // Failed while a plain skin was picked: nothing is left to undo later.
  world.wait = true
  world.pick("frosted")
  world.pick("capsule")
  world.code = 1
  for (let tries = 0; tries < 3; tries++) world.answer()
  assert.deepEqual(world.state(), ["none", "", ""])
})

test("a Glassy that undo brings back is the user's, whatever goes wrong on the way", () => {
  for (const worn of ["capsule", "frosted"]) {
    const world = answering()
    const fail = () => { world.code = 1; for (let tries = 0; tries < 3; tries++) world.answer(); world.code = 0 }
    world.pick(worn)
    world.edit({ background: "glassy", barcraft: { skin: worn } })
    assert.deepEqual(world.state(), ["glassy", "", ""])
    world.wait = true

    // Undone before Omarchy is through, which then can't turn it off.
    world.engine.activeSkinId = "capsule"
    world.own(false)
    world.engine.activeSkinId = worn
    world.own(true)
    fail()
    assert.deepEqual(world.state(), ["glassy", "", ""])

    // It is the user's as soon as Omarchy has turned it on, also for a bar that
    // starts just then.
    world.engine.activeSkinId = "capsule"
    world.own(false)
    world.answer()
    assert.deepEqual(world.state(), ["none", "", ""])
    world.engine.activeSkinId = worn
    world.own(true)
    world.written = () => assert.deepEqual(world.restarted(), ["glassy", "", ""])
    world.answer()
    world.written = () => {}
    assert.deepEqual(world.state(), ["glassy", "", ""])
    world.pick("floating")
    assert.deepEqual([world.state(), world.engine._undoLooks.length], [["glassy", "", ""], 0])

    // Then the user turns it off in Omarchy, and it stays off.
    world.edit({ background: "none" })
    world.pick("capsule")
    assert.deepEqual(world.state(), ["none", "", ""])
    world.edit({ background: "glassy" })

    // It can't be turned on: undo keeps the step.
    world.own(false)
    world.answer()
    world.own(true)
    fail()
    assert.deepEqual([world.state(), world.engine._ownGlassy()], [["none", "", ""], false])
    assert.deepEqual(Array.from(world.engine._undoLooks, look => look.glassy), [true])
  }
})

test("nothing changes before the settings are loaded, or from an engine that isn't the bar's", () => {
  for (const off of ["settled", "isPrimary"]) {
    const world = answering()
    world.engine[off] = false
    world.engine.activeSkinId = "frosted"
    world.engine.syncBlur()
    assert.deepEqual([world.calls.length, world.saves], [0, 0])
  }
})

// ---------------------------------------------------------------------------
// Skins picked while the others are still at work

// Runs `picks` ([skin, ms after the one before]) with everything taking as long
// as `ms` says, and returns what is left once all is quiet. Shortly after the
// last pick the menu entries are turned on. `options.other` is when another
// plugin saves, and `options.failures` how many of Omarchy's commands fail.
function simulate(ms, picks, options) {
  let { other, failures = 0 } = options || {}
  const queue = []
  let now = 0
  let order = 0
  const after = (delay, run) => queue.push({ time: now + delay, order: order++, run })
  // The display that got its own skin first comes first here, but not in what
  // Omarchy writes.
  let disk = JSON.stringify({ bar: { background: "none", barcraft: { skin: "floating", monitors: { "DP-2": "islands", "DP-1": "capsule" } } } })
  let memory = JSON.parse(disk)
  let blur = false

  // The shell's shell.json, as Quickshell's FileView handles it: a save drops a
  // read under way, a read is skipped while a save is, and one save waits for
  // the other. Every change on disk is read again.
  const file = {
    live: null, text: disk,
    changed(text) { disk = text; after(1, file.reload) },
    reload() {
      if (file.live) return
      const read = file.live = {}
      after(ms.read / 2, () => { read.text = disk })
      after(ms.read, () => {
        if (file.live !== read) return
        file.live = null
        file.text = read.text
        show(JSON.parse(read.text))
      })
    },
    finish(save) {
      if (file.live !== save) return
      file.live = null
      file.text = save.saving
      file.changed(save.saving)
    },
    save(text) {
      if (text === (file.live && file.live.saving || file.text)) return
      if (file.live && file.live.saving) file.finish(file.live)
      const save = file.live = { saving: text }
      after(ms.save, () => file.finish(save))
    }
  }
  function show(config) {
    // The bar has the blur follow a background it didn't ask for (Bar.qml).
    if (config.bar.background !== memory.bar.background && !engine._backgroundPending) after(ms.start, followBackground)
    memory = config
    after(0, () => engine.applyConfigBlock())
  }
  const followBackground = () => { blur = JSON.parse(disk).bar.background === "glassy" }

  function mutateShellConfig(change) {
    const next = copy(memory)
    change(next)
    show(next)
    file.save(JSON.stringify(next))
  }

  const engine = createEngine({
    get barConfig() { return memory.bar },
    persistDebounce: { stop() {}, restart() {} },
    backgroundTimer: { restart() { after(50, () => engine._checkBackground()) } },
    shellApi: { mutateShellConfig },
    // BACKGROUND_SCRIPT, then omarchy-bar.
    runCommand(argv, done) {
      const [saved, background] = argv.slice(-2)
      let tries = 0
      const wait = () => {
        if (saved && tries++ < 20 && !isDeepStrictEqual(JSON.parse(disk).bar.barcraft, JSON.parse(saved))) after(50, wait)
        else after(ms.start, change)
      }
      const write = (to, next) => {
        const config = JSON.parse(disk)
        config.bar.background = to
        after(ms.change, () => {
          file.changed(JSON.stringify(sorted(config)))
          after(5, file.reload)
          after(10, next)
        })
      }
      const change = () => {
        const before = JSON.parse(disk).bar.background
        write(background, () => {
          // A command that can't change the blur puts the old background back.
          if (failures-- > 0) return write(before, () => after(20, () => done(1)))
          followBackground()
          after(20, () => done(0))
        })
      }
      after(ms.start, wait)
    }
  })

  // Taking the settings from shell.json is for changes made there by someone
  // else. It ends the undo history.
  let taken = 0
  engine.applyConfigBlock()
  const applyState = engine.applyState
  engine.applyState = state => { taken++; applyState(state) }

  let time = 0
  for (const [id, gap] of picks) {
    after(time += gap, () => { engine.activeSkinId = id; engine.persistState() })
  }
  after(time + 45, () => { engine.prefs = P.normalizePrefs({ omarchyMenu: true }); engine.persistState() })
  if (other !== undefined) after(other, () => mutateShellConfig(config => { config.other = true }))
  let wasBlurred = false
  while (queue.length > 0) {
    queue.sort((a, b) => a.time - b.time || a.order - b.order)
    const next = queue.shift()
    now = next.time
    assert.ok(now < 60000, "never comes to rest")
    next.run()
    if (engine.committedBlur !== wasBlurred) after(0, () => engine.syncBlur())
    wasBlurred = engine.committedBlur
  }
  const bar = JSON.parse(disk).bar
  assert.deepEqual(memory.bar, bar)
  return {
    worn: engine.activeSkinId, saved: bar.barcraft.skin, menu: bar.barcraft.omarchyMenu,
    background: bar.background, before: bar.barcraft.preBlurBackground || "", blur, taken
  }
}

function asked(id) {
  const blur = isBlurred(id)
  return { worn: id, saved: id, menu: true, background: blur ? "glassy" : "none", before: blur ? "none" : "", blur, taken: 0 }
}

test("skins picked in any rhythm, on a disk of any speed, end up as the last one asks", () => {
  const orders = [["frosted", "capsule"], ["frosted", "capsule", "frosted"], ["frosted", "liquid", "capsule", "floating"]]
  for (const save of [0.3, 2, 40, 150]) for (const start of [5, 30]) for (const change of [5, 25, 200]) for (const read of [0.5, 10, 80]) {
    for (const order of orders) for (const gap of [0, 5, 15, 30, 50, 75, 100, 130, 180, 260, 400]) {
      const ms = { save, start, change, read }
      assert.deepEqual(simulate(ms, order.map((id, i) => [id, i ? gap : 0])), asked(order[order.length - 1]),
        order.join(", ") + ", " + gap + " ms apart, " + JSON.stringify(ms))
    }
  }
})

test("another plugin that saves shell.json at the same moment doesn't undo the background", () => {
  for (const save of [0.3, 2, 40]) for (const read of [0.5, 10]) for (let other = 0; other < 400; other += 5) {
    const ms = { save, start: 15, change: 25, read }
    for (const picks of [[["frosted", 0]], [["frosted", 0], ["capsule", 120]]]) {
      assert.deepEqual(simulate(ms, picks, { other }), asked(picks[picks.length - 1][0]),
        picks.join(" ") + ", another save after " + other + " ms, " + JSON.stringify(ms))
    }
  }
})

test("Omarchy's command may fail twice in a row", () => {
  for (const save of [0.3, 2, 40]) for (const read of [0.5, 10, 40, 80]) for (const failures of [1, 2]) for (let gap = 0; gap < 500; gap += 25) {
    const ms = { save, start: 15, change: 25, read }
    for (const order of [["frosted"], ["frosted", "capsule"], ["frosted", "capsule", "frosted"]]) {
      assert.deepEqual(simulate(ms, order.map((id, i) => [id, i ? gap : 0]), { failures }), asked(order[order.length - 1]),
        order.join(", ") + ", " + gap + " ms apart, " + failures + " failures, " + JSON.stringify(ms))
    }
  }
})

// ---------------------------------------------------------------------------
// The command itself

function shell(t, config, options) {
  const o = options || {}
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-background-test-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, "shell.json")
  const log = path.join(root, "log")
  const command = (name, body) => fs.writeFileSync(path.join(root, name), "#!/bin/sh\n" + body, { mode: 0o755 })
  // Waiting takes no time here. LATER is what the shell saves during the third wait.
  command("sleep", "echo sleep >> \"$LOG\"\n[ \"$(grep -c sleep \"$LOG\")\" = 3 ] && [ -f \"$LATER\" ] && cp \"$LATER\" \"$CONFIG\"\nexit 0\n")
  command("omarchy-bar", "printf '%s\\n' \"$*, $(jq -c .bar.barcraft \"$CONFIG\" 2>/dev/null)\" >> \"$LOG\"\nexit " + (o.code || 0) + "\n")
  if (config !== null) fs.writeFileSync(file, config)
  if (o.later) fs.writeFileSync(path.join(root, "later"), o.later)
  const argv = O.backgroundCommand(file, o.saved, "glassy")
  const run = spawnSync(argv[0], argv.slice(1), {
    encoding: "utf8",
    env: Object.assign({}, process.env, { PATH: root + ":" + process.env.PATH, CONFIG: file, LOG: log, LATER: path.join(root, "later") })
  })
  assert.equal(run.stderr, "")
  const lines = fs.readFileSync(log, "utf8").trim().split("\n")
  return { code: run.status, waits: lines.filter(line => line === "sleep").length, ran: lines.filter(line => line !== "sleep") }
}

test("Omarchy's command starts once shell.json holds Barcraft's last save", t => {
  const state = { skin: "frosted", preBlurBackground: "none", draft: { name: "it's 100% $HOME \\ \"ü\" 󰍜", height: 34.5 } }
  const config = barcraft => JSON.stringify({ version: 1, bar: { barcraft } }, null, 2)
  const saved = JSON.stringify(state)
  // Omarchy's own changes sort the keys.
  const sorted = config({ draft: { height: 34.5, name: state.draft.name }, preBlurBackground: "none", skin: "frosted" })
  const ran = ["background glassy, " + saved]

  assert.deepEqual(shell(t, config(state), { saved }), { code: 0, waits: 0, ran })
  assert.deepEqual(shell(t, sorted, { saved }).waits, 0)
  assert.deepEqual(shell(t, config({ skin: "capsule" }), { saved, later: config(state) }), { code: 0, waits: 3, ran })
  // A first save, into a file that has no settings yet or isn't there.
  assert.equal(shell(t, "{}", { saved, later: config(state) }).waits, 3)
  assert.equal(shell(t, null, { saved, later: config(state) }).waits, 3)
})

test("a save that never arrives holds Omarchy's command up for a second at most", t => {
  const saved = JSON.stringify({ skin: "frosted" })
  for (const config of ["{ \"bar\": { \"barcraft\": { \"skin\": \"capsule\" } } }", "{ broken", ""]) {
    const result = shell(t, config, { saved })
    assert.deepEqual([result.waits, result.ran.length], [20, 1])
  }
  // Nothing of Barcraft's to wait for, or too much for an argument.
  for (const none of ["", JSON.stringify({ skin: "x".repeat(40000) })]) {
    const result = shell(t, "{}", { saved: none })
    assert.deepEqual([result.waits, result.ran.length], [0, 1])
  }
})

test("Barcraft hears when Omarchy's command fails", t => {
  assert.equal(shell(t, "{}", { saved: "", code: 3 }).code, 3)
})
