// Filesystem integration tests for SkinStore.qml + SkinEngine.qml file ops.
// Runs the exact shell scripts from SkinParser.js against a temporary skin
// directory to verify failed delete, concurrent external edit, rename cleanup,
// legacy sibling removal, and slow-save token guards.
// Run: node tests/skinstore.test.js
"use strict"
const assert = require("assert")
const crypto = require("crypto")
const fs = require("fs")
const os = require("os")
const path = require("path")
const vm = require("vm")
const { spawnSync } = require("child_process")
const P = Object.assign(
  {},
  require(path.join(__dirname, "..", "OmarchyFiles.js")),
  require(path.join(__dirname, "..", "SkinParser.js"))
)
const H = require(path.join(__dirname, "..", "SkinHistory.js"))
const qmlTypes = require("./qml-types.js")

let passed = 0
function test(name, fn) {
  try {
    fn()
    passed++
  } catch (e) {
    console.error("FAIL " + name)
    throw e
  }
}

function md5(text) {
  return crypto.createHash("md5").update(String(text), "utf8").digest("hex")
}

function runWriteFile(dest, content, opts) {
  const o = opts || {}
  const text = String(content)
  const r = spawnSync("sh", [
    "-c", P.WRITE_FILE_SCRIPT, "sh",
    dest, md5(text),
    o.noClobber ? "1" : "0",
    o.chmodExec ? "1" : "0",
    String(o.removeAfter || ""),
    String(o.expect || ""),
    String(o.expectOld || ""),
    String(o.expectPerm || "")
  ], { input: text, encoding: "utf8", env: o.env || process.env })
  return r.status
}

const REAL_MV = spawnSync("sh", ["-c", "command -v mv"], { encoding: "utf8" }).stdout.trim()

const REAL_RM = spawnSync("sh", ["-c", "command -v rm"], { encoding: "utf8" }).stdout.trim()

// Fake `mv` and `rm` on PATH that let "another program" act at the exact
// moment a script replaces or removes `target`, whichever command it uses:
// plan.replace covers each move onto `target` (`mv --exchange`, its swap back,
// or a plain `mv`), and plan.take each move or `rm` of `target` itself. Calls of
// each kind are numbered from 1: `before[n]` is saved over `target` by rename
// just before call n, `after[n]` just after it, call n fails outright when
// `fail` lists n, and `signal[n]` ("TERM", "KILL") is sent to the script right
// after call n, the way SkinStore's watchdog stops a job. `holdAfter[n]` starts
// an editor right after call n that opens `target` for writing, then waits for
// `release()` and writes its text in place.
function mvRaceEnv(root, target, plan) {
  const dir = fs.mkdtempSync(path.join(root, "mv-shim-"))
  for (const kind of ["replace", "take"]) {
    const p = plan[kind] || {}
    for (const [n, body] of Object.entries(p.before || {})) fs.writeFileSync(path.join(dir, kind + "-before-" + n), body, "utf8")
    for (const [n, body] of Object.entries(p.after || {})) fs.writeFileSync(path.join(dir, kind + "-after-" + n), body, "utf8")
    for (const n of p.fail || []) fs.writeFileSync(path.join(dir, kind + "-fail-" + n), "", "utf8")
    for (const [n, sig] of Object.entries(p.signal || {})) fs.writeFileSync(path.join(dir, kind + "-signal-" + n), sig, "utf8")
    for (const [n, body] of Object.entries(p.holdAfter || {})) fs.writeFileSync(path.join(dir, kind + "-hold-" + n), body, "utf8")
  }
  const shim =
    "#!/bin/sh\n" +
    "mvr=" + JSON.stringify(REAL_MV) + "; rmr=" + JSON.stringify(REAL_RM) + "\n" +
    "d=" + JSON.stringify(dir) + "; target=" + JSON.stringify(target) + "\n" +
    "if [ \"${0##*/}\" = rm ]; then real=$rmr; else real=$mvr; eval \"last=\\${$#}\"; fi\n" +
    "if [ \"$real\" = \"$mvr\" ] && [ \"$last\" = \"$target\" ]; then k=replace\n" +
    "else case \" $* \" in *\" -- $target \"*) k=take ;; *) exec \"$real\" \"$@\" ;; esac; fi\n" +
    "n=$(cat \"$d/count-$k\" 2>/dev/null || echo 0); n=$((n + 1)); echo \"$n\" > \"$d/count-$k\"\n" +
    "[ -f \"$d/$k-before-$n\" ] && \"$mvr\" -fT -- \"$d/$k-before-$n\" \"$target\"\n" +
    "[ -f \"$d/$k-fail-$n\" ] && exit 1\n" +
    "\"$real\" \"$@\"; rc=$?\n" +
    "[ -f \"$d/$k-after-$n\" ] && \"$mvr\" -fT -- \"$d/$k-after-$n\" \"$target\"\n" +
    "if [ -f \"$d/$k-hold-$n\" ]; then\n" +
    "  ( exec 3<>\"$target\"; : > \"$d/holding\"\n" +
    "    while [ ! -f \"$d/release\" ]; do sleep 0.02; done\n" +
    "    truncate -s 0 /dev/fd/3; cat \"$d/$k-hold-$n\" >&3; : > \"$d/written\" ) </dev/null >/dev/null 2>&1 &\n" +
    "  while [ ! -f \"$d/holding\" ]; do sleep 0.01; done\n" +
    "fi\n" +
    "[ -f \"$d/$k-signal-$n\" ] && kill -\"$(cat \"$d/$k-signal-$n\")\" \"$PPID\"\n" +
    "exit $rc\n"
  fs.writeFileSync(path.join(dir, "mv"), shim, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, "rm"), shim, { mode: 0o755 })
  return {
    env: Object.assign({}, process.env, { PATH: dir + ":" + process.env.PATH }),
    calls: kind => {
      const f = path.join(dir, "count-" + kind)
      return fs.existsSync(f) ? Number(fs.readFileSync(f, "utf8")) : 0
    },
    // Lets a held editor write, and waits until it has.
    release: () => {
      fs.writeFileSync(path.join(dir, "release"), "")
      spawnSync("sh", ["-c", "while [ ! -f \"$1\" ]; do sleep 0.02; done", "sh", path.join(dir, "written")], { timeout: 5000 })
    }
  }
}

function runRemoveIfUnchanged(file, hash, env) {
  return spawnSync("sh", ["-c", P.REMOVE_IF_UNCHANGED_SCRIPT, "sh", file, hash], { env: env || process.env }).status
}

function leftoverTemps(dir) {
  return fs.readdirSync(dir).filter(name => name.indexOf(".barcraft.") === 0)
}

// `pairs` is [path, md5, path, md5, ...], as SkinStore.removeSkinFiles passes them.
function runRemoveSkins(pairs, env) {
  const r = spawnSync("sh", ["-c", P.REMOVE_SKIN_FILES_SCRIPT, "sh", ...pairs], { encoding: "utf8", env: env || process.env })
  return r.status
}

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-store-test-"))
  const userDir = path.join(root, "bar", "skins")
  const legacyDir = path.join(root, "bar-skins")
  fs.mkdirSync(userDir, { recursive: true })
  fs.mkdirSync(legacyDir, { recursive: true })
  return { root, userDir, legacyDir }
}

function cleanupDir(dir) {
  // Restore write bits so rmSync always succeeds even after read-only tests.
  function chmodAll(p) {
    let st
    try { st = fs.lstatSync(p) } catch (_) { return }
    if (st.isSymbolicLink()) return
    if (st.isDirectory()) {
      try { fs.chmodSync(p, 0o755) } catch (_) {}
      for (const name of fs.readdirSync(p)) chmodAll(path.join(p, name))
    } else {
      try { fs.chmodSync(p, 0o644) } catch (_) {}
    }
  }
  chmodAll(dir)
  fs.rmSync(dir, { recursive: true, force: true })
}

function loadEngineHarness(userDir, legacyDir, pendingOps) {
  const qml = fs.readFileSync(path.join(__dirname, "..", "SkinEngine.qml"), "utf8")
  function method(name) {
    const re = new RegExp("^  (function " + name + "\\([^\\n]*\\) \\{[\\s\\S]*?^  \\})", "m")
    const m = qml.match(re)
    assert.ok(m, "missing method " + name + " in SkinEngine.qml")
    return m[1]
  }
  const notices = []
  const armedConfirmations = []
  const renamedEvents = []
  const jobs = []
  let rescans = 0
  let persists = 0
  const hashes = {}
  const ctx = vm.createContext({
    SkinParser: P,
    SkinHistory: H,
    Qt: { md5, callLater: fn => fn() },
    console,
    userSkins: [],
    builtinSkins: P.builtinSkins(),
    userSkinsDir: userDir,
    legacySkinsDir: legacyDir,
    revision: 0,
    standard: false,
    followTheme: false,
    themeSkin: null,
    activeSkinId: "floating",
    prefs: P.normalizePrefs({}),
    stateLoaded: true,
    _renamedSkinIds: {},
    _initialScanDone: true,
    presetsVersion: P.PRESETS_VERSION,
    studioButtonPlaced: true,
    preBlurBackground: "",
    hasCustomDraft: false,
    draftBaseHash: "",
    customSkin: P.defaultSkin(),
    monitorSkins: {},
    monitorDrafts: {},
    monitorDraftBaseHashes: {},
    barConfig: null,
    _glassyBack: false,
    _undoLooks: [],
    _redoLooks: [],
    _stepOpen: false,
    _lastEdit: "",
    _lastEditAt: 0,
    _editTokens: {},
    _tokenEpoch: 0,
    _legacyWaits: 0,
    truncatedSkinCount: 0,
    _recentSavedSlugs: [],
    _lastPinnedRescanKey: "",
    previewSkin: null,
    previewScreen: "",
    strings: {
      t: k => {
        if (k === "status.skippedNote") return "newer format; skipped: %1"
        if (k === "status.newerFormatNote") return "newer format"
        return k
      }
    },
    persistDebounce: { restart: () => {} },
    persistState: () => { persists++ },
    notice: (key, arg, isError) => { notices.push({ key, arg, isError }) },
    saveOverwriteArmed: (rawName, screenTarget, expectedHash, expectedDest) => {
      armedConfirmations.push({ rawName, screenTarget, expectedHash, expectedDest })
    },
    skinRenamed: (oldId, newId) => { renamedEvents.push({ oldId, newId }) },
    store: {
      hashForPath: p => hashes[p] || "",
      recordHash: (p, t) => { hashes[p] = md5(t) },
      rescan: () => { rescans++ },
      readFileHash: (p, done) => {
        const r = spawnSync("sh", ["-c", P.READ_FILE_HASH_SCRIPT, "sh", String(p || "")], { encoding: "utf8" })
        if (!done) return
        if (r.status === 3) { done("missing"); return }
        if (r.status === 0) { done(P.sanitizeMd5(String(r.stdout || "").trim())); return }
        done("")
      },
      runJob: (argv, stdin, done) => {
        jobs.push({ argv, stdin })
        if (done) done(0)
      },
      legacySiblingPath: p => {
        const prefix = userDir + "/"
        if (p.indexOf(prefix) !== 0) return ""
        return path.join(legacyDir, p.slice(prefix.length))
      },
      writeFile: (dest, content, done, opts) => {
        const exec = () => {
          const code = runWriteFile(dest, content, opts)
          if (code === 0) {
            hashes[dest] = md5(content)
            if (opts && opts.removeAfter && opts.removeAfter !== dest) delete hashes[opts.removeAfter]
          }
          if (done) done(code === 0, code)
        }
        if (pendingOps) pendingOps.push(exec)
        else exec()
      },
      removeSkinFiles: (paths, done, expectedHashes) => {
        const exec = () => {
          const hasPinned = expectedHashes && typeof expectedHashes === "object"
          const code = runRemoveSkins(paths.flatMap(p => [p, P.sanitizeMd5(hasPinned ? expectedHashes[p] : hashes[p])]))
          if (code === 0) paths.forEach(p => { delete hashes[p] })
          if (done) done(code === 0, code)
        }
        if (pendingOps) pendingOps.push(exec)
        else exec()
      },
      // Mirrors SkinStore.removeLegacySibling.
      removeLegacySibling: (p, onKept, expectedHash) => {
        const sibling = ctx.store.legacySiblingPath(p)
        const hasPinned = expectedHash !== undefined
        const h = hasPinned ? P.sanitizeMd5(expectedHash) : hashes[sibling]
        if (!sibling || !h) return
        const pinnedMap = hasPinned ? { [sibling]: h } : null
        ctx.store.removeSkinFiles([sibling], (ok, code) => {
          if (ok) return
          rescans++
          if ((code === 3 || code === 5) && onKept) onKept()
        }, pinnedMap)
      }
    }
  })
  Object.defineProperty(ctx, "usingThemeSkin", {
    get() { return ctx.followTheme && ctx.themeSkin !== null && !ctx.hasCustomDraft }
  })
  Object.defineProperty(ctx, "committedSkin", {
    get() {
      if (ctx.hasCustomDraft && ctx.customSkin) return ctx.customSkin
      if (ctx.followTheme && ctx.themeSkin) return ctx.themeSkin
      return ctx.findSkinById(ctx.activeSkinId) || P.defaultSkin()
    }
  })
  Object.defineProperty(ctx, "activeSkin", {
    get() { return (ctx.previewSkin && ctx.previewScreen === "") ? ctx.previewSkin : ctx.committedSkin }
  })
  qmlTypes(ctx, "SkinEngine.qml")
  const fns = [
    "normalizeTarget", "_tokenFor", "_bumpToken", "_setMonitorDraft",
    "_look", "_remember", "_closeStep", "undo", "redo", "_stepTo", "_wear", "_updateLooks", "_ownGlassy", "currentOmarchyBackground",
    "_draftBaseHashFor", "_setDraftBaseHash", "_captureDraftBaseHash",
    "_rememberSavedSlug", "_forgetSavedSlug",
    "findSkinById", "isUserSkin", "monitorSkinFor", "monitorDraftFor", "hasDraftFor", "committedSkinFor",
    "standardFor", "currentName",
    "targetBaseId", "isSkinShared", "clearPreview",
    "builtinIdTaken", "slugForName", "skinPath", "replaceUserSkin",
    "selectSkin", "selectForScreen", "updateField", "resetTarget", "importText",
    "exportToml", "copyToml",
    "saveUserSkin", "renameUserSkin", "deleteSnapshotFor", "deleteUserSkin",
    "stateJson", "applyState", "_migrateRenamedIds"
  ]
  vm.runInContext("var engine = this;\n" + fns.map(method).join("\n"), ctx)
  return { ctx, notices, armedConfirmations, renamedEvents, jobs, hashes, getRescans: () => rescans, getPersists: () => persists }
}

test("failed delete preserves Studio state, monitor assignments, and reports error", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "neon.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    fs.writeFileSync(file, content, "utf8")
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(content, "neon", "user"), { id: "neon", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "neon"
    h.ctx.monitorSkins = { "DP-2": "neon" }
    h.ctx.store.recordHash(file, content)

    // Make skin directory read-only (skip assertion if running as root, since root ignores 0555).
    fs.chmodSync(env.userDir, 0o555)
    if (process.getuid && process.getuid() === 0) return

    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.existsSync(file), true)
    assert.strictEqual(h.ctx.userSkins.length, 1)
    assert.strictEqual(h.ctx.monitorSkins["DP-2"], "neon")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.deleteFailed")
    assert.strictEqual(h.notices[h.notices.length - 1].isError, true)
  } finally {
    cleanupDir(env.root)
  }
})

test("confirmed delete removes both primary and shadowed legacy skin files", () => {
  const env = makeTempEnv()
  try {
    const primary = path.join(env.userDir, "neon.toml")
    const legacy = path.join(env.legacyDir, "neon.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    fs.writeFileSync(primary, content, "utf8")
    fs.writeFileSync(legacy, content, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(content, "neon", "user"), { id: "neon", path: primary })
    h.ctx.userSkins = [skin]
    h.ctx.monitorSkins = { "DP-2": "neon" }
    h.ctx.store.recordHash(primary, content)
    h.ctx.store.recordHash(legacy, content)

    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.existsSync(primary), false)
    assert.strictEqual(fs.existsSync(legacy), false)
    assert.strictEqual(h.ctx.userSkins.length, 0)
    assert.strictEqual(h.ctx.monitorSkins["DP-2"], undefined)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.deleted")
  } finally {
    cleanupDir(env.root)
  }
})

test("delete keeps a skin edited on disk since the last scan and asks again", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "neon.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    const edited = content.replace(/height\s*=\s*34/, "height = 40")
    assert.notStrictEqual(edited, content)
    fs.writeFileSync(file, content, "utf8")
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    h.ctx.userSkins = [Object.assign(P.parseToml(content, "neon", "user"), { id: "neon", path: file })]
    h.ctx.store.recordHash(file, content)
    fs.writeFileSync(file, edited, "utf8")

    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.readFileSync(file, "utf8"), edited)
    assert.strictEqual(h.ctx.userSkins.length, 1)
    assert.strictEqual(h.getRescans(), 1)
    assert.deepStrictEqual(h.notices[h.notices.length - 1], { key: "status.deleteChangedExternally", arg: "Neon", isError: true })
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])

    // After the rescan has read the edit, deleting again removes it.
    h.ctx.store.recordHash(file, edited)
    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.existsSync(file), false)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.deleted")
  } finally {
    cleanupDir(env.root)
  }
})

test("delete never removes a skin file Barcraft has not read", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "neon.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    fs.writeFileSync(file, content, "utf8")
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    h.ctx.userSkins = [Object.assign(P.parseToml(content, "neon", "user"), { id: "neon", path: file })]

    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.readFileSync(file, "utf8"), content)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.deleteChangedExternally")
  } finally {
    cleanupDir(env.root)
  }
})

test("delete keeps the shadowed legacy copy when it changed since the last scan", () => {
  const env = makeTempEnv()
  try {
    const primary = path.join(env.userDir, "neon.toml")
    const legacy = path.join(env.legacyDir, "neon.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    const edited = content.replace(/height\s*=\s*34/, "height = 28")
    assert.notStrictEqual(edited, content)
    fs.writeFileSync(primary, content, "utf8")
    fs.writeFileSync(legacy, content, "utf8")
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    h.ctx.userSkins = [Object.assign(P.parseToml(content, "neon", "user"), { id: "neon", path: primary })]
    h.ctx.store.recordHash(primary, content)
    h.ctx.store.recordHash(legacy, content)
    fs.writeFileSync(legacy, edited, "utf8")

    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.existsSync(primary), false)
    assert.strictEqual(fs.readFileSync(legacy, "utf8"), edited)
    assert.strictEqual(h.ctx.userSkins.length, 0)
    assert.deepStrictEqual(h.notices[h.notices.length - 1], { key: "status.legacyCopyKept", arg: "Neon", isError: true })
    assert.deepStrictEqual(leftoverTemps(env.legacyDir), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("REMOVE_SKIN_FILES_SCRIPT puts back a skin saved just before it is taken aside, and wants path/MD5 pairs", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "neon.toml")
    const ours = "[bar-skin]\nname = \"Neon\"\nheight = 34\n"
    const theirs = "[bar-skin]\nname = \"Neon\"\nheight = 44\n"
    fs.writeFileSync(file, ours, "utf8")
    const race = mvRaceEnv(env.root, file, { take: { before: { 1: theirs } } })
    assert.strictEqual(runRemoveSkins([file, md5(ours)], race.env), 3)
    assert.strictEqual(fs.readFileSync(file, "utf8"), theirs)
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])

    assert.strictEqual(runRemoveSkins([file]), 1)
    assert.strictEqual(fs.existsSync(file), true)
    assert.strictEqual(runRemoveSkins([file, md5(theirs), path.join(env.userDir, "gone.toml"), md5(ours)]), 0)
    assert.strictEqual(fs.existsSync(file), false)
  } finally {
    cleanupDir(env.root)
  }
})

test("concurrent external edit blocks silent overwrite, keeps draft, and lets confirmed overwrite win", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "studio-skin.toml")
    const initial = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 30 }, "studio-skin", "user"))
    fs.writeFileSync(file, initial, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(initial, "studio-skin", "user"), { id: "studio-skin", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "studio-skin"
    h.hashes[file] = md5(initial)

    // User edits height in Studio (draft = 40), while an editor externally changes height to 46 on disk.
    h.ctx.updateField("height", 40, "")
    const external = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 46 }, "studio-skin", "user"))
    fs.writeFileSync(file, external, "utf8")

    h.ctx.saveUserSkin("Studio Skin", false, "")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saveChangedExternally")
    assert.strictEqual(h.ctx.hasCustomDraft, true)
    assert.strictEqual(h.ctx.committedSkin.height, 40)
    assert.strictEqual(fs.readFileSync(file, "utf8"), external)
    assert.ok(h.getRescans() >= 1)
    // The rescan reads the external version; confirmation was pinned to external's hash.
    assert.strictEqual(h.armedConfirmations[h.armedConfirmations.length - 1].expectedHash, md5(external))
    h.hashes[file] = md5(external)

    // Confirmed overwrite with the armed hash writes Studio's version cleanly.
    h.ctx.saveUserSkin("Studio Skin", true, "", h.armedConfirmations[h.armedConfirmations.length - 1].expectedHash)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saved")
    assert.strictEqual(h.ctx.hasCustomDraft, false)
    assert.strictEqual(P.parseToml(fs.readFileSync(file, "utf8"), "studio-skin", "user").height, 40)
  } finally {
    cleanupDir(env.root)
  }
})

test("a confirmed overwrite still stops for an edit made after the warning even if the watcher already rescanned it", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "studio-skin.toml")
    const initial = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 30 }, "studio-skin", "user"))
    const external = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 46 }, "studio-skin", "user"))
    const later = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 52 }, "studio-skin", "user"))
    fs.writeFileSync(file, initial, "utf8")
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    h.ctx.userSkins = [Object.assign(P.parseToml(initial, "studio-skin", "user"), { id: "studio-skin", path: file })]
    h.ctx.activeSkinId = "studio-skin"
    h.hashes[file] = md5(initial)

    h.ctx.updateField("height", 40, "")
    fs.writeFileSync(file, external, "utf8")
    h.ctx.saveUserSkin("Studio Skin", false, "")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saveChangedExternally")
    const firstArmed = h.armedConfirmations[h.armedConfirmations.length - 1]
    assert.strictEqual(firstArmed.expectedHash, md5(external))
    h.hashes[file] = md5(external)

    // Another edit lands after the warning AND the watcher updates store.skinHashes
    // to `later` before the user presses Save a second time.
    fs.writeFileSync(file, later, "utf8")
    h.hashes[file] = md5(later)
    h.ctx.saveUserSkin("Studio Skin", true, "", firstArmed.expectedHash)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saveChangedExternally")
    assert.strictEqual(fs.readFileSync(file, "utf8"), later)
    assert.strictEqual(h.ctx.hasCustomDraft, true)

    // The second warning armed confirmation for `later`; confirming that writes Studio's version.
    const secondArmed = h.armedConfirmations[h.armedConfirmations.length - 1]
    assert.strictEqual(secondArmed.expectedHash, md5(later))
    h.ctx.saveUserSkin("Studio Skin", true, "", secondArmed.expectedHash)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saved")
    assert.strictEqual(P.parseToml(fs.readFileSync(file, "utf8"), "studio-skin", "user").height, 40)
  } finally {
    cleanupDir(env.root)
  }
})

test("slow async save that finishes after switching skins never clobbers the user's newer choice", () => {
  const env = makeTempEnv()
  try {
    const pending = []
    const h = loadEngineHarness(env.userDir, env.legacyDir, pending)
    h.ctx.updateField("height", 44, "")

    const res = h.ctx.saveUserSkin("Late Save", false, "")
    assert.strictEqual(res.ok, true)
    assert.strictEqual(pending.length, 1)

    // Before the disk write finishes, the user switches to Islands.
    h.ctx.selectSkin("islands")
    assert.strictEqual(h.ctx.activeSkinId, "islands")

    // Now the earlier save finishes.
    pending[0]()
    assert.strictEqual(fs.existsSync(path.join(env.userDir, "late-save.toml")), true)
    assert.strictEqual(h.ctx.findSkinById("late-save").height, 44)
    // User's newer choice ("islands") stays active!
    assert.strictEqual(h.ctx.activeSkinId, "islands")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.savedKeptDraft")
  } finally {
    cleanupDir(env.root)
  }
})

test("rename rolls back cleanly if old file cannot be removed instead of leaving duplicates", () => {
  const env = makeTempEnv()
  try {
    const oldFile = path.join(env.legacyDir, "old-skin.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "old-skin", name: "Old Skin", height: 32 }, "old-skin", "user"))
    fs.writeFileSync(oldFile, content, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(content, "old-skin", "user"), { id: "old-skin", path: oldFile })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "old-skin"
    h.ctx.store.recordHash(oldFile, content)

    // Legacy dir is read-only so oldFile cannot be unlinked, while userDir is writable.
    fs.chmodSync(env.legacyDir, 0o555)
    if (process.getuid && process.getuid() === 0) return

    h.ctx.renameUserSkin("old-skin", "New Skin")
    assert.strictEqual(fs.existsSync(oldFile), true)
    assert.strictEqual(fs.existsSync(path.join(env.userDir, "new-skin.toml")), false)
    assert.strictEqual(h.ctx.userSkins[0].id, "old-skin")
    assert.strictEqual(h.renamedEvents.length, 0)
    assert.strictEqual(h.notices[h.notices.length - 1].isError, true)
  } finally {
    cleanupDir(env.root)
  }
})

test("editing a skin shared by two screens prompts before overwriting and Save As assigns only to the selected screen", () => {
  const env = makeTempEnv()
  try {
    const sharedFile = path.join(env.userDir, "shared.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "shared", name: "Shared", height: 30 }, "shared", "user"))
    fs.writeFileSync(sharedFile, content, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(content, "shared", "user"), { id: "shared", path: sharedFile })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "shared"
    h.ctx.monitorSkins = { "DP-2": "shared" }

    // Edit DP-2 only.
    h.ctx.updateField("height", 44, "DP-2")
    assert.strictEqual(h.ctx.committedSkinFor("DP-2").height, 44)
    assert.strictEqual(h.ctx.committedSkinFor("").height, 30)

    // Saving with the shared name requires confirmation because Main skin also uses it.
    const clash = h.ctx.saveUserSkin("Shared", false, "DP-2")
    assert.strictEqual(clash.needsConfirm, true)

    // Save As under a new name assigns the new skin only to DP-2 and leaves Main on Shared.
    const saved = h.ctx.saveUserSkin("Portrait Tall", false, "DP-2")
    assert.strictEqual(saved.ok, true)
    assert.strictEqual(h.ctx.monitorSkins["DP-2"], "portrait-tall")
    assert.strictEqual(h.ctx.monitorDrafts["DP-2"], undefined)
    assert.strictEqual(h.ctx.activeSkinId, "shared")
    assert.strictEqual(h.ctx.committedSkinFor("").height, 30)
  } finally {
    cleanupDir(env.root)
  }
})

test("delete commits on the skin's own file even when its legacy sibling can't be removed", () => {
  const env = makeTempEnv()
  try {
    const primary = path.join(env.userDir, "neon.toml")
    const elsewhere = path.join(env.root, "elsewhere.toml")
    const legacy = path.join(env.legacyDir, "neon.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    fs.writeFileSync(primary, content, "utf8")
    fs.writeFileSync(elsewhere, content, "utf8")
    fs.symlinkSync(elsewhere, legacy)

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(content, "neon", "user"), { id: "neon", path: primary })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "neon"
    h.ctx.store.recordHash(primary, content)

    h.ctx.deleteUserSkin("neon")
    assert.strictEqual(fs.existsSync(primary), false)
    // The symlink is left alone (the scan never loads symlinks anyway).
    assert.strictEqual(fs.lstatSync(legacy).isSymbolicLink(), true)
    assert.strictEqual(fs.existsSync(elsewhere), true)
    assert.strictEqual(h.ctx.userSkins.length, 0)
    // The bar keeps the deleted skin on as an unsaved draft.
    assert.strictEqual(h.ctx.hasCustomDraft, true)
    assert.strictEqual(h.ctx.committedSkin.height, 34)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.deleted")
  } finally {
    cleanupDir(env.root)
  }
})

test("rename removes the shadowed legacy copy of the old name", () => {
  const env = makeTempEnv()
  try {
    const primary = path.join(env.userDir, "foo.toml")
    const legacy = path.join(env.legacyDir, "foo.toml")
    const content = P.serializeToml(P.normalizeSkin({ id: "foo", name: "Foo", height: 34 }, "foo", "user"))
    fs.writeFileSync(primary, content, "utf8")
    fs.writeFileSync(legacy, content, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(content, "foo", "user"), { id: "foo", path: primary })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "foo"
    h.ctx.store.recordHash(primary, content)
    h.ctx.store.recordHash(legacy, content)

    assert.strictEqual(h.ctx.renameUserSkin("foo", "Bar"), "bar")
    assert.strictEqual(fs.existsSync(path.join(env.userDir, "bar.toml")), true)
    assert.strictEqual(fs.existsSync(primary), false)
    assert.strictEqual(fs.existsSync(legacy), false)
    assert.strictEqual(h.ctx.activeSkinId, "bar")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.renamed")
  } finally {
    cleanupDir(env.root)
  }
})

test("a 0.6 choice of a saved 'Draft' or 'Standard' skin follows its new id", () => {
  const env = makeTempEnv()
  try {
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    h.ctx.activeSkinId = "draft"
    h.ctx.monitorSkins = { "DP-2": "standard", "HDMI-A-1": "theme", "eDP-1": "islands" }
    h.ctx._renamedSkinIds = { draft: "draft-saved", standard: "standard-saved", theme: "theme-saved" }
    h.ctx._migrateRenamedIds()
    assert.strictEqual(h.ctx.activeSkinId, "draft-saved")
    assert.strictEqual(JSON.stringify(h.ctx.monitorSkins), JSON.stringify({ "DP-2": "standard-saved", "HDMI-A-1": "theme", "eDP-1": "islands" }))
    assert.strictEqual(h.getPersists(), 1)

    // Nothing to move: no write.
    h.ctx._migrateRenamedIds()
    assert.strictEqual(h.getPersists(), 1)

    // Pre-0.99 state (presetsVersion 1) migrates saved skins colliding with new
    // built-in preset ids exactly once, while keeping "theme" references intact.
    h.ctx.presetsVersion = 1
    h.ctx.activeSkinId = "crystal"
    h.ctx.monitorSkins = { "DP-2": "liquid", "HDMI-A-1": "theme" }
    h.ctx._renamedSkinIds = { crystal: "crystal-saved", liquid: "liquid-saved", theme: "theme-saved" }
    h.ctx._migrateRenamedIds()
    assert.strictEqual(h.ctx.activeSkinId, "crystal-saved")
    assert.strictEqual(JSON.stringify(h.ctx.monitorSkins), JSON.stringify({ "DP-2": "liquid-saved", "HDMI-A-1": "theme" }))
    assert.strictEqual(h.ctx.presetsVersion, P.PRESETS_VERSION)
    assert.strictEqual(h.getPersists(), 2)

    // Once migrated (presetsVersion >= 2), picking the new built-in "crystal" stays on "crystal".
    h.ctx.activeSkinId = "crystal"
    h.ctx._migrateRenamedIds()
    assert.strictEqual(h.ctx.activeSkinId, "crystal")
    assert.strictEqual(h.getPersists(), 2)

    // 0.99.1 (presetsVersion 2) already had the built-in "crystal", so whoever
    // chose that keeps it. A saved "nord" was the only one, and stays on too.
    h.ctx.presetsVersion = 2
    h.ctx.monitorSkins = { "DP-2": "nord", "HDMI-A-1": "liquid" }
    h.ctx.monitorDrafts = { "DP-3": Object.assign(P.copySkin(P.builtinSkins()[0]), { id: "nord" }) }
    h.ctx._renamedSkinIds = { crystal: "crystal-saved", liquid: "liquid-saved", nord: "nord-saved" }
    h.ctx._migrateRenamedIds()
    assert.strictEqual(h.ctx.activeSkinId, "crystal")
    assert.strictEqual(JSON.stringify(h.ctx.monitorSkins), JSON.stringify({ "DP-2": "nord-saved", "HDMI-A-1": "liquid" }))
    assert.strictEqual(h.ctx.monitorDrafts["DP-3"].id, "nord-saved")
    assert.strictEqual(h.ctx.presetsVersion, P.PRESETS_VERSION)

    // The built-in Nord, picked after that, stays as well.
    h.ctx.activeSkinId = "nord"
    h.ctx._migrateRenamedIds()
    assert.strictEqual(h.ctx.activeSkinId, "nord")
  } finally {
    cleanupDir(env.root)
  }
})

// SkinStore's hash bookkeeping, run from the QML source.
function loadStoreHashes() {
  const qml = fs.readFileSync(path.join(__dirname, "..", "SkinStore.qml"), "utf8")
  function method(name) {
    const re = new RegExp("^  (function " + name + "\\([^\\n]*\\) \\{[\\s\\S]*?^  \\})", "m")
    const m = qml.match(re)
    assert.ok(m, "missing method " + name + " in SkinStore.qml")
    return m[1]
  }
  const ctx = vm.createContext({ Qt: { md5 }, skinHashes: {}, _hashGen: 0, _hashGenByPath: {}, _scanStartGen: 0 })
  qmlTypes(ctx, "SkinStore.qml")
  vm.runInContext(["hashForPath", "recordHash", "clearHash", "_touchHash", "_mergeScanHashes"].map(method).join("\n"), ctx)
  return ctx
}

test("a scan that started before a save never puts back the hash the save replaced", () => {
  const s = loadStoreHashes()
  s.recordHash("/s/foo.toml", "v1")
  s.recordHash("/s/gone.toml", "old")
  // A scan starts and reads v1 / old ...
  s._scanStartGen = s._hashGen
  const scanned = { "/s/foo.toml": md5("v1"), "/s/gone.toml": md5("old"), "/s/other.toml": md5("x") }
  // ... while Barcraft saves foo again and removes gone.
  s.recordHash("/s/foo.toml", "v2")
  s.clearHash("/s/gone.toml")
  s.skinHashes = s._mergeScanHashes(scanned)
  assert.strictEqual(s.hashForPath("/s/foo.toml"), md5("v2"))
  assert.strictEqual(s.hashForPath("/s/gone.toml"), "")
  assert.strictEqual(s.hashForPath("/s/other.toml"), md5("x"))

  // A scan that starts after the save takes what is on disk.
  s._scanStartGen = s._hashGen
  s.skinHashes = s._mergeScanHashes({ "/s/foo.toml": md5("edited elsewhere") })
  assert.strictEqual(s.hashForPath("/s/foo.toml"), md5("edited elsewhere"))
})

test("external edit followed by watcher rescan still blocks silent overwrite on Save", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "studio-skin.toml")
    const initial = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 30 }, "studio-skin", "user"))
    fs.writeFileSync(file, initial, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(initial, "studio-skin", "user"), { id: "studio-skin", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "studio-skin"
    h.hashes[file] = md5(initial)

    // User starts editing in Studio (height 30 -> 40); draft captures initial file hash.
    h.ctx.updateField("height", 40, "")
    assert.strictEqual(h.ctx.draftBaseHash, md5(initial))

    // External editor saves height 46 AND the watcher rescans (updating live store hash to external).
    const external = P.serializeToml(P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 46 }, "studio-skin", "user"))
    fs.writeFileSync(file, external, "utf8")
    h.hashes[file] = md5(external)

    // Save must still compare against the draft's starting hash and block silent clobber.
    const res = h.ctx.saveUserSkin("Studio Skin", false, "")
    assert.strictEqual(res.ok, true)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saveChangedExternally")
    assert.strictEqual(h.ctx.hasCustomDraft, true)
    assert.strictEqual(h.ctx.committedSkin.height, 40)
    assert.strictEqual(fs.readFileSync(file, "utf8"), external)

    // Confirmed overwrite with the armed hash writes Studio's version and clears the draft hash.
    const armed = h.armedConfirmations[h.armedConfirmations.length - 1]
    assert.strictEqual(armed.expectedHash, md5(external))
    h.ctx.saveUserSkin("Studio Skin", true, "", armed.expectedHash)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saved")
    assert.strictEqual(h.ctx.hasCustomDraft, false)
    assert.strictEqual(h.ctx.draftBaseHash, "")
    assert.strictEqual(P.parseToml(fs.readFileSync(file, "utf8"), "studio-skin", "user").height, 40)
  } finally {
    cleanupDir(env.root)
  }
})

test("persisted draft survives shell restart and still blocks overwriting a newer external edit", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "persisted.toml")
    const initial = P.serializeToml(P.normalizeSkin({ id: "persisted", name: "Persisted", height: 30 }, "persisted", "user"))
    fs.writeFileSync(file, initial, "utf8")

    // Session 1: edit skin and persist state to shell.json.
    const h1 = loadEngineHarness(env.userDir, env.legacyDir)
    const skin1 = Object.assign(P.parseToml(initial, "persisted", "user"), { id: "persisted", path: file })
    h1.ctx.userSkins = [skin1]
    h1.ctx.activeSkinId = "persisted"
    h1.hashes[file] = md5(initial)
    h1.ctx.updateField("height", 42, "")
    const persistedJson = JSON.parse(h1.ctx.stateJson())
    assert.strictEqual(persistedJson.draftBaseHash, md5(initial))

    // External editor changes file while shell restarts.
    const external = P.serializeToml(P.normalizeSkin({ id: "persisted", name: "Persisted", height: 48 }, "persisted", "user"))
    fs.writeFileSync(file, external, "utf8")

    // Session 2: fresh engine scans the new external file and reloads persisted shell.json state.
    const h2 = loadEngineHarness(env.userDir, env.legacyDir)
    const skin2 = Object.assign(P.parseToml(external, "persisted", "user"), { id: "persisted", path: file })
    h2.ctx.userSkins = [skin2]
    h2.hashes[file] = md5(external)
    h2.ctx.applyState(P.stateFromJson(persistedJson, id => h2.ctx.findSkinById(id)))
    assert.strictEqual(h2.ctx.draftBaseHash, md5(initial))

    // Save is blocked because disk has external (48), not the draft's base (30).
    h2.ctx.saveUserSkin("Persisted", false, "")
    assert.strictEqual(h2.notices[h2.notices.length - 1].key, "status.saveChangedExternally")
    assert.strictEqual(fs.readFileSync(file, "utf8"), external)

    // Saving under a new name preserves both versions cleanly.
    const saveAs = h2.ctx.saveUserSkin("Persisted Copy", false, "")
    assert.strictEqual(saveAs.ok, true)
    assert.strictEqual(fs.readFileSync(file, "utf8"), external)
    assert.strictEqual(P.parseToml(fs.readFileSync(path.join(env.userDir, "persisted-copy.toml"), "utf8"), "persisted-copy", "user").height, 42)
  } finally {
    cleanupDir(env.root)
  }
})

test("draft restored from 0.7.0 state without a recorded base hash asks before overwriting", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "legacy-draft.toml")
    const onDisk = P.serializeToml(P.normalizeSkin({ id: "legacy-draft", name: "Legacy Draft", height: 46 }, "legacy-draft", "user"))
    fs.writeFileSync(file, onDisk, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(onDisk, "legacy-draft", "user"), { id: "legacy-draft", path: file })
    h.ctx.userSkins = [skin]
    h.hashes[file] = md5(onDisk)
    // 0.7.0 shell.json had no draftBaseHash field.
    const st = P.stateFromJson({
      skin: "legacy-draft",
      draft: { id: "legacy-draft", name: "Legacy Draft", height: 38 }
    }, id => h.ctx.findSkinById(id))
    h.ctx.applyState(st)
    assert.strictEqual(h.ctx.hasCustomDraft, true)
    assert.strictEqual(h.ctx.draftBaseHash, "")

    // Unconfirmed Save must ask first rather than silently overwriting disk.
    const first = h.ctx.saveUserSkin("Legacy Draft", false, "")
    assert.strictEqual(first.ok, false)
    assert.strictEqual(first.needsConfirm, true)
    assert.strictEqual(first.confirmHash, md5(onDisk))
    assert.strictEqual(fs.readFileSync(file, "utf8"), onDisk)

    // Confirmed overwrite without the pinned hash refuses and re-prompts.
    const unpinned = h.ctx.saveUserSkin("Legacy Draft", true, "")
    assert.strictEqual(unpinned.ok, false)
    assert.strictEqual(unpinned.needsConfirm, true)

    // Confirmed overwrite with the pinned hash writes Studio's draft.
    const confirmed = h.ctx.saveUserSkin("Legacy Draft", true, "", first.confirmHash)
    assert.strictEqual(confirmed.ok, true)
    assert.strictEqual(P.parseToml(fs.readFileSync(file, "utf8"), "legacy-draft", "user").height, 38)
  } finally {
    cleanupDir(env.root)
  }
})

test("per-monitor draft blocks external overwrite after rescan, and paste+undo preserves base hash", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "portrait.toml")
    const initial = P.serializeToml(P.normalizeSkin({ id: "portrait", name: "Portrait", height: 32 }, "portrait", "user"))
    fs.writeFileSync(file, initial, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(initial, "portrait", "user"), { id: "portrait", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "floating"
    h.ctx.monitorSkins = { "DP-2": "portrait" }
    h.hashes[file] = md5(initial)

    // Edit DP-2 (exclusive owner of portrait): captures base hash.
    h.ctx.updateField("height", 44, "DP-2")
    assert.strictEqual(h.ctx.monitorDraftBaseHashes["DP-2"], md5(initial))

    // Paste another skin named "Portrait" onto DP-2: saving it must ask before overwriting on-disk portrait.toml.
    assert.strictEqual(h.ctx.importText("[bar-skin]\nname = \"Portrait\"\nheight = 50\n", "DP-2"), true)
    assert.strictEqual(h.ctx.monitorDraftBaseHashes["DP-2"], undefined)
    const pasteSave = h.ctx.saveUserSkin("Portrait", false, "DP-2")
    assert.strictEqual(pasteSave.ok, false)
    assert.strictEqual(pasteSave.needsConfirm, true)

    // Undo restores the earlier draft (height 44) AND its original base hash.
    assert.strictEqual(h.ctx.undo(), true)
    assert.strictEqual(h.ctx.committedSkinFor("DP-2").height, 44)
    assert.strictEqual(h.ctx.monitorDraftBaseHashes["DP-2"], md5(initial))

    // External edit + rescan on portrait.toml still blocks DP-2 Save.
    const external = P.serializeToml(P.normalizeSkin({ id: "portrait", name: "Portrait", height: 36 }, "portrait", "user"))
    fs.writeFileSync(file, external, "utf8")
    h.hashes[file] = md5(external)
    h.ctx.saveUserSkin("Portrait", false, "DP-2")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saveChangedExternally")
    assert.strictEqual(fs.readFileSync(file, "utf8"), external)
  } finally {
    cleanupDir(env.root)
  }
})

function seedUserSkin(h, file, fields) {
  const content = P.serializeToml(P.normalizeSkin(Object.assign({ id: "studio-skin", name: "Studio Skin" }, fields), "studio-skin", "user"))
  fs.writeFileSync(file, content, "utf8")
  const skin = Object.assign(P.parseToml(content, "studio-skin", "user"), { id: "studio-skin", path: file, source: "user" })
  h.ctx.userSkins = [skin]
  h.ctx.activeSkinId = "studio-skin"
  h.hashes[file] = md5(content)
  return content
}

test("saving a draft of a legacy-folder skin writes the new folder without a false conflict", () => {
  const env = makeTempEnv()
  try {
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    seedUserSkin(h, path.join(env.legacyDir, "studio-skin.toml"), { height: 30 })
    h.ctx.updateField("height", 40, "")
    h.ctx.saveUserSkin("Studio Skin", false, "")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saved")
    const saved = path.join(env.userDir, "studio-skin.toml")
    assert.strictEqual(P.parseToml(fs.readFileSync(saved, "utf8"), "studio-skin", "user").height, 40)
  } finally {
    cleanupDir(env.root)
  }
})

test("a draft kept through a slow save starts from the file that save wrote", () => {
  const env = makeTempEnv()
  try {
    const pending = []
    const h = loadEngineHarness(env.userDir, env.legacyDir, pending)
    const file = path.join(env.userDir, "studio-skin.toml")
    seedUserSkin(h, file, { height: 30 })
    h.ctx.updateField("height", 40, "")
    h.ctx.saveUserSkin("Studio Skin", false, "")
    h.ctx.updateField("radius", 9, "")
    pending.shift()()
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.savedKeptDraft")
    assert.strictEqual(h.ctx._draftBaseHashFor(""), md5(fs.readFileSync(file, "utf8")))
    h.ctx.saveUserSkin("Studio Skin", false, "")
    pending.shift()()
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saved")
    assert.strictEqual(P.parseToml(fs.readFileSync(file, "utf8"), "studio-skin", "user").radius, 9)
  } finally {
    cleanupDir(env.root)
  }
})

test("renaming the skin a draft started from carries the draft's base to the new file", () => {
  const env = makeTempEnv()
  try {
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    seedUserSkin(h, path.join(env.userDir, "studio-skin.toml"), { height: 30 })
    h.ctx.updateField("height", 40, "")
    const newSlug = h.ctx.renameUserSkin("studio-skin", "Renamed")
    const newFile = path.join(env.userDir, newSlug + ".toml")
    assert.strictEqual(h.ctx._draftBaseHashFor(""), md5(fs.readFileSync(newFile, "utf8")))
    h.ctx.saveUserSkin("Renamed", false, "")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.saved")
    assert.strictEqual(P.parseToml(fs.readFileSync(newFile, "utf8"), newSlug, "user").height, 40)
  } finally {
    cleanupDir(env.root)
  }
})

test("reloading state from shell.json while a save is in flight keeps the reloaded draft", () => {
  const env = makeTempEnv()
  try {
    const pending = []
    const h = loadEngineHarness(env.userDir, env.legacyDir, pending)
    seedUserSkin(h, path.join(env.userDir, "studio-skin.toml"), { height: 30 })
    h.ctx.updateField("height", 40, "")
    h.ctx.saveUserSkin("Studio Skin", false, "")
    const reloaded = P.normalizeSkin({ id: "studio-skin", name: "Studio Skin", height: 48 }, "studio-skin", "custom")
    h.ctx.applyState({ activeSkinId: "studio-skin", followTheme: false, standard: false, prefs: h.ctx.prefs,
      monitors: {}, monitorDrafts: {}, monitorDraftBaseHashes: {}, draft: reloaded, draftBaseHash: "" })
    pending.shift()()
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.savedKeptDraft")
    assert.strictEqual(h.ctx.hasCustomDraft, true)
    assert.strictEqual(h.ctx.committedSkin.height, 48)
  } finally {
    cleanupDir(env.root)
  }
})

test("skipped keys appear literally in the paste notice", () => {
  const env = makeTempEnv()
  try {
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    assert.strictEqual(h.ctx.importText("[bar-skin]\nformat = 2\nheight = 34\n\"a$&b\" = 1\n", ""), true)
    assert.ok(h.notices[h.notices.length - 1].arg.indexOf("a$&b") !== -1)
  } finally {
    cleanupDir(env.root)
  }
})

test("large skin pack past the 200-file limit cannot push pinned active, monitor, or saved skins out of the scan", () => {
  const env = makeTempEnv()
  try {
    const body = name => P.serializeToml(P.normalizeSkin({ id: name, name: name, height: 34 }, name, "user"))
    // Drop a 212-file skin pack (pack-001 .. pack-212) plus two late-alphabet user skins.
    for (let i = 1; i <= 212; i++) {
      const slug = "pack-" + String(i).padStart(3, "0")
      fs.writeFileSync(path.join(env.userDir, slug + ".toml"), body(slug), "utf8")
    }
    const mine = path.join(env.userDir, "zzz-mine.toml")
    const mon = path.join(env.legacyDir, "zzz-monitor.toml")
    fs.writeFileSync(mine, body("ZZZ Mine"), "utf8")
    fs.writeFileSync(mon, body("ZZZ Monitor"), "utf8")
    // Symlink and oversized file must be ignored and not counted toward the cap or truncated total.
    fs.symlinkSync(mine, path.join(env.userDir, "aaa-link.toml"))
    fs.writeFileSync(path.join(env.userDir, "aaa-huge.toml"), "x".repeat(40000), "utf8")

    function runScan(limit, pinned) {
      const r = spawnSync(
        "sh",
        ["-c", P.SCAN_SKINS_SCRIPT, "sh", String(limit), env.userDir, env.legacyDir, ...pinned],
        { encoding: "utf8" }
      )
      assert.strictEqual(r.status, 0, r.stderr)
      return JSON.parse(r.stdout)
    }

    // Without pinning, 200 files load, 14 are truncated, and zzz-* skins fall past the cap.
    const unpinned = runScan(P.MAX_SCANNED_SKINS, [])
    assert.strictEqual(unpinned.rows.length, P.MAX_SCANNED_SKINS)
    assert.strictEqual(unpinned.truncated, 14)
    assert.strictEqual(unpinned.rows.some(r => r.path === mine), false)
    assert.strictEqual(unpinned.rows.some(r => r.path === mon), false)

    // With pinned slugs (active main + monitor skin), both zzz-* skins load first, with no duplicates.
    const pinnedSlugs = P.pinnedScanSlugs("zzz-mine", { "DP-2": "zzz-monitor" }, null, {}, [], P.builtinSkins(), [])
    const pinned = runScan(P.MAX_SCANNED_SKINS, pinnedSlugs)
    assert.strictEqual(pinned.rows.length, P.MAX_SCANNED_SKINS)
    assert.strictEqual(pinned.truncated, 14)
    assert.strictEqual(pinned.rows.filter(r => r.path === mine).length, 1)
    assert.strictEqual(pinned.rows.filter(r => r.path === mon).length, 1)
    assert.strictEqual(pinned.rows.some(r => r.path.endsWith("aaa-link.toml")), false)
    assert.strictEqual(pinned.rows.some(r => r.path.endsWith("aaa-huge.toml")), false)
  } finally {
    cleanupDir(env.root)
  }
})

test("READ_FILE_SCRIPT rejects files larger than 1 MiB, symlinks, and growing multi-byte UTF-8 files", () => {
  const env = makeTempEnv()
  try {
    const big = path.join(env.root, "huge.toml")
    fs.writeFileSync(big, "a".repeat(1048577), "utf8")
    const rBig = spawnSync("sh", ["-c", P.READ_FILE_SCRIPT, "sh", big], { encoding: "utf8" })
    assert.strictEqual(rBig.status, 4)
    assert.strictEqual(rBig.stdout, "")

    const okFile = path.join(env.root, "ok.toml")
    fs.writeFileSync(okFile, "hello = 1\n", "utf8")
    const rOk = spawnSync("sh", ["-c", P.READ_FILE_SCRIPT, "sh", okFile], { encoding: "utf8" })
    assert.strictEqual(rOk.status, 0)
    assert.strictEqual(rOk.stdout, "hello = 1\n")

    // Exact 1 MiB multi-byte UTF-8 (262,144 × 4-byte emoji = 1,048,576 bytes, 524,288 UTF-16 units) passes.
    const exactUtf8 = path.join(env.root, "exact-utf8.toml")
    const exactText = "🦊".repeat(262144)
    assert.strictEqual(Buffer.byteLength(exactText, "utf8"), P.MAX_READ_FILE_BYTES)
    fs.writeFileSync(exactUtf8, exactText, "utf8")
    const rExact = spawnSync("sh", ["-c", P.READ_FILE_SCRIPT, "sh", exactUtf8], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 })
    assert.strictEqual(rExact.status, 0)
    assert.strictEqual(rExact.stdout, exactText)

    // Multi-byte UTF-8 file growing past 1 MiB AFTER stat (UTF-16 length 524,290 <= 1 MiB, UTF-8 bytes 1,048,580 > 1 MiB)
    // must be rejected in-script with exit 4 and empty stdout rather than returning a truncated prefix.
    const overUtf8 = path.join(env.root, "over-utf8.toml")
    fs.writeFileSync(overUtf8, "🦊".repeat(262145), "utf8")
    const fakeBin = path.join(env.root, "fake-stat-bin")
    fs.mkdirSync(fakeBin, { recursive: true })
    const statShim = path.join(fakeBin, "stat")
    fs.writeFileSync(statShim, "#!/bin/sh\necho 100\n", { mode: 0o755 })
    const rRace = spawnSync("sh", ["-c", P.READ_FILE_SCRIPT, "sh", overUtf8], {
      encoding: "utf8",
      env: Object.assign({}, process.env, { PATH: fakeBin + ":" + process.env.PATH })
    })
    assert.strictEqual(rRace.status, 4)
    assert.strictEqual(rRace.stdout, "")

    const link = path.join(env.root, "link.toml")
    fs.symlinkSync(okFile, link)
    const rLink = spawnSync("sh", ["-c", P.READ_FILE_SCRIPT, "sh", link], { encoding: "utf8" })
    assert.strictEqual(rLink.status, 4)
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT rollback preserves an external edit that replaced dest before rollback", () => {
  const env = makeTempEnv()
  try {
    const oldFile = path.join(env.userDir, "old.toml")
    const destFile = path.join(env.userDir, "new.toml")
    const oldBody = "[bar-skin]\nname = \"Old\"\nheight = 30\n"
    const newBody = "[bar-skin]\nname = \"New\"\nheight = 30\n"
    const externalBody = "[bar-skin]\nname = \"External\"\nheight = 48\n"
    fs.writeFileSync(oldFile, oldBody, "utf8")

    // Make taking oldFile aside fail, with another writer replacing destFile at
    // that moment, so rollback runs against the external edit.
    const externalSrc = path.join(env.root, "external-src.toml")
    fs.writeFileSync(externalSrc, externalBody, "utf8")
    const fakeBin = path.join(env.root, "fake-mv-bin")
    fs.mkdirSync(fakeBin, { recursive: true })
    fs.writeFileSync(
      path.join(fakeBin, "mv"),
      "#!/bin/sh\n" +
      "case \" $* \" in *\" -- " + oldFile + " \"*)\n" +
      "  cp -- " + JSON.stringify(externalSrc) + " " + JSON.stringify(destFile) + "\n" +
      "  exit 1 ;;\n" +
      "esac\n" +
      "exec " + JSON.stringify(REAL_MV) + " \"$@\"\n",
      { mode: 0o755 }
    )

    const r = spawnSync("sh", [
      "-c", P.WRITE_FILE_SCRIPT, "sh",
      destFile, md5(newBody), "1", "0", oldFile, "", md5(oldBody)
    ], {
      input: newBody,
      encoding: "utf8",
      env: Object.assign({}, process.env, { PATH: fakeBin + ":" + process.env.PATH })
    })
    assert.strictEqual(r.status, 4)
    assert.strictEqual(fs.readFileSync(destFile, "utf8"), externalBody)
    assert.strictEqual(fs.readFileSync(oldFile, "utf8"), oldBody)
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT puts back a save another program makes between the hash check and the swap", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 14\n"
    const ours = base + "\n[bar] # barcraft\nicon-slot = 34 # barcraft\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: theirs } } })
    assert.strictEqual(runWriteFile(file, ours, { expect: md5(base), env: race.env }), 3)
    assert.strictEqual(fs.readFileSync(file, "utf8"), theirs)
    assert.strictEqual(race.calls("replace"), 2)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT keeps both saves that race its swap and swap back, the newest in place", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "omarchy-menu.jsonc")
    const base = "{\n}\n"
    const first = "{\n  \"a\": {}\n}\n"
    const second = "{\n  \"a\": {},\n  \"b\": {}\n}\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: first, 2: second } } })
    assert.strictEqual(runWriteFile(file, "{\n  \"barcraft\": {}\n}\n", { expect: md5(base), env: race.env }), 5)
    assert.strictEqual(fs.readFileSync(file, "utf8"), second)
    assert.strictEqual(race.calls("replace"), 3)
    const kept = leftoverTemps(env.root).map(name => fs.readFileSync(path.join(env.root, name), "utf8"))
    assert.deepStrictEqual(kept, [first])
  } finally {
    cleanupDir(env.root)
  }
})

test("an editor that opens Barcraft's briefly visible copy keeps its save when Barcraft swaps back", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 14\n"
    const editor = "[font]\nbase-size = 16\n# editor\n"
    fs.writeFileSync(file, base, "utf8")
    // A save lands before the swap, so Barcraft swaps back; meanwhile an editor
    // has opened the path while Barcraft's copy was there and writes later.
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: theirs }, holdAfter: { 1: editor } } })
    const code = runWriteFile(file, base + "# ours\n", { expect: md5(base), env: race.env })
    race.release()
    assert.strictEqual(code, 5)
    assert.strictEqual(fs.readFileSync(file, "utf8"), editor)
    const kept = leftoverTemps(env.root).map(name => fs.readFileSync(path.join(env.root, name), "utf8"))
    assert.deepStrictEqual(kept, [theirs])
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT reports a conflict and keeps a save that lands right after its swap", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 16\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { after: { 1: theirs } } })
    assert.strictEqual(runWriteFile(file, base + "# ours\n", { expect: md5(base), env: race.env }), 3)
    assert.strictEqual(fs.readFileSync(file, "utf8"), theirs)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT keeps the other program's version beside the file if the swap back fails", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 18\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: theirs }, fail: [2] } })
    assert.strictEqual(runWriteFile(file, base + "# ours\n", { expect: md5(base), env: race.env }), 5)
    const kept = leftoverTemps(env.root)
    assert.strictEqual(kept.length, 1)
    assert.strictEqual(fs.readFileSync(path.join(env.root, kept[0]), "utf8"), theirs)
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT steps back while another program holds the file open to save in place", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 20\n"
    fs.writeFileSync(file, base, "utf8")
    // An editor that saves in place opened the file before Barcraft's swap and
    // writes after Barcraft has checked it.
    const fd = fs.openSync(file, "r+")
    try {
      assert.strictEqual(runWriteFile(file, base + "# ours\n", { expect: md5(base) }), 3)
      fs.ftruncateSync(fd, 0)
      fs.writeSync(fd, theirs, 0, "utf8")
    } finally {
      fs.closeSync(fd)
    }
    assert.strictEqual(fs.readFileSync(file, "utf8"), theirs)
    assert.deepStrictEqual(leftoverTemps(env.root), [])

    // Something only reading the file does not hold Barcraft up.
    const rfd = fs.openSync(file, "r")
    try {
      assert.strictEqual(runWriteFile(file, theirs + "# ours\n", { expect: md5(theirs) }), 0)
    } finally {
      fs.closeSync(rfd)
    }
    assert.strictEqual(fs.readFileSync(file, "utf8"), theirs + "# ours\n")
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT writes nothing when the system cannot swap files atomically", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { fail: [1] } })
    assert.strictEqual(runWriteFile(file, base + "# ours\n", { expect: md5(base), env: race.env }), 6)
    assert.strictEqual(fs.readFileSync(file, "utf8"), base)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("editSharedFile re-applies Barcraft's menu block on top of a save that raced it", () => {
  const env = makeTempEnv()
  try {
    const qml = fs.readFileSync(path.join(__dirname, "..", "SkinStore.qml"), "utf8")
    const m = qml.match(/^  (function editSharedFile\([^\n]*\) \{[\s\S]*?^  \})/m)
    assert.ok(m, "missing editSharedFile in SkinStore.qml")
    const file = path.join(env.root, "omarchy-menu.jsonc")
    const base = "{\n  \"mine\": { \"label\": \"Mine\" }\n}\n"
    const theirs = "{\n  \"mine\": { \"label\": \"Mine\" },\n  \"added\": { \"label\": \"Added meanwhile\" }\n}\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: theirs } } })
    const writes = []
    const store = {
      readTextFile(p, done) {
        const r = spawnSync("sh", ["-c", P.READ_FILE_SCRIPT, "sh", p], { encoding: "utf8" })
        done(r.status === 0 ? "ok" : (r.status === 3 ? "missing" : "error"), r.stdout)
      },
      writeFile(p, text, done, opts) {
        const code = runWriteFile(p, text, { expect: opts.expect, env: race.env })
        writes.push(code)
        done(code === 0, code)
      }
    }
    const ctx = vm.createContext({ store, readTextFile: store.readTextFile, Qt: { md5 }, console })
    vm.runInContext(m[1].replace("function editSharedFile", "store.editSharedFile = function"), ctx)
    const entries = [["appearance.top-bar.barcraft", { label: "Barcraft" }]]
    let result = null
    store.editSharedFile(file, current => P.applyMenuBlock(current, entries), ok => { result = ok })
    assert.strictEqual(result, true)
    assert.deepStrictEqual(writes, [3, 0])
    const final = fs.readFileSync(file, "utf8")
    assert.strictEqual(final, P.applyMenuBlock(theirs, entries))
    assert.ok(final.indexOf("Added meanwhile") !== -1)
    assert.ok(final.indexOf("barcraft:begin") !== -1)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("a watchdog stop right after the swap lets the write finish and keep the other program's save", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 14\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: theirs }, signal: { 1: "TERM" } } })
    assert.strictEqual(runWriteFile(file, base + "# ours\n", { expect: md5(base), env: race.env }), 3)
    assert.strictEqual(fs.readFileSync(file, "utf8"), theirs)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("SIGKILL right after the swap leaves the other program's save beside the file, never deleted", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.root, "shell.toml")
    const base = "[font]\nbase-size = 12\n"
    const theirs = "[font]\nbase-size = 14\n"
    fs.writeFileSync(file, base, "utf8")
    const race = mvRaceEnv(env.root, file, { replace: { before: { 1: theirs }, signal: { 1: "KILL" } } })
    assert.strictEqual(runWriteFile(file, base + "# ours\n", { expect: md5(base), env: race.env }), null)
    const kept = leftoverTemps(env.root).map(name => fs.readFileSync(path.join(env.root, name), "utf8"))
    assert.deepStrictEqual(kept, [theirs])
  } finally {
    cleanupDir(env.root)
  }
})

test("a watchdog stop while a file is taken aside lets the removal finish and put a changed file back", () => {
  const env = makeTempEnv()
  try {
    const hook = path.join(env.root, "barcraft-sync")
    const ours = "#!/bin/bash\n# Added by Barcraft\n"
    const theirs = ours + "echo mine\n"
    fs.writeFileSync(hook, ours, "utf8")
    const race = mvRaceEnv(env.root, hook, { take: { before: { 1: theirs }, signal: { 1: "TERM" } } })
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours), race.env), 3)
    assert.strictEqual(fs.readFileSync(hook, "utf8"), theirs)
    assert.deepStrictEqual(leftoverTemps(env.root), [])

    const kill = mvRaceEnv(env.root, hook, { take: { signal: { 1: "KILL" } } })
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours), kill.env), null)
    const kept = leftoverTemps(env.root).map(name => fs.readFileSync(path.join(env.root, name), "utf8"))
    assert.deepStrictEqual(kept, [theirs])
  } finally {
    cleanupDir(env.root)
  }
})

test("REMOVE_IF_UNCHANGED_SCRIPT removes a file only while it is still the expected version", () => {
  const env = makeTempEnv()
  try {
    const hook = path.join(env.root, "barcraft-sync")
    const ours = "#!/bin/bash\n# Added by Barcraft\n"
    fs.writeFileSync(hook, ours, "utf8")
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours)), 0)
    assert.strictEqual(fs.existsSync(hook), false)
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours)), 3)

    const edited = ours + "echo mine\n"
    fs.writeFileSync(hook, edited, "utf8")
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours)), 3)
    assert.strictEqual(fs.readFileSync(hook, "utf8"), edited)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("REMOVE_IF_UNCHANGED_SCRIPT puts back a save that lands just before it takes the file aside", () => {
  const env = makeTempEnv()
  try {
    const hook = path.join(env.root, "barcraft-sync")
    const ours = "#!/bin/bash\n# Added by Barcraft\n"
    const theirs = ours + "echo mine\n"
    fs.writeFileSync(hook, ours, "utf8")
    const race = mvRaceEnv(env.root, hook, { take: { before: { 1: theirs } } })
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours), race.env), 3)
    assert.strictEqual(fs.readFileSync(hook, "utf8"), theirs)
    assert.strictEqual(race.calls("take"), 1)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("REMOVE_IF_UNCHANGED_SCRIPT leaves a file another program holds open to save in place", () => {
  const env = makeTempEnv()
  try {
    const hook = path.join(env.root, "barcraft-sync")
    const ours = "#!/bin/bash\n# Added by Barcraft\n"
    const theirs = ours + "echo mine\n"
    fs.writeFileSync(hook, ours, "utf8")
    const fd = fs.openSync(hook, "r+")
    try {
      assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours)), 3)
      fs.writeSync(fd, theirs, 0, "utf8")
    } finally {
      fs.closeSync(fd)
    }
    assert.strictEqual(fs.readFileSync(hook, "utf8"), theirs)

    const rfd = fs.openSync(hook, "r")
    try {
      assert.strictEqual(runRemoveIfUnchanged(hook, md5(theirs)), 0)
    } finally {
      fs.closeSync(rfd)
    }
    assert.strictEqual(fs.existsSync(hook), false)
    assert.deepStrictEqual(leftoverTemps(env.root), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("REMOVE_IF_UNCHANGED_SCRIPT keeps a changed file beside the path when the path is created again meanwhile", () => {
  const env = makeTempEnv()
  try {
    const hook = path.join(env.root, "barcraft-sync")
    const ours = "#!/bin/bash\n# Added by Barcraft\n"
    const theirs = ours + "echo mine\n"
    const newer = "#!/bin/bash\necho newer\n"
    fs.writeFileSync(hook, ours, "utf8")
    const race = mvRaceEnv(env.root, hook, { take: { before: { 1: theirs }, after: { 1: newer } } })
    assert.strictEqual(runRemoveIfUnchanged(hook, md5(ours), race.env), 5)
    assert.strictEqual(fs.readFileSync(hook, "utf8"), newer)
    const kept = leftoverTemps(env.root)
    assert.strictEqual(kept.length, 1)
    assert.strictEqual(fs.readFileSync(path.join(env.root, kept[0]), "utf8"), theirs)
  } finally {
    cleanupDir(env.root)
  }
})

test("rename keeps the old skin file when another program saves it while Barcraft removes it", () => {
  const env = makeTempEnv()
  try {
    const oldFile = path.join(env.userDir, "old.toml")
    const destFile = path.join(env.userDir, "new.toml")
    const oldBody = "[bar-skin]\nname = \"Old\"\nheight = 30\n"
    const newBody = "[bar-skin]\nname = \"New\"\nheight = 30\n"
    const theirs = "[bar-skin]\nname = \"Old\"\nheight = 44\n"
    fs.writeFileSync(oldFile, oldBody, "utf8")
    const race = mvRaceEnv(env.root, oldFile, { take: { before: { 1: theirs } } })
    const code = runWriteFile(destFile, newBody, {
      noClobber: true, removeAfter: oldFile, expectOld: md5(oldBody), env: race.env
    })
    assert.strictEqual(code, 3)
    assert.strictEqual(fs.readFileSync(oldFile, "utf8"), theirs)
    assert.strictEqual(fs.existsSync(destFile), false)
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("copyToml refuses to silently export a hidden skin while Omarchy standard is on", () => {
  const env = makeTempEnv()
  try {
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    h.ctx.activeSkinId = "floating"
    h.ctx.standard = true
    assert.strictEqual(h.ctx.copyToml(""), false)
    assert.strictEqual(h.ctx.copyToml("DP-2"), false)
    assert.strictEqual(h.jobs.length, 0)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.copyStandard")
    assert.strictEqual(h.notices[h.notices.length - 1].isError, true)

    h.ctx.standard = false
    assert.strictEqual(h.ctx.copyToml(""), true)
    assert.strictEqual(h.jobs.length, 1)
    assert.deepStrictEqual(Array.from(h.jobs[0].argv), ["wl-copy"])
    assert.ok(h.jobs[0].stdin.indexOf("Floating") !== -1)
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.copied")
  } finally {
    cleanupDir(env.root)
  }
})

test("rename refuses to overwrite or delete externally modified files (same-file, cross-file, and missing hash)", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "neon.toml")
    const v1 = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 32 }, "neon", "user"))
    const v2 = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 48 }, "neon", "user"))
    fs.writeFileSync(file, v1, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(v1, "neon", "user"), { id: "neon", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.activeSkinId = "neon"

    // Missing hash: refuses immediately and triggers rescan.
    assert.strictEqual(h.ctx.renameUserSkin("neon", "Renamed"), "")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.renameChangedExternally")
    assert.strictEqual(fs.existsSync(path.join(env.userDir, "renamed.toml")), false)

    // Record v1 hash, then externally edit disk file to v2.
    h.ctx.store.recordHash(file, v1)
    fs.writeFileSync(file, v2, "utf8")

    // Cross-file rename (neon.toml -> renamed.toml) must fail with code 3 and leave both files clean.
    h.ctx.renameUserSkin("neon", "Renamed")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.renameChangedExternally")
    assert.strictEqual(fs.existsSync(path.join(env.userDir, "renamed.toml")), false)
    assert.strictEqual(fs.readFileSync(file, "utf8"), v2)

    // Same-file rename ("Neon" -> "NEON", same slug neon.toml) must also fail with code 3.
    h.ctx.renameUserSkin("neon", "NEON")
    assert.strictEqual(h.notices[h.notices.length - 1].key, "status.renameChangedExternally")
    assert.strictEqual(fs.readFileSync(file, "utf8"), v2)
    assert.strictEqual(h.ctx.userSkins[0].name, "Neon")
  } finally {
    cleanupDir(env.root)
  }
})

test("SCAN_SKINS_SCRIPT skips invalid filenames before quota and rejects files exceeding 32 KiB", () => {
  const env = makeTempEnv()
  try {
    const body = name => P.serializeToml(P.normalizeSkin({ id: name, name: name, height: 34 }, name, "user"))
    // Drop 210 invalid-basename files (leading dash, spaces, dots, >64 chars) plus 2 valid files.
    for (let i = 0; i < 70; i++) {
      fs.writeFileSync(path.join(env.userDir, "-bad-" + i + ".toml"), body("bad"), "utf8")
      fs.writeFileSync(path.join(env.userDir, "bad name " + i + ".toml"), body("bad"), "utf8")
      fs.writeFileSync(path.join(env.userDir, "a".repeat(65) + i + ".toml"), body("bad"), "utf8")
    }
    const valid1 = path.join(env.userDir, "zzz-valid-1.toml")
    const valid2 = path.join(env.userDir, "zzz-valid-2.toml")
    const exactMax = path.join(env.userDir, "zzz-exact.toml")
    const overMax = path.join(env.userDir, "zzz-over.toml")
    fs.writeFileSync(valid1, body("Valid 1"), "utf8")
    fs.writeFileSync(valid2, body("Valid 2"), "utf8")
    fs.writeFileSync(exactMax, "[bar-skin]\nheight = 30\n# " + "x".repeat(32768 - 25), "utf8")
    fs.writeFileSync(overMax, "[bar-skin]\nheight = 30\n# " + "x".repeat(32769 - 25), "utf8")

    const r = spawnSync("sh", ["-c", P.SCAN_SKINS_SCRIPT, "sh", "5", env.userDir, env.legacyDir], { encoding: "utf8" })
    assert.strictEqual(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    assert.strictEqual(parsed.truncated, 0)
    assert.strictEqual(parsed.rows.length, 3)
    assert.ok(parsed.rows.some(row => row.path === valid1))
    assert.ok(parsed.rows.some(row => row.path === valid2))
    assert.ok(parsed.rows.some(row => row.path === exactMax))
    assert.strictEqual(parsed.rows.some(row => row.path === overMax), false)
  } finally {
    cleanupDir(env.root)
  }
})

test("legacy barcraft.toml migration verifies shell.json on disk, handles placement-only stub, and falls back to .migrated", () => {
  const qml = fs.readFileSync(path.join(__dirname, "..", "SkinEngine.qml"), "utf8")
  function method(name) {
    const re = new RegExp("^  (function " + name + "\\([^\\n]*\\) \\{[\\s\\S]*?^  \\})", "m")
    const m = qml.match(re)
    assert.ok(m, "missing method " + name + " in SkinEngine.qml")
    return m[1]
  }
  function runCase({ configBlock = null, mutateOk = true, diskReads = [], activeText = "", migratedText = "", ensureFn = null, early = null }) {
    const commands = []
    let persistedPayload = null
    let readIdx = 0
    let pendingRetry = false
    const ctx = vm.createContext({
      SkinParser: P,
      isPrimary: true,
      configBlock,
      stateLoaded: false,
      migrated: false,
      _legacyWaits: 0,
      _pendingLegacyArchive: false,
      _legacyArchiveTries: 0,
      _legacyArchiveMove: [],
      legacyStatePath: "/tmp/barcraft.toml",
      userShellJsonPath: "/tmp/shell.json",
      activeSkinId: "floating",
      followTheme: true,
      standard: false,
      studioButtonPlaced: false,
      prefs: P.normalizePrefs({}),
      monitorSkins: {},
      monitorDrafts: {},
      monitorDraftBaseHashes: {},
      hasCustomDraft: false,
      customSkin: P.defaultSkin(),
      draftBaseHash: "",
      _lastConfigJson: "",
      _savedJson: "",
      _backgroundPending: "",
      _waitingChanges: [],
      settled: false,
      _tokenEpoch: 0,
      revision: 0,
      legacyStateView: { path: "/tmp/barcraft.toml", settled: true, loaded: !!activeText, text: () => activeText || "" },
      legacyMigratedView: { path: "/tmp/barcraft.toml.migrated", settled: true, loaded: !!migratedText, text: () => migratedText || "" },
      loadTimer: { restart() {} },
      legacyArchiveTimer: { restart() { pendingRetry = true } },
      persistDebounce: { stop() {}, restart() {} },
      settleTimer: { restart() {} },
      ensureStudioButtonFn: ensureFn,
      shellApi: {
        mutateShellConfig(fn) {
          if (!mutateOk) return false
          const cfg = {}
          fn(cfg)
          persistedPayload = cfg
          return true
        }
      },
      store: {
        readTextFile(p, done) {
          assert.strictEqual(p, "/tmp/shell.json")
          const entry = diskReads[Math.min(readIdx, diskReads.length - 1)] || { status: "error", text: "" }
          readIdx++
          done(entry.status, entry.text)
        }
      },
      findSkinById: id => P.builtinSkins().find(s => s.id === id) || null,
      _migrateRenamedIds() {},
      _rescanIfPinnedMissing() {},
      runCommand: argv => commands.push(argv)
    })
    ctx.engine = ctx
    qmlTypes(ctx, "SkinEngine.qml")
    for (const fn of ["stateJson", "_studioButtonChanged", "persistState", "applyState", "applyLegacyText", "_startLegacyArchive", "_verifyAndArchiveLegacy", "applyConfigBlock", "loadState", "whenLoaded"]) {
      vm.runInContext(method(fn), ctx)
    }
    if (early) ctx.whenLoaded(() => early(ctx))
    ctx.loadState()
    while (pendingRetry) {
      pendingRetry = false
      ctx._verifyAndArchiveLegacy()
    }
    return { ctx, commands, persistedPayload, getReadCount: () => readIdx }
  }

  // A skin picked before the saved settings are in goes on top of them.
  const saved = { skin: "islands", followTheme: false, autohideDelay: 900 }
  const pick = ctx => { assert.strictEqual(ctx.activeSkinId, "islands"); ctx.activeSkinId = "frosted" }
  const early = runCase({ configBlock: saved, early: pick })
  assert.strictEqual(early.ctx.activeSkinId, "frosted")
  assert.strictEqual(early.ctx.prefs.autohideDelay, 900)
  assert.strictEqual(early.ctx._waitingChanges.length, 0)
  // Once they are, it is made at once.
  early.ctx.whenLoaded(() => { early.ctx.activeSkinId = "floating" })
  assert.strictEqual(early.ctx.activeSkinId, "floating")

  // Persistence fails -> must NOT move barcraft.toml.
  const failed = runCase({ mutateOk: false, activeText: "[barcraft]\nactive-skin = \"islands\"\n" })
  assert.strictEqual(failed.ctx.activeSkinId, "islands")
  assert.strictEqual(failed.ctx.migrated, false)
  assert.strictEqual(failed.commands.length, 0)

  // mutateShellConfig returns true, but shell.json on disk is unreadable/corrupt (Omarchy skips write) -> must NOT move barcraft.toml!
  const unreadable = runCase({
    mutateOk: true,
    activeText: "[barcraft]\nactive-skin = \"islands\"\n",
    diskReads: [{ status: "ok", text: "{broken json" }]
  })
  assert.strictEqual(unreadable.ctx.activeSkinId, "islands")
  assert.strictEqual(unreadable.ctx.migrated, false)
  assert.strictEqual(unreadable.commands.length, 0)
  assert.strictEqual(unreadable.getReadCount(), 7)

  // Async FileView write lands on second disk check -> moves barcraft.toml ONLY after shell.json has bar.barcraft on disk.
  const delayed = runCase({
    mutateOk: true,
    activeText: "[barcraft]\nactive-skin = \"islands\"\n",
    diskReads: [
      { status: "ok", text: JSON.stringify({ version: 1, bar: {} }) },
      { status: "ok", text: JSON.stringify({ version: 1, bar: { barcraft: { skin: "islands" } } }) }
    ]
  })
  assert.strictEqual(delayed.ctx.activeSkinId, "islands")
  assert.strictEqual(delayed.ctx.migrated, true)
  assert.strictEqual(delayed.persistedPayload.bar.barcraft.skin, "islands")
  assert.strictEqual(delayed.commands.length, 1)
  assert.strictEqual(delayed.commands[0][0], "mv")
  assert.strictEqual(delayed.getReadCount(), 2)

  // Placement-only stub `{ studioButtonPlaced: true }` must NOT skip legacy recovery, and preserves studioButtonPlaced.
  let ensureCalls = 0
  const fromStub = runCase({
    configBlock: { studioButtonPlaced: true },
    mutateOk: true,
    activeText: "[barcraft]\nactive-skin = \"capsule\"\n",
    diskReads: [{ status: "ok", text: JSON.stringify({ version: 1, bar: { barcraft: { skin: "capsule", studioButtonPlaced: true } } }) }],
    ensureFn: () => { ensureCalls++; return "present" }
  })
  assert.strictEqual(fromStub.ctx.activeSkinId, "capsule")
  assert.strictEqual(fromStub.ctx.studioButtonPlaced, true)
  assert.strictEqual(fromStub.persistedPayload.bar.barcraft.skin, "capsule")
  assert.strictEqual(fromStub.persistedPayload.bar.barcraft.studioButtonPlaced, true)
  assert.strictEqual(fromStub.ctx.migrated, true)
  assert.strictEqual(fromStub.commands.length, 1)
  assert.strictEqual(ensureCalls, 0)

  // Fallback: barcraft.toml already moved to .migrated before shell.json wrote (even with placement-only stub) -> recovers,
  // then retires .migrated once shell.json holds the state, so the recovery is one-shot.
  const fallback = runCase({
    configBlock: { studioButtonPlaced: true },
    mutateOk: true,
    migratedText: "[barcraft]\nactive-skin = \"editorial\"\n",
    diskReads: [{ status: "ok", text: JSON.stringify({ version: 1, bar: { barcraft: { skin: "editorial", studioButtonPlaced: true } } }) }]
  })
  assert.strictEqual(fallback.ctx.activeSkinId, "editorial")
  assert.strictEqual(fallback.ctx.studioButtonPlaced, true)
  assert.strictEqual(fallback.ctx.migrated, true)
  assert.strictEqual(fallback.persistedPayload.bar.barcraft.skin, "editorial")
  assert.strictEqual(JSON.stringify(fallback.commands), JSON.stringify([["mv", "--backup=numbered", "-T", "--", "/tmp/barcraft.toml.migrated", "/tmp/barcraft.toml.migrated.restored"]]))

  // Recovery whose shell.json write never lands keeps .migrated for the next start.
  const fallbackUnverified = runCase({
    mutateOk: true,
    migratedText: "[barcraft]\nactive-skin = \"editorial\"\n",
    diskReads: [{ status: "ok", text: JSON.stringify({ version: 1, bar: {} }) }]
  })
  assert.strictEqual(fallbackUnverified.ctx.activeSkinId, "editorial")
  assert.strictEqual(fallbackUnverified.commands.length, 0)
})

test("SCAN_SKINS_SCRIPT cleans its temp file even when only sh is killed mid-scan", () => {
  const env = makeTempEnv()
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-scan-tmp-"))
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-scan-shim-"))
  try {
    for (let i = 0; i < 3; i++) fs.writeFileSync(path.join(env.userDir, "s" + i + ".toml"), "[bar-skin]\nheight = 30\n")
    // A head that stalls, so SIGTERM reaches sh (as Quickshell sends it) while the group still runs.
    fs.writeFileSync(path.join(shim, "head"), "#!/bin/sh\nsleep 0.6\nexec /usr/bin/head \"$@\"\n", { mode: 0o755 })
    const driver = "sh -c \"$SCRIPT\" sh 5 \"$U\" \"$L\" >/dev/null 2>&1 & pid=$!; sleep 0.3; kill -TERM $pid; wait $pid; sleep 2.5"
    const r = spawnSync("sh", ["-c", driver], {
      encoding: "utf8",
      env: Object.assign({}, process.env, { SCRIPT: P.SCAN_SKINS_SCRIPT, U: env.userDir, L: env.legacyDir, TMPDIR: tmpdir, PATH: shim + ":" + process.env.PATH })
    })
    assert.strictEqual(r.error, undefined)
    assert.deepStrictEqual(fs.readdirSync(tmpdir), [], "temp file left behind")
  } finally {
    cleanupDir(env.root)
    fs.rmSync(tmpdir, { recursive: true, force: true })
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("SCAN_SKINS_SCRIPT hashes the bytes on disk and stops at a hard cap however files are skipped", () => {
  const env = makeTempEnv()
  try {
    // A Latin-1 skin: jq's text holds U+FFFD, the hash must still match md5sum of the file.
    const latin = path.join(env.userDir, "cafe.toml")
    const bytes = Buffer.concat([Buffer.from("[bar-skin]\nname = \"Caf"), Buffer.from([0xe9]), Buffer.from("\"\n")])
    fs.writeFileSync(latin, bytes)
    // 1,200 oversized files: each is name-valid, so each counts toward limit + 1000.
    for (let i = 0; i < 1200; i++) {
      const f = path.join(env.userDir, "big-" + String(i).padStart(4, "0") + ".toml")
      fs.closeSync(fs.openSync(f, "w"))
      fs.truncateSync(f, 40000)
    }
    const t0 = Date.now()
    const r = spawnSync("sh", ["-c", P.SCAN_SKINS_SCRIPT, "sh", "5", env.userDir, env.legacyDir, "cafe"], { encoding: "utf8" })
    const elapsed = Date.now() - t0
    assert.strictEqual(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    const row = parsed.rows.find(x => x.path === latin)
    assert.ok(row, "pinned Latin-1 skin missing")
    assert.strictEqual(row.hash, crypto.createHash("md5").update(bytes).digest("hex"))
    assert.strictEqual(parsed.rows.length, 1)
    assert.strictEqual(parsed.truncated, 1000, "hitting the hard cap reports 1000+")
    assert.ok(elapsed < 20000, "scan took " + elapsed + "ms")
  } finally {
    cleanupDir(env.root)
  }
})

test("has() rejects empty expect on unreadable files and WRITE_FILE_SCRIPT fails closed without expect or noClobber", () => {
  const env = makeTempEnv()
  try {
    const unreadable = path.join(env.userDir, "secret.toml")
    fs.writeFileSync(unreadable, "keep me\n", "utf8")
    fs.chmodSync(unreadable, 0o000)
    const rmRes = spawnSync("sh", ["-c", P.REMOVE_IF_UNCHANGED_SCRIPT, "sh", unreadable, ""], { encoding: "utf8" })
    fs.chmodSync(unreadable, 0o600)
    assert.strictEqual(rmRes.status, 3)
    assert.strictEqual(fs.readFileSync(unreadable, "utf8"), "keep me\n")
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])

    const target = path.join(env.userDir, "guarded.toml")
    fs.writeFileSync(target, "original\n", "utf8")
    assert.strictEqual(runWriteFile(target, "overwrite\n", {}), 1)
    assert.strictEqual(fs.readFileSync(target, "utf8"), "original\n")
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT preserves POSIX ACLs and detects permission-only changes during swap", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-perm-shim-"))
  try {
    const target = path.join(env.userDir, "shared.toml")
    const before = "v1\n"
    const after = "v2\n"
    fs.writeFileSync(target, before, { encoding: "utf8", mode: 0o640 })

    // 1. Permission-only change (chmod 0640 -> 0600) landing between cp --preserve=mode and swap:
    //    swap detects the mismatch, restores the 0600 original, and exits 3.
    const marker = path.join(shim, "did-chmod")
    const realMv = spawnSync("sh", ["-c", "command -v mv"], { encoding: "utf8" }).stdout.trim()
    fs.writeFileSync(path.join(shim, "mv"),
      "#!/bin/sh\n" +
      "if [ ! -e \"" + marker + "\" ]; then\n" +
      "  : > \"" + marker + "\"\n" +
      "  chmod 0600 -- \"" + target + "\"\n" +
      "fi\n" +
      "exec \"" + realMv + "\" \"$@\"\n",
      { mode: 0o755 })
    const race = spawnSync("sh", ["-c", P.WRITE_FILE_SCRIPT, "sh", target, md5(after), "0", "0", "", md5(before), ""], {
      input: after,
      encoding: "utf8",
      env: Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
    })
    assert.strictEqual(race.status, 3)
    assert.strictEqual(fs.readFileSync(target, "utf8"), before)
    assert.strictEqual(fs.statSync(target).mode & 0o777, 0o600, "concurrent chmod 0600 must be preserved")
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])

    // 2. Retry succeeds and keeps the 0600 mode.
    assert.strictEqual(runWriteFile(target, after, { expect: md5(before) }), 0)
    assert.strictEqual(fs.readFileSync(target, "utf8"), after)
    assert.strictEqual(fs.statSync(target).mode & 0o777, 0o600)

    // 3. When POSIX ACL tools are available, ACLs are preserved across swaps and ACL-only races exit 3.
    const hasAcl = spawnSync("sh", ["-c", "command -v setfacl >/dev/null 2>&1 && command -v getfacl >/dev/null 2>&1"]).status === 0
    if (hasAcl) {
      const aclSet = spawnSync("setfacl", ["-m", "u:nobody:r--", target])
      if (aclSet.status === 0) {
        const aclBefore = spawnSync("getfacl", ["--omit-header", "--numeric", target], { encoding: "utf8" }).stdout
        const v3 = "v3\n"
        assert.strictEqual(runWriteFile(target, v3, { expect: md5(after) }), 0)
        const aclAfter = spawnSync("getfacl", ["--omit-header", "--numeric", target], { encoding: "utf8" }).stdout
        assert.strictEqual(aclAfter, aclBefore, "POSIX ACL must be preserved across atomic swap")

        // ACL-only change landing right before swap must be detected and restored (exit 3).
        const aclMarker = path.join(shim, "did-acl")
        fs.writeFileSync(path.join(shim, "mv"),
          "#!/bin/sh\n" +
          "if [ ! -e \"" + aclMarker + "\" ]; then\n" +
          "  : > \"" + aclMarker + "\"\n" +
          "  setfacl -m u:nobody:rw- -- \"" + target + "\"\n" +
          "fi\n" +
          "exec \"" + realMv + "\" \"$@\"\n",
          { mode: 0o755 })
        const v4 = "v4\n"
        const aclRace = spawnSync("sh", ["-c", P.WRITE_FILE_SCRIPT, "sh", target, md5(v4), "0", "0", "", md5(v3), ""], {
          input: v4,
          encoding: "utf8",
          env: Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
        })
        assert.strictEqual(aclRace.status, 3)
        assert.strictEqual(fs.readFileSync(target, "utf8"), v3)
        const aclRestored = spawnSync("getfacl", ["--omit-header", "--numeric", target], { encoding: "utf8" }).stdout
        assert.ok(/user:\d+:rw-/.test(aclRestored), "concurrent ACL change must be preserved")
        assert.deepStrictEqual(leftoverTemps(env.userDir), [])
      }
    }
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("WRITE_FILE_SCRIPT writes only for the people it is told, and never into a file others can read", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-perm-shim-"))
  try {
    const target = path.join(env.userDir, "private.json")
    const before = "v1\n"
    const secret = "s3cret\n"
    const seen = path.join(shim, "seen")
    // What is in the temporary file when it gets the permissions of the target,
    // and who can read it when the text goes in.
    const [realCp, realCat] = ["cp", "cat"].map(name => spawnSync("sh", ["-c", "command -v " + name], { encoding: "utf8" }).stdout.trim())
    fs.writeFileSync(path.join(shim, "cp"),
      "#!/bin/sh\n\"" + realCp + "\" \"$@\"; result=$?\n" +
      "for last do :; done; stat -c 'opened to %a' -- \"$last\" >> \"" + seen + "\"; \"" + realCat + "\" -- \"$last\" >> \"" + seen + "\"\n" +
      "exit $result\n", { mode: 0o755 })
    fs.writeFileSync(path.join(shim, "cat"),
      "#!/bin/sh\nstat -Lc 'written at %a' /proc/self/fd/3 3>&1 >> \"" + seen + "\"\nexec \"" + realCat + "\" \"$@\"\n", { mode: 0o755 })
    const whatWasSeen = () => {
      const text = fs.existsSync(seen) ? fs.readFileSync(seen, "utf8") : ""
      fs.rmSync(seen, { force: true })
      return text
    }
    const shimmed = Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
    const permOf = file => {
      const out = spawnSync("sh", ["-c", P.PERM + "perm \"$1\"", "sh", file], { encoding: "utf8" })
      assert.strictEqual(out.status, 0)
      return out.stdout.trim()
    }
    fs.writeFileSync(target, before, "utf8")
    fs.chmodSync(target, 0o600)
    const mine = permOf(target)

    // Somebody opened the file up since: nothing is written, and the text never
    // was in a file with these permissions.
    fs.chmodSync(target, 0o644)
    assert.strictEqual(runWriteFile(target, secret, { expect: md5(before), expectPerm: mine, env: shimmed }), 3)
    assert.strictEqual(fs.readFileSync(target, "utf8"), before)
    assert.strictEqual(fs.statSync(target).mode & 0o777, 0o644)
    assert.strictEqual(whatWasSeen(), "opened to 644\n")
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])

    // The same when the file is gone by then: a new one would be open to all.
    fs.unlinkSync(target)
    assert.strictEqual(runWriteFile(target, secret, { expect: md5(before), expectPerm: mine, env: shimmed }), 3)
    assert.strictEqual(fs.existsSync(target), false)
    assert.strictEqual(whatWasSeen(), "")
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])

    // With the permissions it is told, and without any, it writes.
    fs.writeFileSync(target, before, "utf8")
    fs.chmodSync(target, 0o600)
    assert.strictEqual(runWriteFile(target, secret, { expect: md5(before), expectPerm: mine, env: shimmed }), 0)
    assert.strictEqual(whatWasSeen(), "opened to 600\nwritten at 600\n")
    assert.strictEqual(fs.readFileSync(target, "utf8"), secret)
    assert.strictEqual(permOf(target), mine)
    fs.chmodSync(target, 0o644)
    assert.strictEqual(runWriteFile(target, before, { expect: md5(secret) }), 0)
    assert.strictEqual(fs.statSync(target).mode & 0o777, 0o644)
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("delete confirmation pins skin and legacy sibling hashes against rescan between clicks", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "neon.toml")
    const legacy = path.join(env.legacyDir, "neon.toml")
    const v1 = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    const v2 = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 42 }, "neon", "user"))
    fs.writeFileSync(file, v1, "utf8")
    fs.writeFileSync(legacy, v1, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(v1, "neon", "user"), { id: "neon", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.store.recordHash(file, v1)
    h.ctx.store.recordHash(legacy, v1)

    // First click captures snapshot.
    const snap = h.ctx.deleteSnapshotFor("neon")
    assert.strictEqual(snap.hash, md5(v1))
    assert.strictEqual(snap.legacyHash, md5(v1))

    // External edit + watcher rescan updates store hashes before second click.
    fs.writeFileSync(file, v2, "utf8")
    h.ctx.store.recordHash(file, v2)

    // Second click with the pinned snapshot MUST refuse to delete v2.
    h.ctx.deleteUserSkin("neon", snap)
    assert.strictEqual(fs.existsSync(file), true, "newer file edited after delete warning must survive")
    assert.strictEqual(fs.readFileSync(file, "utf8"), v2)
    assert.ok(h.notices.some(n => n.key === "status.deleteChangedExternally"))

    // Now test legacy sibling modified between first and second click: primary deletes, legacy is kept.
    const snap2 = h.ctx.deleteSnapshotFor("neon")
    fs.writeFileSync(legacy, v2, "utf8")
    h.ctx.store.recordHash(legacy, v2)
    h.ctx.deleteUserSkin("neon", snap2)
    assert.strictEqual(fs.existsSync(file), false)
    assert.strictEqual(fs.existsSync(legacy), true, "legacy sibling edited after warning must be kept")
    assert.strictEqual(fs.readFileSync(legacy, "utf8"), v2)
    assert.ok(h.notices.some(n => n.key === "status.legacyCopyKept"))
  } finally {
    cleanupDir(env.root)
  }
})

test("overwrite confirmation pins destination path and rejects redirected confirmDest", () => {
  const env = makeTempEnv()
  try {
    const file = path.join(env.userDir, "alpha.toml")
    const v1 = P.serializeToml(P.normalizeSkin({ id: "alpha", name: "Alpha", height: 34 }, "alpha", "user"))
    fs.writeFileSync(file, v1, "utf8")
    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(v1, "alpha", "user"), { id: "alpha", path: file })
    h.ctx.userSkins = [skin]
    h.ctx.store.recordHash(file, v1)
    h.ctx.customSkin = P.normalizeSkin({ id: "other", name: "Alpha", height: 40 }, "other", "custom")
    h.ctx.hasCustomDraft = true

    const first = h.ctx.saveUserSkin("Alpha", false, "")
    assert.strictEqual(first.needsConfirm, true)
    assert.strictEqual(first.confirmDest, file)

    // Supplying a different confirmDest must re-prompt instead of overwriting.
    const wrongDest = h.ctx.saveUserSkin("Alpha", true, "", first.confirmHash, path.join(env.userDir, "other.toml"))
    assert.strictEqual(wrongDest.needsConfirm, true)
    assert.strictEqual(fs.readFileSync(file, "utf8"), v1)
  } finally {
    cleanupDir(env.root)
  }
})

test("WRITE_FILE_SCRIPT preserves 0600 on rename, rejects 0444 target, keeps hook mode on update, and requires expectOld", () => {
  const env = makeTempEnv()
  try {
    // 1. Cross-name rename preserves 0600 mode (not widened by umask).
    const src = path.join(env.userDir, "private.toml")
    const dst = path.join(env.userDir, "private-renamed.toml")
    const body1 = "[bar-skin]\nname = \"Private\"\nheight = 34\n"
    const body2 = "[bar-skin]\nname = \"Private Renamed\"\nheight = 34\n"
    fs.writeFileSync(src, body1, { encoding: "utf8", mode: 0o600 })
    assert.strictEqual(runWriteFile(dst, body2, { noClobber: true, removeAfter: src, expectOld: md5(body1) }), 0)
    assert.strictEqual(fs.statSync(dst).mode & 0o777, 0o600, "rename must preserve 0600 mode")
    assert.strictEqual(fs.existsSync(src), false)

    // 2. removeAfter without expectOld fails closed (exit 1) and leaves old untouched.
    const dst2 = path.join(env.userDir, "private-renamed-2.toml")
    assert.strictEqual(runWriteFile(dst2, body1, { noClobber: true, removeAfter: dst }), 1)
    assert.strictEqual(fs.existsSync(dst), true)
    assert.strictEqual(fs.existsSync(dst2), false)

    // 3. Updating an existing hook with chmodExec=1 preserves existing 0700 mode instead of widening to 0755.
    const hook = path.join(env.userDir, "hook.sh")
    fs.writeFileSync(hook, "#!/bin/sh\necho 1\n", { encoding: "utf8", mode: 0o700 })
    assert.strictEqual(runWriteFile(hook, "#!/bin/sh\necho 2\n", { expect: md5("#!/bin/sh\necho 1\n"), chmodExec: true }), 0)
    assert.strictEqual(fs.statSync(hook).mode & 0o777, 0o700, "updating an existing executable must not widen 0700 to 0755")

    // 4. Read-only (0444) target is rejected (exit 3) when running as non-root.
    if (!process.getuid || process.getuid() !== 0) {
      const ro = path.join(env.userDir, "locked.toml")
      fs.writeFileSync(ro, body1, { encoding: "utf8", mode: 0o444 })
      assert.strictEqual(runWriteFile(ro, body2, { expect: md5(body1) }), 3)
      assert.strictEqual(fs.readFileSync(ro, "utf8"), body1)
    }
  } finally {
    cleanupDir(env.root)
  }
})

test("SCAN_SKINS_SCRIPT finds .TOML files and READ_FILE_HASH_SCRIPT enforces size cap", () => {
  const env = makeTempEnv()
  try {
    const upper = path.join(env.userDir, "Upper.TOML")
    fs.writeFileSync(upper, "[bar-skin]\nname = \"Upper\"\nheight = 34\n", "utf8")
    const scan = spawnSync("sh", ["-c", P.SCAN_SKINS_SCRIPT, "sh", "20", env.userDir, env.legacyDir], { encoding: "utf8" })
    assert.strictEqual(scan.status, 0)
    const parsed = JSON.parse(scan.stdout)
    assert.ok(parsed.rows.some(r => r.path === upper), "scanner should include .TOML files")

    const huge = path.join(env.userDir, "huge.bin")
    fs.writeFileSync(huge, Buffer.alloc(P.MAX_READ_FILE_BYTES + 16, 65))
    const hashRes = spawnSync("sh", ["-c", P.READ_FILE_HASH_SCRIPT, "sh", huge], { encoding: "utf8" })
    assert.strictEqual(hashRes.status, 4, "READ_FILE_HASH_SCRIPT must reject files above MAX_READ_FILE_BYTES")
  } finally {
    cleanupDir(env.root)
  }
})

test("clipboard byte-limit check rejects 32.8 KiB multi-byte payload with exit 3", () => {
  const payload = "[bar-skin]\nname = \"" + "€".repeat(11000) + "\"\nheight = 40\n"
  assert.ok(Buffer.byteLength(payload, "utf8") > 32768)
  assert.ok(payload.length < 32768)
  const r = spawnSync("sh", ["-c",
    "t=$(mktemp) || exit 1; trap 'rm -f -- \"$t\"' EXIT; " +
    "head -c 32769 > \"$t\"; " +
    "[ \"$(wc -c < \"$t\")\" -le 32768 ] || exit 3; " +
    "cat -- \"$t\""
  ], { input: payload, encoding: "utf8" })
  assert.strictEqual(r.status, 3)
  assert.strictEqual(r.stdout, "")
})

test("WRITE_FILE_SCRIPT and READ_FILE_HASH_SCRIPT handle backslash/newline paths and directory destinations safely", () => {
  const env = makeTempEnv()
  try {
    const v1 = "v1\n", v2 = "v2\n"
    // 1. Filename containing backslash and newline round-trips through create, hash read, and atomic update.
    const weird = path.join(env.userDir, "weird\\name\nfile.toml")
    assert.strictEqual(runWriteFile(weird, v1, { noClobber: true }), 0)
    const hr = spawnSync("sh", ["-c", P.READ_FILE_HASH_SCRIPT, "sh", weird], { encoding: "utf8" })
    assert.strictEqual(hr.status, 0)
    assert.strictEqual(hr.stdout.trim(), md5(v1))
    assert.strictEqual(runWriteFile(weird, v2, { expect: md5(v1) }), 0)
    assert.strictEqual(fs.readFileSync(weird, "utf8"), v2)

    // 2. Trailing newline in parent directory writes inside that exact directory, never a trimmed sibling.
    const nlParent = path.join(env.root, "parent-nl\n")
    fs.mkdirSync(nlParent)
    const nlFile = path.join(nlParent, "skin.toml")
    assert.strictEqual(runWriteFile(nlFile, v1, { noClobber: true }), 0)
    assert.strictEqual(fs.readFileSync(nlFile, "utf8"), v1)
    assert.strictEqual(fs.existsSync(path.join(env.root, "parent-nl", "skin.toml")), false)

    // 3. Directory at destination fails closed and never links a temp file inside the directory.
    const dirDest = path.join(env.userDir, "dir-dest")
    fs.mkdirSync(dirDest)
    assert.strictEqual(runWriteFile(dirDest, v1, { expect: "missing" }), 3)
    assert.strictEqual(runWriteFile(dirDest, v1, { noClobber: true }), 2)
    assert.deepStrictEqual(fs.readdirSync(dirDest), [])
  } finally {
    cleanupDir(env.root)
  }
})

test("delete and rename preserve a divergent hidden legacy skin instead of deleting it", () => {
  const env = makeTempEnv()
  try {
    const primary = path.join(env.userDir, "neon.toml")
    const legacy = path.join(env.legacyDir, "neon.toml")
    const vNew = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 34 }, "neon", "user"))
    const vOld = P.serializeToml(P.normalizeSkin({ id: "neon", name: "Neon", height: 48 }, "neon", "user"))
    fs.writeFileSync(primary, vNew, "utf8")
    fs.writeFileSync(legacy, vOld, "utf8")

    const h = loadEngineHarness(env.userDir, env.legacyDir)
    const skin = Object.assign(P.parseToml(vNew, "neon", "user"), { id: "neon", path: primary })
    h.ctx.userSkins = [skin]
    h.ctx.store.recordHash(primary, vNew)
    h.ctx.store.recordHash(legacy, vOld)

    // Delete removes only the visible skin and preserves the divergent legacy file.
    const snap = h.ctx.deleteSnapshotFor("neon")
    h.ctx.deleteUserSkin("neon", snap)
    assert.strictEqual(fs.existsSync(primary), false)
    assert.strictEqual(fs.existsSync(legacy), true, "divergent hidden legacy skin must be preserved")
    assert.strictEqual(fs.readFileSync(legacy, "utf8"), vOld)
    assert.ok(h.notices.some(n => n.key === "status.legacyCopyKept"))

    // Rename also preserves a divergent legacy sibling.
    fs.writeFileSync(primary, vNew, "utf8")
    h.ctx.userSkins = [skin]
    h.ctx.store.recordHash(primary, vNew)
    h.ctx.store.recordHash(legacy, vOld)
    const beforeNotices = h.notices.length
    h.ctx.renameUserSkin("neon", "Neon Two")
    assert.strictEqual(fs.existsSync(path.join(env.userDir, "neon-two.toml")), true)
    assert.strictEqual(fs.existsSync(legacy), true, "divergent hidden legacy skin must be preserved on rename")
    assert.strictEqual(fs.readFileSync(legacy, "utf8"), vOld)
    assert.ok(h.notices.slice(beforeNotices).some(n => n.key === "status.legacyCopyKept"))
  } finally {
    cleanupDir(env.root)
  }
})

test("cross-name rename aborts and rolls back if old file permissions change concurrently", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-ren-perm-"))
  try {
    const oldFile = path.join(env.userDir, "old.toml")
    const newFile = path.join(env.userDir, "new.toml")
    const v1 = "[bar-skin]\nname = \"Old\"\nheight = 34\n"
    const v2 = "[bar-skin]\nname = \"New\"\nheight = 34\n"
    fs.writeFileSync(oldFile, v1, { encoding: "utf8", mode: 0o640 })

    // Shim `ln` to chmod oldFile 0640 -> 0600 right after newFile is linked, before `take` runs.
    const realLn = spawnSync("sh", ["-c", "command -v ln"], { encoding: "utf8" }).stdout.trim()
    const marker = path.join(shim, "did-chmod")
    fs.writeFileSync(path.join(shim, "ln"),
      "#!/bin/sh\n" +
      "\"" + realLn + "\" \"$@\"; rc=$?\n" +
      "if [ \"$rc\" = 0 ] && [ ! -e \"" + marker + "\" ]; then\n" +
      "  : > \"" + marker + "\"\n" +
      "  chmod 0600 -- \"" + oldFile + "\"\n" +
      "fi\n" +
      "exit $rc\n",
      { mode: 0o755 })

    const r = runWriteFile(newFile, v2, {
      noClobber: true,
      removeAfter: oldFile,
      expectOld: md5(v1),
      env: Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
    })
    assert.strictEqual(r, 3, "concurrent permission change on old file during rename must exit 3")
    assert.strictEqual(fs.existsSync(oldFile), true, "old file must be restored")
    assert.strictEqual(fs.statSync(oldFile).mode & 0o777, 0o600, "new 0600 mode on old file must be preserved")
    assert.strictEqual(fs.existsSync(newFile), false, "destination must be rolled back")
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("clipboard transfer fails closed (exit 4) when producer exits non-zero after partial valid TOML", () => {
  const r = spawnSync("bash", ["-c",
    "t=$(mktemp) || exit 1; trap 'rm -f -- \"$t\"' EXIT; " +
    "( printf '[bar-skin]\\nheight = 40\\n'; exit 124 ) | head -c 32769 > \"$t\"; " +
    "ps=(\"${PIPESTATUS[@]}\"); " +
    "[ \"${ps[1]}\" -eq 0 ] || exit 1; " +
    "if [ \"$(wc -c < \"$t\")\" -gt 32768 ]; then exit 3; fi; " +
    "[ \"${ps[0]}\" -eq 0 ] || exit 4; " +
    "cat -- \"$t\""
  ], { encoding: "utf8" })
  assert.strictEqual(r.status, 4)
  assert.strictEqual(r.stdout, "")
})

test("batch REMOVE_SKIN_FILES_SCRIPT preserves conflict exit 3 even when a later file removes cleanly", () => {
  const env = makeTempEnv()
  try {
    const f1 = path.join(env.userDir, "one.toml")
    const f2 = path.join(env.userDir, "two.toml")
    fs.writeFileSync(f1, "changed\n", "utf8")
    fs.writeFileSync(f2, "same\n", "utf8")
    const rc = runRemoveSkins([f1, md5("original\n"), f2, md5("same\n")])
    assert.strictEqual(rc, 3, "conflict on first file must not be overwritten by clean delete of second")
    assert.strictEqual(fs.existsSync(f1), true)
    assert.strictEqual(fs.existsSync(f2), false)
  } finally {
    cleanupDir(env.root)
  }
})

test("cross-name rename keeps destination private (0600) until source permissions are verified", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-stage-priv-"))
  try {
    const source = path.join(env.userDir, "old.toml")
    const dest = path.join(env.userDir, "new.toml")
    const obs = path.join(env.root, "observed-mode")
    const realLn = spawnSync("sh", ["-c", "command -v ln"], { encoding: "utf8" }).stdout.trim()
    fs.writeFileSync(source, "original\n", { encoding: "utf8", mode: 0o644 })
    fs.chmodSync(source, 0o644)
    fs.writeFileSync(path.join(shim, "ln"),
      "#!/bin/sh\n" +
      "chmod 0600 -- \"" + source + "\"\n" +
      "\"" + realLn + "\" \"$@\"; rc=$?\n" +
      "if [ \"$rc\" = 0 ] && [ -f \"" + dest + "\" ] && [ ! -e \"" + obs + "\" ]; then\n" +
      "  stat -c %a -- \"" + dest + "\" > \"" + obs + "\"\n" +
      "fi\n" +
      "exit $rc\n",
      { mode: 0o755 })
    const rc = runWriteFile(dest, "new\n", {
      noClobber: true,
      removeAfter: source,
      expectOld: md5("original\n"),
      env: Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
    })
    assert.strictEqual(rc, 3)
    assert.strictEqual(fs.readFileSync(obs, "utf8").trim(), "600", "destination must never be briefly published at 0644")
    assert.strictEqual(fs.statSync(source).mode & 0o777, 0o600)
    assert.strictEqual(fs.existsSync(dest), false)
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("cross-name rename never applies old file mode or ACL to a concurrent replacement at dest", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-ren-repl-"))
  try {
    const source = path.join(env.userDir, "old.toml")
    const dest = path.join(env.userDir, "new.toml")
    const replacement = path.join(env.root, "concurrent-replacement")
    const realMv = spawnSync("sh", ["-c", "command -v mv"], { encoding: "utf8" }).stdout.trim()
    fs.writeFileSync(source, "original\n", { encoding: "utf8", mode: 0o644 })
    fs.chmodSync(source, 0o644)
    const hasAcl = spawnSync("sh", ["-c", "command -v setfacl >/dev/null 2>&1 && command -v getfacl >/dev/null 2>&1"]).status === 0
    let aclApplied = false
    if (hasAcl) {
      aclApplied = spawnSync("setfacl", ["-m", "u:nobody:r--", source]).status === 0
    }
    fs.writeFileSync(replacement, "concurrent-save\n", { encoding: "utf8", mode: 0o600 })
    fs.chmodSync(replacement, 0o600)

    // Shim `mv` so that the exact moment `take` moves `source` aside (after
    // `has "$dest" "$want"` already passed), a concurrent saver replaces `dest`
    // with a private 0600 file.
    const marker = path.join(shim, "did-replace")
    fs.writeFileSync(path.join(shim, "mv"),
      "#!/bin/sh\n" +
      "\"" + realMv + "\" \"$@\"; rc=$?\n" +
      "if [ \"$rc\" = 0 ] && [ ! -e \"" + marker + "\" ]; then\n" +
      "  case \" $* \" in *\" " + source + " \"*)\n" +
      "    : > \"" + marker + "\"\n" +
      "    \"" + realMv + "\" -fT -- \"" + replacement + "\" \"" + dest + "\"\n" +
      "  ;; esac\n" +
      "fi\n" +
      "exit $rc\n",
      { mode: 0o755 })

    const rc = runWriteFile(dest, "renamed\n", {
      noClobber: true,
      removeAfter: source,
      expectOld: md5("original\n"),
      env: Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
    })
    assert.strictEqual(rc, 3, "concurrent replacement at dest during rename must report conflict (exit 3)")
    assert.strictEqual(fs.existsSync(marker), true, "race shim must have fired")
    assert.strictEqual(fs.existsSync(source), true, "original skin must be restored, not discarded")
    assert.strictEqual(fs.readFileSync(source, "utf8"), "original\n")
    assert.strictEqual(fs.statSync(source).mode & 0o777, 0o644)
    assert.strictEqual(fs.readFileSync(dest, "utf8"), "concurrent-save\n")
    assert.strictEqual(fs.statSync(dest).mode & 0o777, 0o600, "replacement file must keep its own 0600 mode")
    if (aclApplied) {
      const destAcl = spawnSync("getfacl", ["--omit-header", "--numeric", dest], { encoding: "utf8" }).stdout
      assert.strictEqual(/user:\d+:/.test(destAcl), false, "replacement file must not inherit old file's ACL")
    }
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("batch REMOVE_SKIN_FILES_SCRIPT preserves failure exit 1 over conflict exit 3", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-rm-prio-"))
  try {
    const f1 = path.join(env.userDir, "conflict.toml")
    const f2 = path.join(env.userDir, "fail.toml")
    fs.writeFileSync(f1, "changed\n", "utf8")
    fs.writeFileSync(f2, "failme\n", "utf8")
    const realRm = spawnSync("sh", ["-c", "command -v rm"], { encoding: "utf8" }).stdout.trim()
    // Make final unlink of f2's aside file fail so take() returns 1 after f1 returned 3.
    fs.writeFileSync(path.join(shim, "rm"),
      "#!/bin/sh\n" +
      "for a in \"$@\"; do case \"$a\" in *.barcraft.*) exit 1 ;; esac; done\n" +
      "exec \"" + realRm + "\" \"$@\"\n",
      { mode: 0o755 })
    const rc = runRemoveSkins([f1, md5("original\n"), f2, md5("failme\n")],
      Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH }))
    assert.strictEqual(rc, 1, "unrecoverable failure (1) must not be masked by conflict (3)")
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("READ_FILE_HASH_SCRIPT exits 4 when md5sum fails instead of exiting 0 with empty stdout", () => {
  const env = makeTempEnv()
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), "barcraft-hash-fail-"))
  try {
    const f = path.join(env.userDir, "skin.toml")
    fs.writeFileSync(f, "[bar-skin]\nname = \"ok\"\n", "utf8")
    fs.writeFileSync(path.join(shim, "md5sum"), "#!/bin/sh\nexit 124\n", { mode: 0o755 })
    const r = spawnSync("sh", ["-c", P.READ_FILE_HASH_SCRIPT, "sh", f], {
      encoding: "utf8",
      env: Object.assign({}, process.env, { PATH: shim + ":" + process.env.PATH })
    })
    assert.strictEqual(r.status, 4)
    assert.strictEqual(r.stdout.trim(), "")
  } finally {
    cleanupDir(env.root)
    fs.rmSync(shim, { recursive: true, force: true })
  }
})

test("SCAN_SKINS_SCRIPT pins userdir uppercase .TOML ahead of legacy .toml and counts rejected entries toward work budget", () => {
  const env = makeTempEnv()
  try {
    fs.writeFileSync(path.join(env.userDir, "mine.TOML"), "[bar-skin]\nname = \"Current Upper\"\nheight = 44\n", "utf8")
    fs.writeFileSync(path.join(env.legacyDir, "mine.toml"), "[bar-skin]\nname = \"Legacy Lower\"\nheight = 24\n", "utf8")
    const r = spawnSync("sh", ["-c", P.SCAN_SKINS_SCRIPT, "sh", "200", env.userDir, env.legacyDir, "mine"], { encoding: "utf8" })
    assert.strictEqual(r.status, 0)
    const parsed = JSON.parse(r.stdout)
    assert.ok(parsed.rows.length >= 2)
    assert.strictEqual(path.basename(parsed.rows[0].path), "mine.TOML", "current userdir uppercase .TOML must precede legacy .toml")
    const lib = P.parseSkinLibrary(parsed.rows, [env.userDir, env.legacyDir], P.builtinSkins())
    assert.strictEqual(lib[0].name, "Current Upper")
  } finally {
    cleanupDir(env.root)
  }
})

test("rename rollback keeps an independent replacement even with identical bytes and mode", () => {
  const env = makeTempEnv()
  try {
    const source = path.join(env.userDir, "source.toml")
    const dest = path.join(env.userDir, "dest.toml")
    const other = path.join(env.root, "other")
    fs.writeFileSync(source, "original\n")
    fs.writeFileSync(other, "same\n", { mode: 0o600 })
    const inode = fs.statSync(other).ino
    fs.writeFileSync(path.join(env.root, "mv"), [
      "#!/bin/sh",
      'if [ "$3" = "$SOURCE" ]; then',
      '  "$REAL_MV" -fT -- "$OTHER" "$DEST"',
      '  exit 1',
      'fi',
      'exec "$REAL_MV" "$@"'
    ].join("\n"), { mode: 0o755 })
    const code = runWriteFile(dest, "same\n", {
      noClobber: true, removeAfter: source, expectOld: md5("original\n"),
      env: { ...process.env, PATH: env.root + ":" + process.env.PATH, REAL_MV, SOURCE: source, OTHER: other, DEST: dest }
    })
    assert.strictEqual(code, 4)
    assert.strictEqual(fs.statSync(dest).ino, inode)
    assert.strictEqual(fs.readFileSync(source, "utf8"), "original\n")
    assert.deepStrictEqual(leftoverTemps(env.userDir), [])
  } finally { cleanupDir(env.root) }
})

test("scan rejects out-of-directory pins and never publishes partial output on hash failure", () => {
  const env = makeTempEnv()
  try {
    fs.writeFileSync(path.join(env.userDir, "..", "outside.toml"), "outside")
    fs.writeFileSync(path.join(env.userDir, "inside.toml"), "inside")
    const args = ["-c", P.SCAN_SKINS_SCRIPT, "sh", "200", env.userDir, env.legacyDir, "../outside"]
    const scan = spawnSync("sh", args, { encoding: "utf8" })
    assert.strictEqual(scan.status, 0)
    assert.deepStrictEqual(JSON.parse(scan.stdout).rows.map(r => r.text), ["inside"])
    fs.writeFileSync(path.join(env.root, "md5sum"), "#!/bin/sh\nexit 1\n", { mode: 0o755 })
    const failed = spawnSync("sh", args, {
      encoding: "utf8", env: { ...process.env, PATH: env.root + ":" + process.env.PATH }
    })
    assert.notStrictEqual(failed.status, 0)
    assert.strictEqual(failed.stdout, "")
  } finally { cleanupDir(env.root) }
})

console.log("SkinStore: " + passed + " tests passed")
