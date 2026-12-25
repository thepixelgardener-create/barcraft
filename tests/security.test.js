// Security invariants for the long-lived shell, including the vendored UI kit.
"use strict"
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { test } = require("node:test")
const SkinParser = require("../SkinParser.js")
const OmarchyFiles = require("../OmarchyFiles.js")
const root = path.join(__dirname, "..")
const source = file => fs.readFileSync(path.join(root, file), "utf8")

function qmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if ([".git", "upstream", "tests"].includes(entry.name)) return []
    const name = path.join(dir, entry.name)
    if (entry.isDirectory()) return qmlFiles(name)
    return name.endsWith(".qml") ? [name] : []
  })
}

test("plugin and kit use plain text and avoid implicit clipboard reads", () => {
  for (const file of qmlFiles(root)) {
    const code = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "")
    assert.doesNotMatch(code, /\b(?:TextInput|TextField)\s*\{/, file + " must use LineField")
    // Match each control separately so one safe sibling can't mask another.
    const re = /^([ \t]*)(?:component \w+\s*:\s*|contentItem:\s*)?\b(Text|TextEdit|Label)\s*\{/gm
    for (const hit of code.matchAll(re)) {
      const body = code.slice(hit.index + hit[0].length).split("\n" + hit[1] + "}")[0]
      const type = hit[2] === "TextEdit" ? "TextEdit" : "Text"
      assert.match(body, new RegExp("^" + hit[1] + "  textFormat: " + type + "\\.PlainText\\s*$", "m"),
        file + " line " + code.slice(0, hit.index).split("\n").length)
    }
  }
})

test("widget tooltip and OSD neutralize a markup-shaped name at the actual call sites", () => {
  const name = '<img src="https://example.invalid/x">'
  const engine = { revision: 1, currentName: () => name }
  const tip = source("BarWidget.qml").match(/tooltipText: \{([\s\S]*?)\n    \}/)[1]
  const text = vm.runInNewContext("(function() {" + tip + "})()", {
    root: { skinEngine: engine, currentScreenName: "DP-1" }, SkinParser,
    barcraftStrings: { t: () => ({ arg: s => "Barcraft · " + s }) }
  })
  assert.equal(text, "Barcraft · " + SkinParser.neutralizeMarkup(name))
  let command
  const announce = source("SkinEngine.qml").match(/^  function announce\(\) \{[\s\S]*?^  \}/m)[0]
  vm.runInNewContext(announce + "\nannounce()", {
    isPrimary: true, SkinParser, currentName: engine.currentName, runCommand: args => { command = args }
  })
  assert.deepEqual(Array.from(command.slice(0, -1)), ["omarchy-shell", "-q", "osd", "show"])
  const message = JSON.parse(command.at(-1)).message
  assert.equal(message, SkinParser.neutralizeMarkup(name))
  assert.doesNotMatch(text + message, /<img/i)
})

test("only fixed actions and safe Essentials identifiers enter the Omarchy menu", () => {
  const fn = source("BarcraftIntegrations.qml").match(/^  function menuEntries\(\) \{[\s\S]*?^  \}/m)[0]
  const engine = { themeSkin: null, essentialsSkins: SkinParser.builtinSkins().concat([
    { source: "user", group: "essentials", id: "saved" },
    { source: "builtin", group: "essentials", id: "not an id" }
  ]) }
  const build = () => vm.runInNewContext(fn + "\nmenuEntries()", { engine, OmarchyFiles, strings: { t: k => k } })
  const rows = build()
  assert.equal(rows.length, 15)
  const actions = Array.from(rows.slice(3), row => row[1].action)
  assert.deepEqual(actions, ["floating", "islands", "frosted", "capsule", "editorial", "statusline", "liquid", "crystal",
    "tiles", "keycaps", "vivid", "dusk"]
    .map(id => "omarchy-shell barcraft setSkin '" + id + "'"))
  engine.themeSkin = { name: "untrusted", id: "custom" }
  const withTheme = build()
  assert.equal(withTheme.length, 16)
  assert.equal(withTheme[3][1].action, "omarchy-shell barcraft setSkin theme")
  const menu = OmarchyFiles.menuEdit("{}", withTheme)
  assert.ok(menu && !menu.includes("untrusted"))
  assert.equal(OmarchyFiles.menuEdit(menu, withTheme), menu)
  assert.equal(OmarchyFiles.menuEdit(menu.replace("// barcraft:end", "// edited\n// barcraft:end"), rows), null)
})

test("the on-demand update check uses bounded HTTPS and a fixed manifest endpoint", () => {
  const qml = source("BarcraftIntegrations.qml")
  assert.match(source("SkinEngine.qml"), /readonly property string remoteManifestUrl: "https:\/\/raw\.githubusercontent\.com\/thepixelgardener-create\/barcraft\/main\/manifest\.json"/)
  const command = qml.slice(qml.indexOf("id: updateCheckProc"))
  for (const flag of ["curl -q", "--proto =https", "--proto-redir =https", "--max-time 6", "--max-filesize 16384", "head -c 16385"])
    assert.ok(command.includes(flag), flag)
  assert.match(command, /"bash", integrations.remoteManifestUrl\]/)
  assert.equal(OmarchyFiles.parseRemoteManifestVersion(" ".repeat(16384) + "{}"), "")
})

test("queue pressure preserves pending restores and cancels displaced callbacks exactly once", () => {
  const command = source("SkinEngine.qml").match(/^  function runCommand\([\s\S]*?^  \}/m)[0]
  const ctx = vm.createContext({ _commandQueue: [], commandProc: { running: true } })
  vm.runInContext(command, ctx)
  const cancelled = []
  ctx.runCommand(["restore"], code => cancelled.push(["restore", code]))
  for (let i = 0; i < 50; i++) ctx.runCommand(["notify", i])
  assert.equal(ctx._commandQueue.length, 32)
  assert.equal(ctx._commandQueue[0].argv[0], "restore")
  assert.deepEqual(cancelled, [])
  for (let i = 0; i < 32; i++) ctx.runCommand(["save", i], code => cancelled.push([i, code]))
  assert.equal(ctx._commandQueue.length, 32)
  assert.deepEqual(cancelled, [["restore", -1]])
})

test("a watchdog stop waits for a guarded swap and delivers only one result", () => {
  const job = source("SkinStore.qml").split("id: pipeJob")[1].split("id: watchdog")[0]
  const methods = job.match(/^      function (?:finish|requestStop)\([\s\S]*?^      \}/gm)
  for (const result of [0, 5, -1]) {
    const calls = []
    const ctx = vm.createContext({
      finished: false, proc: { running: true }, watchdog: { stop() {} },
      cleanupGuard: { start() { calls.push("guard") }, stop() {} },
      destroy() { calls.push("destroy") }, callback(code) { calls.push(code) }
    })
    vm.runInContext(methods.join("\n"), ctx)
    ctx.requestStop()
    assert.equal(ctx.proc.running, false)
    assert.deepEqual(calls, ["guard"])
    ctx.finish(result)
    ctx.finish(-1)
    assert.deepEqual(calls, ["guard", "destroy", result])
  }
})
