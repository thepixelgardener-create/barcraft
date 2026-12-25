// What Barcraft puts back when another bar takes over. Runs the exact command
// BarcraftIntegrations.qml starts, against a temporary config folder and
// stand-ins for the Omarchy commands it calls.
// Run: node tests/leave.test.js
"use strict"
const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { test } = require("node:test")
const O = require("../OmarchyFiles.js")

const ID = "thepixelgardener.barcraft"
const md5 = text => crypto.createHash("md5").update(String(text), "utf8").digest("hex")
const MENU = [
  ["appearance.top-bar.barcraft", { icon: "x", label: "Barcraft" }],
  ["appearance.top-bar.barcraft.studio", { icon: "x", label: "Studio", action: "omarchy-shell shell toggle " + ID }]
]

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
  // Waiting takes no time here. ON_SLEEP_3 is what happens during the third wait.
  command("sleep", "echo sleep >> \"$LOG\"\n[ \"$(grep -c sleep \"$LOG\")\" = 3 ] && [ -n \"$ON_SLEEP_3\" ] && cp \"$ON_SLEEP_3\" \"$CONFIG\"\nexit 0\n")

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
  fs.writeFileSync(configPath, o.rawConfig === undefined ? JSON.stringify(config, null, 2) : o.rawConfig)
  const read = p => fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null

  return {
    files, configPath, userToml, userMenu,
    read,
    config: () => JSON.parse(read(configPath)),
    log: () => (read(file("log")) || "").split("\n").filter(Boolean),
    calls() { return this.log().filter(line => line !== "sleep") },
    command: before => O.leaveCommand(configPath, ID, before === undefined ? "none" : before, files, md5, []),
    run(argv, env) {
      const r = spawnSync(argv[0], argv.slice(1), {
        encoding: "utf8",
        env: Object.assign({}, process.env, { PATH: bin + ":" + process.env.PATH, CONFIG: configPath, LOG: file("log") }, env)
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
  const later = env.configPath + ".later"
  const config = env.config()
  delete config.bar.id
  fs.writeFileSync(later, JSON.stringify(config))
  env.run(env.command(), { ON_SLEEP_3: later })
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
  const later = env.configPath + ".later"
  const config = env.config()
  config.bar.id = "someone.else"
  config.bar.barcraft = { skin: "floating" }
  fs.writeFileSync(later, JSON.stringify(config))
  env.run(env.command(), { ON_SLEEP_3: later })
  assert.equal(env.config().bar.background, "glassy")
  assert.deepEqual(env.calls(), [])
  assert.equal(env.read(env.files.icons.path), env.userToml)
})

test("a file saved in the meantime keeps that save", t => {
  const env = setup(t)
  const argv = env.command()
  const theirs = env.files.icons.text + "# just now\n"
  fs.writeFileSync(env.files.icons.path, theirs)
  env.run(argv)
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

test("nothing is started when there is nothing to put back", () => {
  const none = { path: "/x", text: "" }
  const own = { path: "/x", text: "[bar]\nicon-size = 14\n" }
  assert.equal(O.leaveCommand("/c", ID, "", { icons: none, menu: none, hook: none }, md5, []), null)
  assert.equal(O.leaveCommand("/c", ID, "glassy", { icons: own, menu: { path: "/m", text: "{\n}\n" }, hook: none }, md5, []), null)
  assert.ok(O.leaveCommand("/c", ID, "opaque", { icons: none, menu: none, hook: none }, md5, []))
})

test("a file too long for a command line is left as it is", t => {
  const env = setup(t, { toml: "[launcher]\n# " + "ü".repeat(40000) + "\n" })
  env.run(env.command())
  assert.equal(env.read(env.files.icons.path), env.files.icons.text)
  assert.equal(env.read(env.files.menu.path), env.userMenu)
})
