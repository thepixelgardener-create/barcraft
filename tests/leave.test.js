// What Barcraft puts back when its bar goes: Omarchy's look for another bar, and
// shell.json when Omarchy's defaults replaced it. Runs the exact command
// BarcraftIntegrations.qml starts, against a temporary config folder and
// stand-ins for the Omarchy commands it calls.
// Run: node tests/leave.test.js
"use strict"
const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")
const { test } = require("node:test")
const O = require("../OmarchyFiles.js")

const ID = "thepixelgardener.barcraft"
const md5 = text => crypto.createHash("md5").update(String(text), "utf8").digest("hex")
const MENU = [
  ["appearance.top-bar.barcraft", { icon: "x", label: "Barcraft" }],
  ["appearance.top-bar.barcraft.studio", { icon: "x", label: "Studio", action: "omarchy-shell shell toggle " + ID }]
]
// What Omarchy ships as shell.json, and what the shell makes of it: its own
// layout of the text, and the cities the world clock starts with.
const DEFAULTS = {
  version: 1,
  idle: { screensaver: 150, lock: 300 },
  bar: {
    position: "top",
    background: "none",
    layout: { left: [{ id: "omarchy.menu" }], center: [{ id: "omarchy.clock", format: "HH:mm" }, { id: "omarchy.elsewhen" }], right: ["omarchy.tray"] }
  },
  dock: { pinned: ["folio"] },
  plugins: []
}
const copy = value => JSON.parse(JSON.stringify(value))
const spawned = command => spawnSync(command[0], command.slice(1), { encoding: "utf8" })
function replacement(edit) {
  const config = copy(DEFAULTS)
  config.bar.layout.center[1].cities = [{ label: "Zürich", id: "Europe/Zurich" }]
  if (edit) edit(config)
  return JSON.stringify(config, null, 2) + "\n"
}

// A config folder as Barcraft leaves it with a blurred skin, bigger icons, its
// menu entries and the update hook, on top of the user's own lines.
function setup(t, options) {
  const o = options || {}
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-leave-test-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = name => path.join(root, name)
  const bin = file("bin")
  fs.mkdirSync(bin)
  const command = (name, body) => fs.writeFileSync(path.join(bin, name), "#!/bin/sh\n" + body, { mode: 0o755 })
  const edit = "jq \"$@\" \"$CONFIG\" > \"$CONFIG.new\" && mv \"$CONFIG.new\" \"$CONFIG\"\n"
  command("omarchy-bar", "echo \"omarchy-bar $*\" >> \"$LOG\"\n[ \"$1\" = background ] || exit 1\nset -- --arg to \"$2\" '.bar.background = $to'\n" + edit)
  fs.writeFileSync(path.join(bin, "omarchy-shell-config"), "commit() { echo \"commit $1\" >> \"$LOG\"; set -- \"$1\"; " + edit.trim() + "; }\n")
  command("omarchy-shell", "echo \"omarchy-shell $*\" >> \"$LOG\"\n")
  command("logger", "echo \"logger $*\" >> \"$LOG\"\n")
  for (const [name, body] of Object.entries(o.commands || {})) command(name, body)
  // Waiting takes no time here. steps/3 is what happens during the third wait.
  const steps = file("steps")
  fs.mkdirSync(steps)
  command("sleep", "echo sleep >> \"$LOG\"\nstep=$STEPS/$(grep -c '^sleep$' \"$LOG\")\n[ ! -e \"$step\" ] || . \"$step\"\n")

  const userToml = o.toml === undefined ? "[launcher]\nwidth = 3\n" : o.toml
  const userMenu = o.menu === undefined ? "// mine\n{\n  \"tools\": { \"label\": \"it's 100% $HOME \\\\ ü 󰍜\" },\n}\n" : o.menu
  const hook = O.updateHookScript("/plugins/" + ID, "Omarchy's bar changed", md5)
  const config = {
    bar: Object.assign({ background: "glassy", barcraft: { skin: "frosted", preBlurBackground: "none" }, layout: { left: [] } }, o.bar),
    idle: { lock: 300 }
  }
  const files = {
    icons: { path: file("shell.toml"), text: O.applyBarIconOverrides(userToml, 1.3) },
    menu: { path: file("omarchy-menu.jsonc"), text: O.menuEdit(userMenu, MENU) },
    hook: { path: file("barcraft-sync"), text: o.hook === undefined ? hook : o.hook }
  }
  for (const f of Object.values(files)) fs.writeFileSync(f.path, f.text)
  const configPath = file("shell.json")
  fs.writeFileSync(configPath, o.rawConfig === undefined ? JSON.stringify(config, null, 2) + "\n" : o.rawConfig)
  const read = p => fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null
  const omarchy = file("omarchy")
  fs.mkdirSync(path.join(omarchy, "config", "omarchy"), { recursive: true })
  fs.writeFileSync(path.join(omarchy, "config", "omarchy", "shell.json"), JSON.stringify(DEFAULTS))
  const plugin = { id: ID, folder: file("plugin") }
  fs.mkdirSync(plugin.folder)
  fs.mkdirSync(file("run"))
  let prepared = 0

  return {
    files, configPath, userToml, userMenu, plugin, read,
    config: () => JSON.parse(read(configPath)),
    log: () => (read(file("log")) || "").split("\n").filter(Boolean),
    calls() { return this.log().filter(line => line !== "sleep") },
    // What happens at a wait. Another program saves shell.json the way the shell
    // and most do, as a new file in its place, or into the file that is there.
    at(wait, script) { fs.appendFileSync(path.join(steps, String(wait)), script + "\n") },
    prepare(text, mode) {
      const name = file("prepared-" + ++prepared)
      fs.writeFileSync(name, text)
      if (mode) fs.chmodSync(name, mode)
      return name
    },
    replaceAt(wait, text, mode) { this.at(wait, "mv '" + this.prepare(text, mode) + "' \"$CONFIG\"") },
    saveInPlaceAt(wait, text) { this.at(wait, "cat '" + this.prepare(text) + "' > \"$CONFIG\"") },
    // The bar goes again: the script for that runs from start to end.
    leaveAt(wait, leaving) {
      const env = Object.assign({ LOG: file("log-2"), STEPS: file("steps-2") }, leaving.environment)
      const [name, ...args] = leaving.command
      this.at(wait, "node '" + this.prepare(`require("node:child_process").spawnSync(${JSON.stringify(name)}, ${JSON.stringify(args)},
        { env: Object.assign({}, process.env, ${JSON.stringify(env)}) })`) + "'")
    },
    // What the bar knows of its settings: which file they are in, who may use it,
    // and its text.
    known(text) {
      const [file, ...perm] = spawned(O.readCommand(configPath)).stdout.split("\n\n")[0].split("\n")
      return { file, perm: perm.join("\n"), text }
    },
    // `now` is what shell.json holds when the bar goes, null for no file, and
    // `last` what the bar knew, by default nothing.
    command(before, now, last) {
      const keep = O.settingsToKeep(now === undefined ? read(configPath) : now, last || null, ID)
      return O.leaveCommand({ path: configPath, keep }, plugin, before === undefined ? "none" : before, files, md5, [])
    },
    run(leaving) {
      const r = spawnSync(leaving.command[0], leaving.command.slice(1), {
        encoding: "utf8",
        env: Object.assign({}, process.env, {
          PATH: bin + ":" + process.env.PATH, CONFIG: configPath, LOG: file("log"), STEPS: steps,
          OMARCHY_PATH: omarchy, XDG_RUNTIME_DIR: file("run")
        }, leaving.environment)
      })
      assert.equal(r.stderr, "")
      return r.status
    },
    leftovers: () => fs.readdirSync(root).filter(name => name.startsWith(".barcraft"))
  }
}

const untouched = env => {
  for (const f of Object.values(env.files)) assert.equal(env.read(f.path), f.text)
  assert.deepEqual(env.calls(), [])
}

test("another bar gets Omarchy's look back, and every line of the user's stays", t => {
  const env = setup(t)
  env.run(env.command())
  assert.equal(env.config().bar.background, "none")
  assert.equal(env.read(env.files.icons.path), env.userToml)
  assert.equal(env.read(env.files.menu.path), env.userMenu)
  assert.equal(env.read(env.files.hook.path), null)
  assert.deepEqual(env.leftovers(), [])
  // The skin, and everything that isn't Barcraft's, is kept.
  assert.deepEqual(env.config().bar.barcraft, { skin: "frosted" })
  assert.deepEqual(env.config().idle, { lock: 300 })
})

test("a shell that restarts or reloads its config with Barcraft as its bar changes nothing", t => {
  const env = setup(t, { bar: { id: ID } })
  assert.equal(env.run(env.command()), 0)
  untouched(env)
  assert.equal(env.config().bar.background, "glassy")
})

test("an uninstall is waited for: shell.json names Barcraft a moment longer", t => {
  const env = setup(t, { bar: { id: ID } })
  const config = env.config()
  delete config.bar.id
  env.replaceAt(3, JSON.stringify(config))
  env.run(env.command())
  assert.equal(env.config().bar.background, "none")
  assert.equal(env.read(env.files.icons.path), env.userToml)
  assert.equal(env.read(env.files.hook.path), null)
})

test("a shell.json that is empty or broken is no other bar", t => {
  for (const rawConfig of ["", "{ \"bar\": { \"id\": \"x\"", "[]", "{ \"bar\": 3 }"]) {
    const env = setup(t, { rawConfig })
    assert.equal(env.run(env.command()), 0)
    untouched(env)
    assert.equal(env.read(env.configPath), rawConfig)
  }
})

test("an empty bar id means Omarchy's own bar", t => {
  const env = setup(t, { bar: { id: "" } })
  env.run(env.command())
  assert.equal(env.config().bar.background, "none")
})

test("a background the user changed since is left alone", t => {
  const env = setup(t, { bar: { background: "opaque" } })
  env.run(env.command())
  assert.equal(env.config().bar.background, "opaque")
  assert.deepEqual(env.calls(), [])
  assert.equal(env.read(env.files.icons.path), env.userToml)
})

test("a Glassy that was the user's before Barcraft stays", t => {
  const env = setup(t)
  env.run(env.command(""))
  assert.equal(env.config().bar.background, "glassy")
  assert.deepEqual(env.calls(), [])
})

test("a Glassy the user picks while a clean-up waits stays", t => {
  // The bar was built anew with a blurred skin on. Then a plain skin, Glassy,
  // and another bar, all within the wait.
  const env = setup(t, { bar: { id: ID } })
  const config = env.config()
  config.bar.id = "someone.else"
  config.bar.barcraft = { skin: "floating" }
  env.replaceAt(3, JSON.stringify(config))
  env.run(env.command())
  assert.equal(env.config().bar.background, "glassy")
  assert.deepEqual(env.calls(), [])
  assert.equal(env.read(env.files.icons.path), env.userToml)
})

test("a file saved in the meantime keeps that save", t => {
  const env = setup(t)
  const leaving = env.command()
  const theirs = env.files.icons.text + "# just now\n"
  fs.writeFileSync(env.files.icons.path, theirs)
  env.run(leaving)
  assert.equal(env.read(env.files.icons.path), theirs)
  assert.equal(env.read(env.files.menu.path), env.userMenu)
  assert.deepEqual(env.leftovers(), [])
})

test("files that held nothing but Barcraft's lines go, rather than staying empty", t => {
  const env = setup(t, { toml: "", menu: "" })
  env.run(env.command())
  assert.equal(env.read(env.files.icons.path), null)
  assert.equal(env.read(env.files.menu.path), null)
})

test("an update hook the user edited stays", t => {
  const env = setup(t, { hook: "#!/bin/bash\necho mine\n" })
  env.run(env.command())
  assert.equal(env.read(env.files.hook.path), "#!/bin/bash\necho mine\n")
})

test("with nothing to put back or to keep, it is over at once", t => {
  const env = setup(t)
  const before = env.read(env.configPath)
  const files = {
    icons: { path: env.files.icons.path, text: "[bar]\nicon-size = 14\n" },
    menu: { path: env.files.menu.path, text: "{\n}\n" },
    hook: { path: env.files.hook.path, text: "" }
  }
  // But it does run: one from a moment ago may still wait, and ends then.
  env.run(O.leaveCommand({ path: env.configPath, keep: { file: "", perm: "", text: "" } }, env.plugin, "glassy", files, md5, []))
  assert.deepEqual(env.log(), [])
  assert.equal(env.read(env.configPath), before)
  for (const f of Object.values(env.files)) assert.equal(env.read(f.path), f.text)
})

test("a file too long for an environment entry is left as it is", t => {
  const env = setup(t, { toml: "[launcher]\n# " + "ü".repeat(40000) + "\n" })
  env.run(env.command())
  assert.equal(env.read(env.files.icons.path), env.files.icons.text)
  assert.equal(env.read(env.files.menu.path), env.userMenu)
})

// ---------------------------------------------------------------------------
// Omarchy's defaults in place of the user's settings

const PUT_BACK = ["omarchy-shell shell reloadConfig", "logger -t barcraft Omarchy's defaults had replaced"]

function assertPutBack(env, text, times, name) {
  assert.equal(env.read(env.configPath), text, name)
  for (const f of Object.values(env.files)) assert.equal(env.read(f.path), f.text, name)
  const calls = env.calls()
  assert.equal(calls.length, 2 * (times || 1), [name].concat(calls).join("\n"))
  calls.forEach((call, i) => assert.ok(call.startsWith(PUT_BACK[i % 2]), call))
  assert.deepEqual(env.leftovers(), [])
}

test("settings that Omarchy's defaults replaced come back, to the letter", t => {
  const env = setup(t, { bar: { id: ID, odd: "it's 100% $HOME \\ `x` \"ü\" 󰍜" } })
  const before = env.read(env.configPath)
  env.replaceAt(2, replacement())
  assert.equal(env.run(env.command()), 0)
  assertPutBack(env, before)
})

test("line breaks at the end of shell.json stay as many as they were", t => {
  for (const end of ["", "\n", "\n\n\n"]) {
    const rawConfig = JSON.stringify({ version: 1, bar: { id: ID, barcraft: {} } }) + end
    const env = setup(t, { rawConfig })
    env.replaceAt(1, replacement())
    env.run(env.command())
    assert.equal(env.read(env.configPath), rawConfig)
  }
})

test("they come back again when the defaults do", t => {
  const env = setup(t, { bar: { id: ID } })
  const before = env.read(env.configPath)
  env.replaceAt(2, replacement())
  env.replaceAt(5, replacement(c => { c.bar.layout.center[1].cities.pop() }))
  env.run(env.command())
  assertPutBack(env, before, 2)
})

test("a newer save is the one that comes back", t => {
  const env = setup(t, { bar: { id: ID } })
  const config = env.config()
  config.bar.barcraft.skin = "nord"
  const newer = JSON.stringify(config)
  env.replaceAt(2, newer)
  env.replaceAt(4, replacement())
  env.run(env.command())
  assertPutBack(env, newer)
})

test("also one that Omarchy replaced before anyone saw it", t => {
  const env = setup(t, { bar: { id: ID } })
  const config = env.config()
  config.bar.barcraft.skin = "nord"
  const newer = JSON.stringify(config)
  env.saveInPlaceAt(2, newer)
  env.replaceAt(2, replacement())
  env.run(env.command())
  assertPutBack(env, newer)
})

test("so is one that came right after a program had finished", t => {
  const env = setup(t, { rawConfig: "" })
  const wearing = skin => JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin } } })
  env.saveInPlaceAt(1, wearing("islands"))
  env.replaceAt(2, wearing("nord"))
  env.replaceAt(4, replacement())
  env.run(env.command("none", "", env.known(wearing("frosted"))))
  assertPutBack(env, wearing("nord"))
})

test("a program that takes its time gets what it saved, not what was there before", t => {
  // It opened shell.json, which emptied it, and Omarchy replaced the file before
  // the program had written a word. Its words go into the old file.
  const wearing = (skin, more) => JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin } }, more }) + "\n"
  const cases = {
    "it was the reason the bar went": { now: "", last: wearing("frosted") },
    "Barcraft had not read the settings yet": { now: "" },
    "the bar went before it began": { now: wearing("frosted"), last: wearing("floating") },
    "more than a process can be given": { now: "", last: wearing("frosted", "ü".repeat(40000)), more: "ä".repeat(40000) }
  }
  for (const [name, { now, last, more }] of Object.entries(cases)) {
    const env = setup(t, { rawConfig: now })
    const saved = env.prepare(wearing("nord", more))
    const program = fs.openSync(env.configPath, "r+")
    t.after(() => fs.closeSync(program))
    const into = "/proc/" + process.pid + "/fd/" + program
    env.at(1, ": > " + into)
    env.replaceAt(1, replacement())
    env.at(4, "head -c 20 '" + saved + "' > " + into)
    env.at(6, "cat '" + saved + "' > " + into)
    env.run(env.command("none", now, last && env.known(last)))
    assertPutBack(env, wearing("nord", more), 1, name)
    assert.equal(env.log().filter(line => line === "sleep").length, 39, name)
  }
})

test("and so does one that begins as soon as they are back", t => {
  const saved = JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin: "nord" } } })
  for (const finishes of [true, false]) {
    const env = setup(t, { bar: { id: ID } })
    const before = env.read(env.configPath)
    env.replaceAt(1, replacement())
    // A second name for the file stands for the program that has it open.
    env.at(2, ": > \"$CONFIG\"; ln \"$CONFIG\" \"$CONFIG.open\"")
    env.replaceAt(finishes ? 2 : 4, replacement())
    if (finishes) env.at(5, "cat '" + env.prepare(saved) + "' > \"$CONFIG.open\"")
    env.run(env.command())
    assertPutBack(env, finishes ? saved : before, 2)
  }
})

test("when it never finishes, the settings from before come back", t => {
  const old = JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin: "frosted" } } })
  const cases = {
    "it emptied the file": "",
    "it stopped halfway": "{ \"version\": 1, \"bar\": { \"id\"",
    "it emptied it once more, when Omarchy's defaults were in it": "",
    "the file is behind a link": ""
  }
  for (const [name, rawConfig] of Object.entries(cases)) {
    const env = setup(t, { rawConfig })
    if (name.includes("link")) {
      fs.renameSync(env.configPath, env.configPath + ".dotfiles")
      fs.symlinkSync(env.configPath + ".dotfiles", env.configPath)
    }
    const target = fs.realpathSync(env.configPath)
    env.at(1, "mv '" + env.prepare(replacement()) + "' '" + target + "'")
    if (name.includes("once more")) {
      env.saveInPlaceAt(4, "")
      env.replaceAt(7, replacement())
    }
    env.run(env.command("none", rawConfig, env.known(old)))
    assertPutBack(env, old, 1, name)
    assert.equal(fs.realpathSync(env.configPath), target)
  }
})

test("also those of a save that came after the bar went", t => {
  const env = setup(t, { bar: { id: ID } })
  const config = env.config()
  config.bar.barcraft.skin = "nord"
  const newer = JSON.stringify(config)
  env.replaceAt(1, newer)
  env.at(2, ": > \"$CONFIG\"")
  env.replaceAt(4, replacement())
  env.run(env.command())
  assertPutBack(env, newer)
})

test("when nobody knows them, Omarchy's defaults stay, with nothing left of Barcraft", t => {
  const env = setup(t, { rawConfig: "" })
  env.replaceAt(1, replacement())
  env.run(env.command("none", ""))
  assert.equal(env.read(env.configPath), replacement())
  assert.equal(env.read(env.files.icons.path), env.userToml)
  assert.equal(env.read(env.files.menu.path), env.userMenu)
  assert.deepEqual(env.calls(), [])
})

test("a program that saves the file in the end needs no help", t => {
  const env = setup(t, { rawConfig: "" })
  const saved = JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin: "nord" } } })
  env.replaceAt(1, replacement())
  env.saveInPlaceAt(8, saved)
  env.run(env.command("none", "", env.known(JSON.stringify({ version: 1, bar: { id: ID, barcraft: {} } }))))
  assert.equal(env.read(env.configPath), saved)
  untouched(env)
})

test("a save that takes its time and names another bar gets that bar", t => {
  // The last one looks like an accident itself.
  for (const saved of [JSON.stringify({ version: 1, bar: { id: "someone.else", barcraft: {} } }), replacement().trim()]) {
    const env = setup(t, { rawConfig: "" })
    const program = fs.openSync(env.configPath, "r+")
    t.after(() => fs.closeSync(program))
    env.replaceAt(1, replacement())
    env.at(3, "cat '" + env.prepare(saved) + "' > /proc/" + process.pid + "/fd/" + program)
    env.run(env.command("none", "", env.known(JSON.stringify({ version: 1, bar: { id: ID, barcraft: {} } }))))
    assert.equal(env.read(env.configPath), saved)
    assert.equal(env.calls().filter(call => call === PUT_BACK[0]).length, 1)
    assert.equal(env.read(env.files.icons.path), env.userToml)
  }
})

test("what somebody wanted is not taken back", t => {
  const defaultBar = c => { c.bar = copy(DEFAULTS.bar) }
  const cases = {
    "omarchy bar use": c => { c.bar.id = "someone.else" },
    "omarchy bar reset": c => { delete c.bar.id },
    "omarchy bar defaults": defaultBar,
    "omarchy bar defaults, with nothing else ever changed": c => { defaultBar(c); c.version = 1; c.idle = DEFAULTS.idle; c.dock = DEFAULTS.dock; c.plugins = [] },
    "a shell.json of somebody's own": c => { delete c.bar.barcraft; delete c.bar.id; c.dock = { pinned: [] } }
  }
  for (const [name, edit] of Object.entries(cases)) {
    const env = setup(t, { bar: { id: ID } })
    const config = env.config()
    edit(config)
    env.replaceAt(2, JSON.stringify(config))
    env.run(env.command())
    const after = env.config()
    assert.equal(after.bar.id, config.bar.id, name)
    assert.deepEqual(after.idle, config.idle, name)
    assert.deepEqual(env.calls().filter(call => call.startsWith("logger")), [], name)
    assert.equal(env.read(env.files.icons.path), env.userToml, name)
  }
})

test("defaults that differ in anything but the world clock's cities are no accident", t => {
  const edits = [
    c => { c.bar.layout.center[0].format = "dddd" },
    c => { c.bar.layout.center[0].cities = [] },
    c => { c.bar.layout.center[1].hour24 = true },
    c => { c.bar.layout.right = ["omarchy.power"] },
    c => { c.idle.lock = 600 },
    c => { c.bar.position = "left" },
    c => { c.bar.layout.left.push({ id: "omarchy.weather" }) },
    c => { c.bar.layout.center.reverse() },
    c => { c.plugins.push({ id: "someone.service" }) },
    c => { c.bar.barcraft = {} }
  ]
  for (const edit of edits) {
    const env = setup(t, { bar: { id: ID } })
    const theirs = replacement(edit)
    env.replaceAt(2, theirs)
    env.run(env.command())
    assert.equal(env.read(env.configPath), theirs)
  }
})

test("an old shell.json put back by hand stays, even one like the defaults", t => {
  // Into the file that is there, which is what the shell never does.
  const ours = JSON.stringify({ version: 1, bar: { id: ID, barcraft: {} } })
  for (const now of ["", ours]) {
    const env = setup(t, { rawConfig: now })
    env.saveInPlaceAt(1, replacement())
    env.run(env.command("none", now, env.known(ours)))
    assert.equal(env.read(env.configPath), replacement())
    assert.deepEqual(env.calls(), [])
    assert.equal(env.read(env.files.icons.path), env.userToml)
  }
})

test("a shell.json somebody deleted stays with Omarchy's defaults", t => {
  const ours = JSON.stringify({ version: 1, bar: { id: ID, barcraft: {} } })
  // Before the bar went, or while the script for a shell restart still waits.
  // An empty new file that nobody writes into is no wish for the old settings.
  for (const [now, emptied] of [[null, false], [ours, false], [ours, true]]) {
    const env = setup(t, { rawConfig: ours })
    const last = env.known(ours)
    if (now === null) fs.unlinkSync(env.configPath)
    else env.at(1, "rm \"$CONFIG\"")
    if (emptied) env.at(2, ": > \"$CONFIG\"")
    env.replaceAt(3, replacement())
    env.run(env.command("none", now, last))
    assert.equal(env.read(env.configPath), replacement())
    assert.equal(env.read(env.files.icons.path), env.userToml)
  }
})

test("a program that moves shell.json away and writes it anew keeps its save", t => {
  // The file can be gone when the bar goes, or at a later look.
  const wearing = skin => JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin } } })
  for (const gone of [0, 1]) {
    const env = setup(t, { rawConfig: wearing("frosted") })
    const last = env.known(wearing("frosted"))
    if (gone === 0) fs.renameSync(env.configPath, env.configPath + "~")
    else env.at(gone, "mv \"$CONFIG\" \"$CONFIG~\"")
    // A second name for the new file stands for the program that has it open.
    env.at(gone + 1, ": > \"$CONFIG\"; ln \"$CONFIG\" \"$CONFIG.open\"")
    env.replaceAt(gone + 2, replacement())
    env.at(gone + 4, "cat '" + env.prepare(wearing("nord")) + "' > \"$CONFIG.open\"")
    env.run(env.command("none", gone === 0 ? null : undefined, last))
    assertPutBack(env, wearing("nord"), 1, "gone at look " + gone)
  }
})

test("nothing brings back a Barcraft that is no longer installed", t => {
  const env = setup(t, { bar: { id: ID } })
  env.at(1, "rm -r '" + env.plugin.folder + "'")
  env.replaceAt(2, replacement())
  env.run(env.command())
  assert.equal(env.read(env.configPath), replacement())
  assert.equal(env.read(env.files.icons.path), env.userToml)
})

test("a shell.json linked from dotfiles stays a link", t => {
  const env = setup(t, { bar: { id: ID } })
  const before = env.read(env.configPath)
  const target = env.configPath + ".dotfiles"
  fs.renameSync(env.configPath, target)
  fs.symlinkSync(target, env.configPath)
  env.at(2, "mv '" + env.prepare(replacement()) + "' '" + target + "'")
  env.run(env.command())
  assert.equal(fs.readlinkSync(env.configPath), target)
  assertPutBack(env, before)
})

test("a link that somebody points elsewhere keeps what is there", t => {
  // Also when the settings there are Omarchy's defaults.
  const env = setup(t, { bar: { id: ID } })
  const before = env.read(env.configPath)
  const ours = env.configPath + ".ours"
  const theirs = env.prepare(replacement())
  fs.renameSync(env.configPath, ours)
  fs.symlinkSync(ours, env.configPath)
  env.at(2, "ln -sfn '" + theirs + "' \"$CONFIG\"")
  env.run(env.command(""))
  assert.equal(fs.readlinkSync(env.configPath), theirs)
  assert.equal(env.read(theirs), replacement())
  assert.equal(env.read(ours), before)
  assert.deepEqual(env.calls(), [])
  assert.equal(env.read(env.files.icons.path), env.userToml)
})

test("settings from before only go back into the file they were in", t => {
  const ours = JSON.stringify({ version: 1, bar: { id: ID, barcraft: {}, layout: { left: [{ id: "x", token: "s3cret" }] } } })
  // An empty one in its place can be why the bar went, or come later.
  const cases = {
    "a link that points at another file": "ln -sfn \"$THEIRS\" \"$CONFIG\"",
    "a file in place of the link": "rm \"$CONFIG\"; : > \"$CONFIG\"",
    "a new file behind the link": "mv \"$MINE\" \"$MINE~\"; : > \"$MINE\"",
    "no link, and a new file": "rm \"$CONFIG\"; : > \"$CONFIG\""
  }
  for (const [name, change] of Object.entries(cases)) for (const later of [false, true]) {
    const env = setup(t, { rawConfig: ours })
    const mine = env.configPath + ".mine"
    const theirs = env.prepare("")
    const last = env.known(ours)
    if (!name.startsWith("no link")) {
      fs.renameSync(env.configPath, mine)
      fs.symlinkSync(mine, env.configPath)
    }
    const script = "THEIRS='" + theirs + "'; MINE='" + mine + "'\n" + change
    if (later) env.at(1, script)
    else assert.equal(spawned(["sh", "-c", "CONFIG='" + env.configPath + "'; " + script]).status, 0, name)
    env.at(3, "mv '" + env.prepare(replacement()) + "' \"$(readlink -f \"$CONFIG\")\"")
    env.run(env.command("none", later ? ours : "", last))
    assert.equal(env.read(env.configPath), replacement(), name)
    assert.deepEqual(env.calls(), [], name)
    assert.equal(env.read(env.files.icons.path), env.userToml, name)
  }
})

test("settings come back with the permissions they had", t => {
  // Omarchy gives the new file those of the one it replaces.
  const wearing = skin => JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin } } })
  for (const mode of [0o600, 0o640, 0o664]) for (const finishes of [false, true]) {
    const env = setup(t, { rawConfig: wearing("frosted") })
    fs.chmodSync(env.configPath, mode)
    const last = env.known(wearing("frosted"))
    fs.writeFileSync(env.configPath, "")
    env.at(1, "ln \"$CONFIG\" \"$CONFIG.open\"")
    env.replaceAt(1, replacement(), mode)
    if (finishes) env.at(3, "cat '" + env.prepare(wearing("nord")) + "' > \"$CONFIG.open\"")
    env.run(env.command("none", "", last))
    assertPutBack(env, wearing(finishes ? "nord" : "frosted"))
    assert.equal(fs.statSync(env.configPath).mode & 0o777, mode)
  }
})

test("and stay out of a file that other people can use", t => {
  // Between two looks another program puts a new file in place of the one that
  // is being saved, and Omarchy replaces that one.
  const secret = skin => JSON.stringify({ version: 1, bar: { id: ID, barcraft: { skin }, layout: { left: [{ id: "x", token: "s3cret" }] } } })
  const cases = {
    "everybody can read it": { mine: 0o600, theirs: 0o644 },
    "its group can read it": { mine: 0o600, theirs: 0o640 },
    "somebody on an access list can": { mine: 0o640, theirs: 0o640, list: "u:nobody:r--" }
  }
  for (const [name, { mine, theirs: mode, list }] of Object.entries(cases)) for (const finishes of [false, true]) {
    const env = setup(t, { rawConfig: secret("frosted") })
    fs.chmodSync(env.configPath, mine)
    const last = env.known(secret("frosted"))
    fs.writeFileSync(env.configPath, "")
    const theirs = env.prepare(replacement(), mode)
    // Not every system has access lists.
    if (list && spawnSync("setfacl", ["-m", list, theirs]).status !== 0) continue
    assert.equal(fs.statSync(theirs).mode & 0o777, mode)
    env.at(2, "mv \"$CONFIG\" \"$CONFIG.open\"; mv '" + theirs + "' \"$CONFIG\"")
    if (finishes) env.at(4, "cat '" + env.prepare(secret("nord")) + "' > \"$CONFIG.open\"")
    env.run(env.command("none", "", last))
    assert.equal(env.read(env.configPath), replacement(), name)
    assert.deepEqual(env.calls(), [], name)
    assert.deepEqual(env.leftovers(), [], name)
    assert.equal(env.read(env.files.icons.path), env.userToml, name)
  }
})

test("also of one that opens up just before they are written", t => {
  const env = setup(t, { bar: { id: ID }, commands: { md5sum: "chmod 644 \"$CONFIG\"\nPATH=${PATH#*:} exec md5sum \"$@\"\n" } })
  fs.chmodSync(env.configPath, 0o600)
  env.replaceAt(2, replacement(), 0o600)
  env.run(env.command())
  assert.equal(env.read(env.configPath), replacement())
  assert.equal(fs.statSync(env.configPath).mode & 0o777, 0o644)
  assert.deepEqual(env.calls(), [])
  assert.deepEqual(env.leftovers(), [])
  assert.equal(env.read(env.files.icons.path), env.userToml)
})

test("and stay private at every step of the writer, whatever another program does then", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-steps-test-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const secret = "s3cret\n"
  const bin = path.join(root, "bin")
  fs.mkdirSync(bin)
  // Each command counts itself, and the other program acts right before or after
  // number $AT. Once the text is written, each looks for it in files others can
  // read. Nobody holds the file open here, and to look for that takes long.
  for (const name of ["cat", "chgrp", "chmod", "cp", "cut", "getfacl", "grep", "ls", "md5sum", "mkdir", "mktemp", "mv", "rm", "sed", "stat"]) {
    const real = spawned(["sh", "-c", "command -v " + name]).stdout.trim()
    if (real) fs.writeFileSync(path.join(bin, name), `#!/bin/sh
PATH=\${PATH#*:}; cd "$NOTES"
echo >> calls; n=0; while read -r _; do n=$((n + 1)); done < calls
act() { [ $n -lt $AT ] || [ -d acted ] || { mkdir acted 2>/dev/null && (cd "$FOLDER"; eval "$ACT"); }; }
[ $WHEN = after ] || act
if [ "$1" = -rlsx ]; then result=1; else "${real}" "$@"; result=$?; fi
[ $WHEN = before ] || act
[ ${name} != cat ] || : > written
[ ! -e written ] || [ ! -d acted ] || find "$FOLDER" -type f -perm /077 -exec grep -l s3cret {} + >> seen
exit $result
`, { mode: 0o755 })
  }
  let saves = 0
  async function save(when, at, act) {
    const folder = path.join(root, "folder-" + ++saves), notes = path.join(root, "notes-" + saves)
    const target = path.join(folder, "shell.json"), seen = path.join(notes, "seen")
    fs.mkdirSync(folder)
    fs.mkdirSync(notes)
    fs.writeFileSync(target, "defaults\n")
    fs.chmodSync(target, 0o600)
    const perm = spawned(["sh", "-c", O.PERM + "perm \"$1\"", "sh", target]).stdout.trim()
    const writer = spawn("sh", ["-c", O.WRITE_FILE_SCRIPT, "sh", target, md5(secret), "0", "0", "", md5("defaults\n"), "", perm], {
      stdio: ["pipe", "ignore", "ignore"],
      env: Object.assign({}, process.env, { PATH: bin + ":" + process.env.PATH, FOLDER: folder, NOTES: notes, WHEN: when, AT: String(at), ACT: act })
    })
    // It can end before it has read the text.
    writer.stdin.on("error", () => {})
    writer.stdin.end(secret)
    const status = await new Promise(resolve => writer.on("close", resolve))
    return {
      status, folder: fs.readdirSync(folder), calls: fs.readFileSync(path.join(notes, "calls"), "utf8").length,
      seen: fs.existsSync(seen) ? fs.readFileSync(seen, "utf8") : "",
      text: fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null
    }
  }
  const { calls, ...undisturbed } = await save("before", 1, ":")
  assert.deepEqual(undisturbed, { status: 0, folder: ["shell.json"], seen: "", text: secret })
  assert.ok(calls > 15, "only " + calls + " commands were seen")

  const acts = {
    "tidies up the folder": "rm -f .barcraft.*",
    "moves the file aside": "mv shell.json aside",
    "opens the file to all": "grep -q s3cret shell.json || chmod 644 shell.json"
  }
  const cases = Object.entries(acts).flatMap(([name, act]) => ["before", "after"].flatMap(when =>
    Array.from({ length: calls }, (_, i) => ({ name, act, when, at: i + 1 }))))
  await Promise.all(Array.from({ length: os.availableParallelism() }, async () => {
    for (let next; (next = cases.pop());) {
      const { name, act, when, at } = next
      const after = await save(when, at, act)
      const where = [name, when, "command", at, "of", calls + ":", JSON.stringify(after)].join(" ")
      assert.equal(after.seen, "", where)
      // Either all of it is written, or nothing.
      const moved = name.startsWith("moves")
      assert.ok(after.status === 0 && !moved ? after.text === secret : [secret, "defaults\n"].concat(moved ? null : []).includes(after.text), where)
      assert.deepEqual(after.folder.filter(file => file.startsWith(".barcraft")), [], where)
    }
  }))
})

test("settings stay where they are when nobody can tell who may read them", t => {
  const env = setup(t, { bar: { id: ID }, commands: { getfacl: "exit 1\n" } })
  env.replaceAt(2, replacement())
  env.run(env.command())
  assert.equal(env.read(env.configPath), replacement())
  // And nobody tries for four seconds.
  assert.deepEqual(env.log(), ["sleep", "sleep"])
})

test("which file the settings are in, and who may use it, is read together with them", t => {
  const ours = JSON.stringify({ version: 1, bar: { id: ID, odd: "ü\n" } }) + "\n\n"
  const env = setup(t, { rawConfig: ours })
  const read = place => O.readSettings(spawned(O.readCommand(place)).stdout, ID)
  const first = read(env.configPath)
  assert.equal(first.text, ours)
  assert.match(first.file, /^\d+:\d+:/)
  assert.match(first.perm, /^\d+:\d+:\d+\|./)
  // The same through a link, and another one for a new file with the same text.
  fs.symlinkSync(env.configPath, env.configPath + ".link")
  assert.deepEqual(read(env.configPath + ".link"), first)
  fs.writeFileSync(env.configPath, ours)
  assert.deepEqual(read(env.configPath), first)
  fs.chmodSync(env.configPath, 0o600)
  assert.match(read(env.configPath).perm, /^\d+:\d+:600\|/)
  fs.unlinkSync(env.configPath)
  assert.equal(read(env.configPath), null)
  fs.writeFileSync(env.configPath, ours)
  assert.notEqual(read(env.configPath).file, first.file)
  // Nothing but settings that name Barcraft.
  for (const text of ["", "{ \"bar\": { \"id\"", replacement(), JSON.stringify({ bar: { id: "someone.else" } })]) {
    fs.writeFileSync(env.configPath, text)
    assert.equal(read(env.configPath), null, text)
  }
})

test("the bar going again leaves the rest to the script started then", t => {
  // Somebody deletes shell.json, and the script for that is through before this
  // one, held up meanwhile, looks again.
  const env = setup(t, { bar: { id: ID } })
  const now = env.read(env.configPath)
  env.at(1, "rm \"$CONFIG\"")
  env.leaveAt(1, env.command("none", null, env.known(now)))
  env.replaceAt(1, replacement())
  assert.equal(env.run(env.command()), 0)
  assert.equal(env.read(env.configPath), replacement())
  assert.deepEqual(env.log(), ["sleep"])
  untouched(env)
})

test("a script that outlives the session leaves everything alone", t => {
  const env = setup(t, { bar: { id: ID } })
  env.at(1, "rm -r \"$XDG_RUNTIME_DIR\"")
  env.replaceAt(1, replacement())
  assert.equal(env.run(env.command()), 0)
  assert.equal(env.read(env.configPath), replacement())
  untouched(env)
})

test("it works without a place to tell the newest script from", t => {
  for (const place of ["", "/nowhere"]) {
    const env = setup(t, { bar: { id: ID } })
    const before = env.read(env.configPath)
    env.replaceAt(2, replacement())
    const leaving = env.command()
    leaving.environment.XDG_RUNTIME_DIR = place
    env.run(leaving)
    assertPutBack(env, before)
  }
})

function runPrivately(env, leaving) {
  const spy = path.join(path.dirname(env.configPath), "bin")
  for (const name of ["jq", "cat", "md5sum", "sh"]) {
    const real = spawnSync("sh", ["-c", "command -v " + name], { encoding: "utf8" }).stdout.trim()
    // Record only the result, never the test runner's environment.
    fs.writeFileSync(path.join(spy, name), `#!/bin/sh
echo ${name} >> "$LOG.spy"
if { printf '%s\\n' "$@"; env; } | grep -qF s3cret; then echo exposed >> "$LOG.spy"; fi
exec ${real} "$@"
`, { mode: 0o755 })
  }
  assert.ok(!leaving.command.join("\n").includes("s3cret"), "private text in cleanup arguments")
  // Only spy on the helpers. The initial shell receives the private environment.
  leaving.command[0] = "/bin/sh"
  // Inherited shell variables are exported until explicitly unset.
  Object.assign(leaving.environment, { keep: "", icons: "", menu: "", text: "" })
  assert.equal(env.run(leaving), 0)
  const seen = env.read(path.join(path.dirname(env.configPath), "log.spy")).split("\n")
  assert.ok(seen.includes("sh"))
  assert.ok(!seen.includes("exposed"), "private text in helper arguments or environment")
}

test("restoring shell.json keeps settings off command lines and out of helper environments", t => {
  const env = setup(t, { bar: { id: ID, layout: { left: [{ id: "x", token: "s3cret" }] } } })
  env.replaceAt(2, replacement())
  const leaving = env.command("none", undefined, env.known(env.read(env.configPath)))
  assert.ok(leaving.environment.BARCRAFT_KEEP.includes("s3cret"))
  runPrivately(env, leaving)
  assert.ok(env.read(env.configPath).includes("s3cret"))
})

test("cleanup keeps shell.toml and menu text off command lines and out of helper environments", t => {
  const env = setup(t, {
    toml: "[launcher]\n# toml-s3cret $HOME ü\nwidth = 3\n",
    menu: "// menu-s3cret\n{\n  \"tools\": { \"label\": \"it's 100% $HOME 󰍜\" },\n}\n\n"
  })
  runPrivately(env, env.command())
  assert.equal(env.read(env.files.icons.path), env.userToml)
  assert.equal(env.read(env.files.menu.path), env.userMenu)
  assert.equal(env.read(env.files.hook.path), null)
})

test("which settings are kept depends on what shell.json says when the bar goes", () => {
  const named = id => JSON.stringify({ version: 1, bar: { id } })
  const last = { file: "1:2:3", perm: "x", text: named(ID) }
  const nothing = { file: "", perm: "", text: "" }
  // They are Barcraft's, or a program is about to save them.
  for (const now of [named(ID), "", "\n", "{ \"bar\": { \"id\"", "[]", "null", "3", "{ \"bar\": 3 }"]) {
    assert.deepEqual(O.settingsToKeep(now, last, ID), last, now)
    assert.deepEqual(O.settingsToKeep(now, null, ID), nothing, now)
  }
  // Somebody wanted something else.
  for (const now of [null, "{}", "{ \"bar\": {} }", named(""), named("omarchy.bar"), named("someone.else")])
    assert.deepEqual(O.settingsToKeep(now, last, ID), nothing, String(now))
  // More than a process can be given.
  const long = { file: "1:2:3", perm: "x", text: JSON.stringify({ bar: { id: ID, x: "ü".repeat(40000) } }) }
  assert.deepEqual(O.settingsToKeep("", long, ID), nothing)
})
