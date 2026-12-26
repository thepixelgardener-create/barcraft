import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import "SkinParser.js" as SkinParser
import "OmarchyFiles.js" as OmarchyFiles
import "SkinHistory.js" as SkinHistory

// Barcraft's state: the chosen skin, saved skins, preferences, per-monitor
// skins and drafts, and the live preview. The bar owns the primary engine; the
// Studio widget finds it by walking up to the bar strip it sits in, so an edit
// shows on the bar at once.
Item {
  id: engine

  visible: false
  width: 0
  height: 0

  readonly property string homeDir: Quickshell.env("HOME")
  readonly property string configDir: homeDir + "/.config/omarchy"
  // Barcraft 0.2's own state file, read once to move it into shell.json.
  readonly property string legacyStatePath: configDir + "/barcraft.toml"
  // Saved skins sit with the rest of the bar's user files, beside Omarchy's
  // ~/.config/omarchy/bar/modules and bar/scripts. The 0.2 folder still loads.
  readonly property string userSkinsDir: configDir + "/bar/skins"
  readonly property string legacySkinsDir: configDir + "/bar-skins"
  readonly property string userShellTomlPath: configDir + "/shell.toml"
  readonly property string userShellJsonPath: configDir + "/shell.json"
  readonly property string menuExtensionPath: configDir + "/extensions/omarchy-menu.jsonc"
  readonly property string updateHookPath: configDir + "/hooks/post-update.d/barcraft-sync"
  readonly property string pluginDir: {
    var raw = String(Qt.resolvedUrl(".")).replace(/^(?:file|qs):\/\//, "").replace(/\/$/, "")
    try { return decodeURIComponent(raw) } catch (e) { return raw }
  }
  // The version of this code, the same as in manifest.json. An update swaps the
  // files and brings the new manifest, but the shell runs the old code until it
  // restarts (omacom/omarchy#6981).
  readonly property string pluginVersion: "0.99.5"
  readonly property string installedVersion: manifest && manifest.version ? String(manifest.version) : pluginVersion
  readonly property bool restartNeeded: installedVersion !== pluginVersion
  readonly property string pluginAuthor: manifest && manifest.author ? String(manifest.author) : "frueh"
  readonly property string pluginLicense: manifest && manifest.license ? String(manifest.license) : "MIT"
  readonly property string repositoryUrl: "https://github.com/thepixelgardener-create/barcraft"
  readonly property string issuesUrl: "https://github.com/thepixelgardener-create/barcraft/issues"
  readonly property string shareSkinsUrl: "https://github.com/thepixelgardener-create/barcraft/issues/4"
  readonly property string remoteManifestUrl: "https://raw.githubusercontent.com/thepixelgardener-create/barcraft/main/manifest.json"

  // Explicit user-triggered Barcraft update check state:
  // "idle" | "checking" | "uptodate" | "available" | "ahead" | "error"
  readonly property alias updateState: integrations.updateState
  readonly property alias remoteVersion: integrations.remoteVersion

  property bool isPrimary: true
  // Handed in by the bar: the shell's config facade (writes shell.json),
  // the `bar:` subtree it last loaded, the plugin manifest, and orientation.
  property var shellApi: null
  property var barConfig: null
  property var manifest: null
  property bool vertical: false
  property var ensureStudioButtonFn: null

  property string activeSkinId: "floating"
  property bool followTheme: true
  // Omarchy standard: show Omarchy's own bar look on every screen. Skins,
  // per-monitor choices and drafts stay put for when it goes off again.
  property bool standard: false
  property bool studioButtonPlaced: false
  // User's Omarchy bar.background ("none" or "opaque") captured before
  // Barcraft enables Glass blur, so leaving a blurry skin or switching to
  // Omarchy standard restores Omarchy 4.6's default Clear Bar instead of
  // clobbering it to opaque.
  property string preBlurBackground: ""
  // Omarchy's background as the user picked it, also while a blurred skin has
  // Glassy turned on.
  readonly property string ownBackground: preBlurBackground || currentOmarchyBackground()
  // The background asked of Omarchy, or "". Omarchy and the shell each write all
  // of shell.json, so nothing is saved until the shell has read the answer: a
  // save in between would put the old background back.
  property string _backgroundPending: ""
  property string _backgroundBefore: ""
  property int _backgroundChecks: 0
  readonly property bool changingBackground: _backgroundPending !== ""
  property int presetsVersion: SkinParser.PRESETS_VERSION
  onStandardChanged: if (isPrimary && settled) Qt.callLater(engine.syncBlur)
  // Open Studio panels editing this engine. While any is open the bar holds
  // its surface still, so live resizes don't blank the strip (Bar.qml).
  property int studioHolds: 0
  readonly property bool studioOpen: studioHolds > 0
  function holdStudio() { studioHolds++ }
  function releaseStudio() { studioHolds = Math.max(0, studioHolds - 1) }
  readonly property var builtinSkins: SkinParser.builtinSkins()
  readonly property var essentialsSkins: builtinSkins.filter(function(s) { return s.group === "essentials" })
  readonly property var omarchySkins: builtinSkins.filter(function(s) { return s.group === "omarchy" })
  readonly property var wildSkins: builtinSkins.filter(function(s) { return s.group === "wild" })
  property var userSkins: []
  property var skinDiagnostics: []
  property int truncatedSkinCount: 0
  property var _recentSavedSlugs: []
  property string _lastPinnedRescanKey: ""
  property var customSkin: SkinParser.defaultSkin()
  property bool hasCustomDraft: false
  // MD5 of the on-disk skin file the main draft started from ("" if none/unknown).
  property string draftBaseHash: ""
  // screen name -> skin id ("theme" for the theme's skin).
  property var monitorSkins: ({})
  // screen name -> unsaved edited/pasted skin object for that screen.
  property var monitorDrafts: ({})
  // screen name -> MD5 of the on-disk skin file that screen's draft started from.
  property var monitorDraftBaseHashes: ({})
  // Looks that undo goes back to, newest last, and the ones it came from
  // (SkinHistory.js). They last until the shell restarts.
  property var _undoLooks: []
  property var _redoLooks: []
  property bool _stepOpen: false
  property string _lastEdit: ""
  property double _lastEditAt: 0
  // Monotonic edit token per target so an async save never clobbers newer edits.
  property var _editTokens: ({})
  property var prefs: SkinParser.defaultPrefs()
  property int revision: 0
  property bool stateLoaded: false
  property int _legacyWaits: 0
  // Set a moment after the saved state is in, so loading it never counts as
  // the user changing something (blur sync, icon tokens).
  property bool settled: false

  // A skin shown on the bar while a card is hovered or has the keyboard
  // cursor, without committing to it. "" previews on every screen that has
  // no override of its own.
  property var previewSkin: null
  property string previewScreen: ""
  readonly property bool previewing: previewSkin !== null

  // The active theme's colors.toml: ordered swatches and key -> hex.
  property var themePalette: []
  property var themeColors: ({})

  // Studio messages: a translation key, its %1, and whether it's an error.
  signal notice(string key, string arg, bool isError)
  // Arms a second-press Save confirmation pinned to the exact on-disk hash
  // observed when the warning was shown.
  signal saveOverwriteArmed(string rawName, string screenTarget, string expectedHash, string expectedDest)
  property int _saveRequestSeq: 0
  property var _latestSaveSeqByTarget: ({})
  // Emitted after a saved skin rename is confirmed on disk.
  signal skinRenamed(string oldId, string newId)

  readonly property var pinnedSkinSlugs: SkinParser.pinnedScanSlugs(
    activeSkinId, monitorSkins, hasCustomDraft ? customSkin : null,
    monitorDrafts, userSkins, builtinSkins, _recentSavedSlugs)

  function _rememberSavedSlug(slug) {
    var s = String(slug || "").trim()
    if (!s) return
    var next = [s]
    var prev = Array.isArray(_recentSavedSlugs) ? _recentSavedSlugs : []
    for (var i = 0; i < prev.length && next.length < 20; i++) {
      if (prev[i] !== s) next.push(prev[i])
    }
    _recentSavedSlugs = next
  }

  function _forgetSavedSlug(slug) {
    var s = String(slug || "").trim()
    if (!s || !Array.isArray(_recentSavedSlugs) || _recentSavedSlugs.indexOf(s) === -1) return
    _recentSavedSlugs = _recentSavedSlugs.filter(function(item) { return item !== s })
  }

  function _rescanIfPinnedMissing() {
    if (truncatedSkinCount <= 0) {
      _lastPinnedRescanKey = ""
      return
    }
    var slugs = pinnedSkinSlugs || []
    if (slugs.length === 0) return
    var missing = false
    for (var i = 0; i < slugs.length; i++) {
      var slug = slugs[i]
      if (isUserSkin(slug)) continue
      var foundByFile = false
      for (var j = 0; j < userSkins.length; j++) {
        var p = String(userSkins[j].path || "")
        if (p.slice(-slug.length - 6) === "/" + slug + ".toml") {
          foundByFile = true
          break
        }
      }
      if (!foundByFile) {
        missing = true
        break
      }
    }
    if (!missing) return
    var key = slugs.join(",")
    if (key === _lastPinnedRescanKey) return
    _lastPinnedRescanKey = key
    Qt.callLater(store.rescan)
  }

  SkinStore {
    id: store
    isPrimary: engine.isPrimary
    configDir: engine.configDir
    userSkinsDir: engine.userSkinsDir
    legacySkinsDir: engine.legacySkinsDir
    builtinSkins: engine.builtinSkins
    pinnedSlugs: engine.pinnedSkinSlugs
    onSkinsScanned: function(skins, diagnostics, renamedIds, truncatedCount) {
      engine._initialScanDone = true
      engine.skinDiagnostics = diagnostics || []
      engine._renamedSkinIds = renamedIds || ({})
      engine.truncatedSkinCount = Number(truncatedCount) > 0 ? Math.floor(Number(truncatedCount)) : 0
      if (JSON.stringify(skins) !== JSON.stringify(engine.userSkins)) {
        engine.userSkins = skins
        engine.revision++
      }
      engine._migrateRenamedIds()
      engine._rescanIfPinnedMissing()
    }
  }

  readonly property var themeSkinInspection: {
    var _deps = engine.userSkins
    return SkinParser.inspectShellValues(Commons.Color.shellValues, function(id) { return engine.findSkinById(id) })
  }
  readonly property var themeSkin: themeSkinInspection ? themeSkinInspection.skin : null
  property bool _hadThemeSkin: false
  onThemeSkinChanged: {
    var has = themeSkin !== null
    if (has === _hadThemeSkin) return
    _hadThemeSkin = has
    if (isPrimary && settled && prefs && prefs.omarchyMenu) Qt.callLater(engine.syncMenu)
  }
  readonly property bool usingThemeSkin: followTheme && themeSkin !== null && !hasCustomDraft

  readonly property var committedSkin: {
    if (hasCustomDraft && customSkin) return customSkin
    if (followTheme && themeSkin) return themeSkin
    var found = findSkinById(activeSkinId)
    return found ? found : SkinParser.defaultSkin()
  }
  readonly property var activeSkin: (previewSkin && previewScreen === "") ? previewSkin : committedSkin

  // Standard holds unless a preview runs for that screen, so hovering a card
  // still shows the skin it would bring back. Hovering the Omarchy standard
  // tile activates standard preview (including stock Clear Bar / mist), and a
  // Main preview leaves overridden monitors in their committed mode.
  readonly property bool standardActive: standardFor("")
  function standardFor(screenName) {
    var name = normalizeTarget(screenName)
    if (previewSkin) {
      var targetMatch = previewScreen === name || (previewScreen === "" && (!name || !hasMonitorSkin(name)))
      if (previewSkin.id === "standard") {
        if (previewScreen === "" || targetMatch) return true
      } else if (targetMatch) {
        return false
      }
    }
    return standard
  }

  SkinLook {
    id: mainLook
    skin: engine.activeSkin
    paletteMap: engine.themeColors
    barGlassy: engine.ownBackground === "glassy"
    standard: engine.standardActive
    vertical: engine.vertical
  }
  readonly property var look: mainLook
  readonly property color effectiveForeground: mainLook.effectiveForeground
  // Whether Hyprland blurs the bars now.
  readonly property bool blurActive: currentOmarchyBackground() === "glassy"

  function resolveColorRef(ref) {
    return mainLook.resolveRef(ref)
  }

  // ---- Target helpers & token tracking -------------------------------------

  function normalizeTarget(screenName) {
    return String(screenName || "")
  }

  // Bumped when state is reloaded from shell.json: every pending save then
  // sees its target as changed.
  property int _tokenEpoch: 0

  function _tokenFor(screenName) {
    var key = normalizeTarget(screenName)
    return _tokenEpoch + ":" + ((_editTokens && _editTokens[key]) ? _editTokens[key] : 0)
  }

  function _bumpToken(screenName) {
    var key = normalizeTarget(screenName)
    var next = {}
    for (var k in _editTokens) next[k] = _editTokens[k]
    next[key] = (next[key] || 0) + 1
    _editTokens = next
    return next[key]
  }

  function _setMonitorDraft(screenName, skinObj) {
    var name = normalizeTarget(screenName)
    if (!name) return
    var next = {}
    for (var k in monitorDrafts) next[k] = monitorDrafts[k]
    if (skinObj) next[name] = skinObj
    else delete next[name]
    monitorDrafts = next
  }

  function _draftBaseHashFor(screenName) {
    var name = normalizeTarget(screenName)
    if (!name) return SkinParser.sanitizeMd5(draftBaseHash)
    return (monitorDraftBaseHashes && monitorDraftBaseHashes[name])
      ? SkinParser.sanitizeMd5(monitorDraftBaseHashes[name]) : ""
  }

  function _setDraftBaseHash(screenName, hash) {
    var name = normalizeTarget(screenName)
    var clean = SkinParser.sanitizeMd5(hash)
    if (!name) {
      draftBaseHash = clean
      return
    }
    var next = {}
    for (var k in monitorDraftBaseHashes) next[k] = monitorDraftBaseHashes[k]
    if (clean) next[name] = clean
    else delete next[name]
    monitorDraftBaseHashes = next
  }

  function _captureDraftBaseHash(screenName) {
    var target = normalizeTarget(screenName)
    var baseId = targetBaseId(target)
    var baseSkin = baseId ? findSkinById(baseId) : null
    if (!baseSkin || baseSkin.source !== "user") return ""
    var path = baseSkin.path || skinPath(baseSkin.id)
    return SkinParser.sanitizeMd5(store.hashForPath(path))
  }

  // ---- Finding skins -------------------------------------------------------

  function findSkinById(id) {
    var target = String(id || "")
    for (var i = 0; i < userSkins.length; i++) {
      if (userSkins[i].id === target) return userSkins[i]
    }
    for (var j = 0; j < builtinSkins.length; j++) {
      if (builtinSkins[j].id === target) return builtinSkins[j]
    }
    var alias = SkinParser.canonicalSkinId(target)
    if (alias !== target) {
      for (var k = 0; k < builtinSkins.length; k++) {
        if (builtinSkins[k].id === alias) return builtinSkins[k]
      }
    }
    return null
  }

  function isUserSkin(id) {
    for (var i = 0; i < userSkins.length; i++) if (userSkins[i].id === id) return true
    return false
  }

  function monitorSkinFor(screenName) {
    var id = monitorSkins ? monitorSkins[normalizeTarget(screenName)] : undefined
    if (!id) return null
    if (id === "theme") return themeSkin
    return findSkinById(id)
  }

  function monitorDraftFor(screenName) {
    var name = normalizeTarget(screenName)
    if (!name || !monitorDrafts) return null
    return monitorDrafts[name] || null
  }

  // An unavailable file/theme falls back to Main, but the stored assignment
  // must still be removable without clearing the other displays.
  function hasMonitorAssignment(screenName) {
    var name = normalizeTarget(screenName)
    return !!name && (monitorDraftFor(name) !== null || !!(monitorSkins && monitorSkins[name]))
  }

  function hasMonitorSkin(screenName) {
    return monitorDraftFor(screenName) !== null || monitorSkinFor(screenName) !== null
  }

  function hasDraftFor(screenName) {
    var name = normalizeTarget(screenName)
    return name ? (monitorDraftFor(name) !== null) : hasCustomDraft
  }

  // Canonical committed skin for a target ("" = Main skin, else screen name).
  function committedSkinFor(screenName) {
    var name = normalizeTarget(screenName)
    if (!name) return committedSkin
    var draft = monitorDraftFor(name)
    if (draft) return draft
    var own = monitorSkinFor(name)
    return own || committedSkin
  }

  // The skin a screen wears: its own draft or override if it has one, else the
  // main skin, with a preview on top while one runs for that screen.
  function skinForScreen(screenName) {
    var name = normalizeTarget(screenName)
    var own = name ? (monitorDraftFor(name) || monitorSkinFor(name)) : null
    if (previewSkin) {
      if (previewScreen === name) return previewSkin
      if (previewScreen === "" && !own) return previewSkin
    }
    return own || committedSkin
  }

  // The base saved/built-in id a target is currently assigned to (or "" if none).
  function targetBaseId(screenName) {
    var name = normalizeTarget(screenName)
    if (!name) return usingThemeSkin ? "theme" : activeSkinId
    var id = monitorSkins ? monitorSkins[name] : undefined
    return id ? String(id) : ""
  }

  // True if another target (main skin or another monitor) is using `id`.
  function isSkinShared(id, excludeScreen) {
    var slug = String(id || "")
    if (!slug) return false
    var skip = normalizeTarget(excludeScreen)
    if (skip !== "" && !usingThemeSkin && activeSkinId === slug) return true
    for (var s in monitorSkins) {
      if (s !== skip && monitorSkins[s] === slug) return true
    }
    return false
  }

  // What windows make room for, from committed skins only, so hovering a
  // preview never makes every tiled window jump.
  function barSizePxOf(skin) {
    var stock = vertical ? Style.bar.sizeVertical : Style.bar.sizeHorizontal
    if (!skin || skin.height === "auto") return stock
    var px = Style.space(Number(skin.height) || 30)
    return vertical ? Math.max(Style.bar.sizeVertical, px) : px
  }

  function edgePxOf(skin) {
    if (!skin || skin.mode === "edge") return 0
    return skin.edgeMargin === "auto" ? Style.gapsOut : Style.space(Number(skin.edgeMargin) || 0)
  }

  function zoneFor(screenName) {
    if (standard) return { standard: true, sizePx: barSizePxOf(null), edgePx: 0, autoHide: false }
    var own = committedSkinFor(screenName)
    return {
      standard: false,
      sizePx: barSizePxOf(own),
      edgePx: edgePxOf(own),
      autoHide: own.visibility === "autohide"
    }
  }

  // The id the Studio marks as chosen for a target ("" = draft or inheriting main).
  function chosenIdFor(screenName) {
    var name = normalizeTarget(screenName)
    if (standard) return name ? "" : "standard"
    if (name) {
      if (monitorDraftFor(name)) return ""
      var id = monitorSkins ? monitorSkins[name] : undefined
      return id && monitorSkinFor(name) ? String(id) : ""
    }
    if (usingThemeSkin) return "theme"
    return hasCustomDraft ? "" : committedSkin.id
  }

  // ---- Choosing ------------------------------------------------------------

  function previewById(id, screenName, artworkOnly) {
    var s = artworkOnly ? SkinParser.withArtwork(committedSkinFor(screenName), id)
      : (id === "theme" ? themeSkin : (id === "standard" ? SkinParser.standardSkin() : findSkinById(id)))
    if (!s) return
    previewScreen = normalizeTarget(screenName)
    previewSkin = s
  }

  function clearPreview() {
    if (previewSkin !== null) previewSkin = null
    previewScreen = ""
  }

  function setStandard(enabled) {
    clearPreview()
    _remember()
    _bumpToken("")
    standard = !!enabled
    revision++
    persistState()
  }

  function selectSkin(id) {
    if (id === "standard") {
      setStandard(true)
      return true
    }
    if (id === "theme") {
      setFollowTheme(true)
      return true
    }
    var found = findSkinById(id)
    if (!found) return false
    clearPreview()
    _remember()
    _bumpToken("")
    standard = false
    activeSkinId = found.id
    hasCustomDraft = false
    _setDraftBaseHash("", "")
    customSkin = SkinParser.normalizeSkin(found, found.id, found.source)
    if (themeSkin) followTheme = false
    revision++
    persistState()
    return true
  }

  // Gives one screen its own skin; "" hands it back to the main skin.
  function selectForScreen(screenName, id) {
    var name = normalizeTarget(screenName)
    if (!name) {
      selectSkin(id)
      return
    }
    var next = {}
    for (var k in monitorSkins) next[k] = monitorSkins[k]
    if (!id) delete next[name]
    else next[name] = id === "theme" ? "theme" : String(id)
    clearPreview()
    _remember()
    _bumpToken(name)
    _setMonitorDraft(name, null)
    _setDraftBaseHash(name, "")
    if (id) standard = false
    monitorSkins = next
    revision++
    persistState()
  }

  // Hands every screen back to the main skin, dropping all per-monitor
  // overrides and drafts while keeping the main skin intact.
  function clearAllMonitorSkins() {
    var hasMonitors = monitorSkins && Object.keys(monitorSkins).length > 0
    var hasDrafts = monitorDrafts && Object.keys(monitorDrafts).length > 0
    if (!hasMonitors && !hasDrafts) return
    clearPreview()
    _remember()
    var keys = {}
    for (var m in monitorSkins) keys[m] = true
    for (var d in monitorDrafts) keys[d] = true
    for (var k in keys) _bumpToken(k)
    monitorSkins = ({})
    monitorDrafts = ({})
    monitorDraftBaseHashes = ({})
    revision++
    persistState()
  }

  function setFollowTheme(enabled) {
    clearPreview()
    _remember()
    _bumpToken("")
    followTheme = !!enabled
    if (followTheme && themeSkin) standard = false
    if (followTheme && themeSkin) {
      hasCustomDraft = false
      _setDraftBaseHash("", "")
    }
    revision++
    persistState()
  }

  // Right-click on the widget: the theme's skin, the essential presets and the
  // saved skins, in a ring. Returns the name now on.
  function cycleSkin() {
    var ring = ["standard"]
    if (themeSkin) ring.push("theme")
    var list = essentialsSkins
    for (var i = 0; i < list.length; i++) ring.push(list[i].id)
    for (var j = 0; j < userSkins.length; j++) ring.push(userSkins[j].id)
    if (ring.length === 0) return ""
    var current = standard ? "standard" : (usingThemeSkin ? "theme" : activeSkinId)
    var idx = ring.indexOf(current)
    var next = ring[(idx + 1) % ring.length]
    selectSkin(next)
    return currentName()
  }

  // What the bar wears now, for the widget's tooltip and the IPC.
  function currentName(screenName) {
    var name = normalizeTarget(screenName)
    if (standardFor(name)) return strings.t("label.standard")
    var s = name ? committedSkinFor(name) : activeSkin
    return s ? s.name : ""
  }

  // The id the menu's checkmarks compare against.
  function currentId() {
    if (standard) return "standard"
    if (usingThemeSkin) return "theme"
    if (hasCustomDraft) return "draft"
    return committedSkin.id
  }

  // Omarchy's on-screen display, as volume and brightness use it: for a
  // change made by keybinding, right-click or IPC, where no panel is open.
  function announce() {
    if (!isPrimary) return
    var payload = JSON.stringify({ icon: "󰍜", message: SkinParser.neutralizeMarkup(currentName()), duration: "1100" })
    runCommand(["omarchy-shell", "-q", "osd", "show", payload])
  }

  function notifyMissingStudioButton() {
    if (!isPrimary) return
    runCommand(["omarchy-notification-send", "-g", "󰍜", "Barcraft", strings.t("notify.missingButton")])
  }

  // ---- Undo ----------------------------------------------------------------

  // Everything a change to a skin can touch, as SkinHistory.js describes it.
  function _look() {
    var targets = { "": { id: activeSkinId, draft: hasCustomDraft ? customSkin : null } }
    for (var m in monitorSkins) targets[m] = { id: monitorSkins[m], draft: monitorDraftFor(m) }
    for (var d in monitorDrafts) if (!targets[d]) targets[d] = { id: "", draft: monitorDrafts[d] }
    for (var name in targets) {
      var target = targets[name]
      var worn = !target.draft && !(name === "" && usingThemeSkin)
      target.base = _draftBaseHashFor(name)
      target.saved = worn && isUserSkin(target.id) ? findSkinById(target.id) : null
    }
    return { standard: standard, followTheme: followTheme, targets: targets, glassy: _ownGlassy() }
  }

  // Called before every change to a skin. All that one click or key changes is
  // one step, and so is a setting changed again within a second when it has a
  // name in `edit`, as one with a slider does. `glassy`: the change is about to
  // turn off the user's own Glassy, too.
  function _remember(edit, glassy) {
    if (_stepOpen) return
    _stepOpen = true
    Qt.callLater(engine._closeStep)
    var now = Date.now()
    var goesOn = !!edit && edit === _lastEdit && now - _lastEditAt < 1000
    _lastEdit = edit || ""
    _lastEditAt = now
    if (goesOn) return
    var look = _look()
    if (!glassy) delete look.glassy
    _undoLooks = SkinHistory.push(_undoLooks, look)
    _redoLooks = []
  }

  function _closeStep() { _stepOpen = false }

  function canUndo() { return SkinHistory.previous(_undoLooks, _look()) !== null }
  function canRedo() { return SkinHistory.previous(_redoLooks, _look()) !== null }
  function undo() { return _stepTo(true) }
  function redo() { return _stepTo(false) }

  function _stepTo(back) {
    var now = _look()
    var found = SkinHistory.previous(back ? _undoLooks : _redoLooks, now)
    if (!found) return false
    if (found.look.glassy === undefined) delete now.glassy
    if (back) {
      _undoLooks = found.rest
      _redoLooks = SkinHistory.push(_redoLooks, now)
    } else {
      _redoLooks = found.rest
      _undoLooks = SkinHistory.push(_undoLooks, now)
    }
    _wear(found.look)
    var names = SkinHistory.changedDisplays(now, found.look).map(function(display) {
      return (display ? display + " · " : "") + currentName(display)
    })
    notice(back ? "status.undone" : "status.redone", names.join(", "), false)
    return true
  }

  function _wear(look) {
    clearPreview()
    // A save or paste still under way finds its target changed.
    _tokenEpoch++
    _lastEdit = ""
    var skins = {}
    var drafts = {}
    var bases = {}
    for (var name in look.targets) {
      var target = look.targets[name]
      // A saved skin that is gone by now comes back as unsaved edits.
      var gone = !!target.saved && !isUserSkin(target.id)
      var draft = gone ? SkinParser.normalizeSkin(target.saved, target.id, "custom") : target.draft
      if (name === "") {
        activeSkinId = target.id
        if (draft) customSkin = draft
        hasCustomDraft = !!draft
        continue
      }
      if (target.id && !gone) skins[name] = target.id
      if (draft) drafts[name] = draft
      if (draft && target.base) bases[name] = target.base
    }
    draftBaseHash = hasCustomDraft ? look.targets[""].base : ""
    monitorSkins = skins
    monitorDrafts = drafts
    monitorDraftBaseHashes = bases
    followTheme = look.followTheme
    standard = look.standard
    if (look.glassy !== undefined) _setOwnGlassy(look.glassy)
    revision++
    persistState()
  }

  // For a saved skin whose file changed: `change` gets each look's target on
  // it and returns what it is now.
  function _updateLooks(id, change) {
    _undoLooks = SkinHistory.updateSkin(_undoLooks, id, change)
    _redoLooks = SkinHistory.updateSkin(_redoLooks, id, change)
  }

  // ---- Editing -------------------------------------------------------------

  function updateField(key, value, screenName) {
    var target = normalizeTarget(screenName)
    clearPreview()
    var base = committedSkinFor(target)
    var next = key === "art" ? SkinParser.withArtwork(base, value) : SkinParser.copySkin(base)
    if (key !== "art") next[key] = value
    if (key === "mode") {
      if (value === "edge") {
        next.edgeMargin = 0
        next.sideMargin = 0
        next.radius = 0
      } else if (base.mode === "edge") {
        next.edgeMargin = 6
        next.sideMargin = 10
        if (next.radius === 0) next.radius = 12
      }
    }
    var normalized = SkinParser.normalizeSkin(next, next.id, "custom")
    // Letting go of a slider where it was, say, is no edit.
    var changed = JSON.stringify(normalized) !== JSON.stringify(SkinParser.normalizeSkin(base, base.id, "custom"))
    if (!changed && !standard) return
    // A slider or a color picker sends many values, and all of them are one step.
    var dragged = typeof value === "number" || key === "gradientTo" || key.indexOf("custom") === 0
    _remember(dragged ? target + ":" + key : "")
    standard = false
    if (changed) {
      if (!hasDraftFor(target)) _setDraftBaseHash(target, _captureDraftBaseHash(target))
      _bumpToken(target)
      if (target) {
        _setMonitorDraft(target, normalized)
      } else {
        customSkin = normalized
        hasCustomDraft = true
      }
    }
    revision++
    persistDebounce.restart()
  }

  function toggleAutoHide(screenName) {
    var target = normalizeTarget(screenName)
    // Omarchy standard never hides, whatever the skin under it does.
    var hides = !standard && committedSkinFor(target).visibility === "autohide"
    updateField("visibility", hides ? "always" : "autohide", target)
  }

  function _connectedScreenNames() {
    var out = []
    if (typeof Quickshell === "undefined" || !Quickshell || !Quickshell.screens) return out
    var list = Quickshell.screens
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name) out.push(String(list[i].name))
    }
    return out
  }

  // True when any active skin asks for Hyprland's Glassy blur. When connected
  // screens are known, checks what each connected screen actually wears so a
  // per-monitor Frosted/Islands skin enables blur and an unplugged override
  // doesn't hold it on.
  function anyActiveSkinWantsBlur(screenNames) {
    if (standard) return false
    var screens = Array.isArray(screenNames) ? screenNames : _connectedScreenNames()
    if (screens.length > 0) {
      for (var i = 0; i < screens.length; i++) {
        var s = committedSkinFor(screens[i])
        if (s && s.blur) return true
      }
      return false
    }
    if (committedSkin && committedSkin.blur) return true
    for (var d in monitorDrafts) {
      if (monitorDrafts[d] && monitorDrafts[d].blur) return true
    }
    for (var m in monitorSkins) {
      if (monitorDrafts && monitorDrafts[m]) continue
      var ms = monitorSkinFor(m)
      if (ms && ms.blur) return true
    }
    return false
  }

  // Blur is Omarchy's Glassy bar: omarchy-bar installs the Hyprland layer
  // rule globally. Enabling blur marks the active target; disabling clears
  // blur on every committed skin currently requesting it, and turns off a
  // Glassy the user picked in Omarchy.
  function setBlur(enabled, screenName) {
    var want = !!enabled
    var target = normalizeTarget(screenName)
    if (want) {
      var blurTarget = (target !== "" && hasMonitorSkin(target)) ? target : ""
      var cur = committedSkinFor(blurTarget)
      if (!cur || !cur.blur || standard) updateField("blur", true, blurTarget)
    } else {
      if (_ownGlassy()) {
        _remember("", true)
        _setOwnGlassy(false)
      }
      if (committedSkin && committedSkin.blur) updateField("blur", false, "")
      var seen = {}
      for (var d in monitorDrafts) seen[d] = true
      for (var m in monitorSkins) seen[m] = true
      for (var s in seen) {
        var ms = committedSkinFor(s)
        if (ms && ms.blur) updateField("blur", false, s)
      }
    }
    Qt.callLater(engine.syncBlur)
  }

  // Icon scale writes global [bar] tokens in ~/.config/omarchy/shell.toml.
  function setSharedIconScale(scale) {
    updateField("iconScale", scale, "")
  }

  // Standard leaves blur to Omarchy's own background setting.
  readonly property bool committedBlur: {
    if (revision < 0) return false
    var _ms = monitorSkins
    var _md = monitorDrafts
    var _cs = committedSkin
    var _st = standard
    var _sc = Quickshell.screens
    void _ms; void _md; void _cs; void _st; void _sc
    return anyActiveSkinWantsBlur()
  }
  onCommittedBlurChanged: if (isPrimary && settled) Qt.callLater(engine.syncBlur)

  function currentOmarchyBackground() {
    var cfg = barConfig && typeof barConfig === "object" ? barConfig : {}
    var bg = String(cfg.background || "")
    if (bg === "none" || bg === "glassy" || bg === "opaque") return bg
    return cfg.transparent === false ? "opaque" : "none"
  }

  // A blurred skin turns on Omarchy's Glassy. Once no screen wears one, the
  // background from before returns. With none from before, Glassy is the user's
  // own. `_glassyBack` is on while undo brings that one back.
  property bool _glassyBack: false
  function _wantsGlassy() { return _glassyBack || (!standard && committedBlur) }
  function _ownGlassy() { return _glassyBack || (!preBlurBackground && currentOmarchyBackground() === "glassy") }

  function _setOwnGlassy(on) {
    if (on === _ownGlassy()) return
    _glassyBack = on
    preBlurBackground = on ? "" : "none"
    Qt.callLater(engine.syncBlur)
  }

  function syncBlur() {
    if (!isPrimary || !settled || _backgroundPending) return
    var current = currentOmarchyBackground()
    if (_wantsGlassy()) {
      if (current !== "glassy") _changeBackground("glassy")
      else _glassyBack = false
    } else if (current === "glassy") {
      if (preBlurBackground) _changeBackground(preBlurBackground)
    } else if (preBlurBackground) {
      preBlurBackground = ""
      persistState()
    }
  }

  function _changeBackground(background) {
    persistState()
    _backgroundPending = background
    _backgroundBefore = currentOmarchyBackground()
    _backgroundChecks = 0
    _askForBackground()
  }

  // Asks three times at most: Omarchy's command can fail when something else
  // turns on the blur at the same moment.
  function _askForBackground() {
    runCommand(OmarchyFiles.backgroundCommand(userShellJsonPath, _savedJson, _backgroundPending), function(code) {
      if (code === 0) engine._checkBackground()
      else if ((engine._backgroundChecks += 10) < 30) engine._askForBackground()
      else engine._backgroundDone()
    })
  }

  // The shell reads the changed shell.json within moments, but misses a change
  // made while it was reading or saving the file. That one is asked for again.
  function _checkBackground() {
    if (currentOmarchyBackground() !== _backgroundBefore || ++_backgroundChecks >= 30) _backgroundDone()
    else if (_backgroundChecks % 10 === 0) _askForBackground()
    else backgroundTimer.restart()
  }

  function _backgroundDone() {
    var asked = _backgroundPending
    var worked = currentOmarchyBackground() === asked
    _backgroundPending = ""
    if (_glassyBack && asked === "glassy" && !worked) {
      _glassyBack = false
      // Undo can try again.
      _undoLooks = SkinHistory.push(_undoLooks, Object.assign(_look(), { glassy: true }))
    }
    // Another skin may have been picked meanwhile. A change that failed is
    // tried again with the next one, not by itself.
    if (worked || _wantsGlassy() !== (asked === "glassy")) syncBlur()
    persistState()
  }

  Timer {
    id: backgroundTimer
    interval: 50
    repeat: false
    onTriggered: engine._checkBackground()
  }

  function setPref(key, value) {
    var next = {}
    for (var k in prefs) next[k] = prefs[k]
    next[key] = value
    prefs = SkinParser.normalizePrefs(next)
    persistDebounce.restart()
    if (key === "omarchyMenu") Qt.callLater(engine.syncMenu)
    else if (key === "updateCheck") Qt.callLater(engine.syncUpdateHook)
  }

  function resetTarget(screenName) {
    var target = normalizeTarget(screenName)
    clearPreview()
    _remember()
    _bumpToken(target)
    if (target) {
      _setMonitorDraft(target, null)
      _setDraftBaseHash(target, "")
      revision++
      persistState()
      return
    }
    // Reset discards the Main draft and nothing else: Omarchy standard stays
    // as it is.
    hasCustomDraft = false
    _setDraftBaseHash("", "")
    var found = findSkinById(activeSkinId)
    customSkin = SkinParser.normalizeSkin(found || SkinParser.defaultSkin(), activeSkinId, "builtin")
    revision++
    persistState()
  }

  // ---- Saved skins ---------------------------------------------------------

  function builtinIdTaken(slug) {
    return SkinParser.isReservedSkinId(slug, builtinSkins)
  }

  // A file name for a skin: never a built-in or reserved id, and when `unique`,
  // not another saved skin's either.
  function slugForName(name, ownId, unique) {
    var slug = SkinParser.slugify(name)
    if (builtinIdTaken(slug)) slug = (slug + "-custom").slice(0, 40)
    if (!unique) return slug
    var candidate = slug
    var n = 2
    while (candidate !== ownId && isUserSkin(candidate)) {
      candidate = (slug.slice(0, 36) + "-" + n)
      n++
    }
    return candidate
  }

  function skinPath(slug) {
    return userSkinsDir + "/" + slug + ".toml"
  }

  function replaceUserSkin(oldId, skin) {
    var updated = []
    var placed = false
    for (var i = 0; i < userSkins.length; i++) {
      var s = userSkins[i]
      if (s.id === skin.id || s.id === oldId) {
        if (!placed) updated.push(skin)
        placed = true
      } else {
        updated.push(s)
      }
    }
    if (!placed) updated.push(skin)
    userSkins = updated
  }

  function saveUserSkin(rawName, forceOverwrite, screenName, confirmedHash, confirmedDest) {
    var targetScreen = normalizeTarget(screenName)
    var sourceSkin = committedSkinFor(targetScreen)
    var cleanName = SkinParser.sanitizeLabel(rawName, 40)
    if (!cleanName) cleanName = sourceSkin.name || "Custom"
    // Only allow silent in-place overwrite when this target exclusively owns
    // the base skin; if another monitor shares it, prompt for confirmation.
    var baseId = targetBaseId(targetScreen)
    var inPlaceId = (baseId && !isSkinShared(baseId, targetScreen)) ? baseId : ""
    var target = SkinParser.resolveSaveTarget(cleanName, userSkins, inPlaceId, builtinIdTaken, !!forceOverwrite)
    if (target.needsConfirm) {
      var conflictExisting = findSkinById(target.slug)
      var conflictDest = (conflictExisting && conflictExisting.path && SkinParser.isSafeSkinPath(conflictExisting.path, [userSkinsDir]))
        ? conflictExisting.path : skinPath(target.slug)
      var conflictHash = SkinParser.sanitizeMd5(store.hashForPath(conflictDest)) || "missing"
      return { ok: false, needsConfirm: true, slug: target.slug, conflictName: target.conflictName, confirmHash: conflictHash, confirmDest: conflictDest }
    }
    var slug = target.slug
    var existing = target.overwrite ? findSkinById(slug) : null
    var dest = (existing && existing.path && SkinParser.isSafeSkinPath(existing.path, [userSkinsDir])) ? existing.path : skinPath(slug)
    if (!SkinParser.isSafeSkinPath(dest, [userSkinsDir])) {
      engine.notice("status.saveFailed", slug, true)
      return { ok: false, needsConfirm: false, slug: slug, conflictName: "" }
    }
    var toSave = SkinParser.normalizeSkin(sourceSkin, slug, "user")
    toSave.id = slug
    toSave.name = cleanName
    toSave.source = "user"
    toSave.path = dest
    var capturedToken = _tokenFor(targetScreen)
    var expectHash = ""
    // A skin from the legacy folder is saved into the new one: there is no
    // file there to compare against, only one that must not appear meanwhile.
    var movingFromLegacy = !!(existing && existing.path && existing.path !== dest)
    if (target.overwrite && !forceOverwrite && movingFromLegacy) {
      expectHash = "missing"
    } else if (target.overwrite && !forceOverwrite) {
      if (hasDraftFor(targetScreen)) {
        expectHash = _draftBaseHashFor(targetScreen)
        if (!expectHash) {
          return { ok: false, needsConfirm: true, slug: target.slug, conflictName: cleanName,
                   confirmHash: SkinParser.sanitizeMd5(store.hashForPath(dest)) || "missing", confirmDest: dest }
        }
      } else {
        expectHash = SkinParser.sanitizeMd5(store.hashForPath(dest))
        if (!expectHash) {
          return { ok: false, needsConfirm: true, slug: target.slug, conflictName: cleanName,
                   confirmHash: "missing", confirmDest: dest }
        }
      }
    } else if (target.overwrite) {
      // A confirmed overwrite replaces ONLY the exact destination and version
      // the user was warned about, never whatever a later watcher scan read.
      var pinned = (confirmedHash === "missing") ? "missing" : SkinParser.sanitizeMd5(confirmedHash)
      var destMismatch = confirmedDest !== undefined && confirmedDest !== null && String(confirmedDest) !== "" && String(confirmedDest) !== dest
      if (!pinned || destMismatch) {
        return { ok: false, needsConfirm: true, slug: target.slug, conflictName: cleanName,
                 confirmHash: SkinParser.sanitizeMd5(store.hashForPath(dest)) || "missing", confirmDest: dest }
      }
      expectHash = pinned
    }

    engine._saveRequestSeq = (engine._saveRequestSeq || 0) + 1
    var reqSeq = engine._saveRequestSeq
    if (!engine._latestSaveSeqByTarget || typeof engine._latestSaveSeqByTarget !== "object") engine._latestSaveSeqByTarget = {}
    engine._latestSaveSeqByTarget[targetScreen] = reqSeq

    store.writeFile(dest, SkinParser.serializeToml(toSave), function(ok, code) {
      if (!ok) {
        if (code === 3) {
          store.rescan()
          store.readFileHash(dest, function(diskHash) {
            if (engine._latestSaveSeqByTarget && engine._latestSaveSeqByTarget[targetScreen] !== reqSeq) return
            if (engine._tokenFor(targetScreen) !== capturedToken) return
            var armedHash = (diskHash === "missing") ? "missing" : SkinParser.sanitizeMd5(diskHash)
            if (armedHash) engine.saveOverwriteArmed(String(rawName || ""), targetScreen, armedHash, dest)
            engine.notice("status.saveChangedExternally", cleanName, true)
          })
        } else {
          if (code === 5) store.rescan()
          engine.notice(code === 2 ? "status.saveExists" : "status.saveFailed", slug, true)
        }
        return
      }
      // Another display that wears this skin changes with it.
      var worn = engine._look().targets
      for (var other in worn) {
        if (other !== targetScreen && worn[other].id === slug && worn[other].saved) engine._remember()
      }
      engine.replaceUserSkin(slug, toSave)
      engine._rememberSavedSlug(slug)
      // Undo still goes back to what this file held before.
      var writtenHash = SkinParser.sanitizeMd5(store.hashForPath(dest))
      engine._updateLooks(slug, function(t) {
        var draft = t.draft || (t.saved ? SkinParser.normalizeSkin(t.saved, slug, "custom") : null)
        return { id: slug, draft: draft, base: t.draft && !t.base ? "" : writtenHash, saved: null }
      })
      // Only clear the target's draft and bind the new skin if the user hasn't
      // edited or switched that target while the write was in flight.
      if (engine._tokenFor(targetScreen) !== capturedToken) {
        if (engine.hasDraftFor(targetScreen) && engine.targetBaseId(targetScreen) === slug) {
          engine._setDraftBaseHash(targetScreen, store.hashForPath(dest))
          persistDebounce.restart()
        }
        engine.revision++
        engine.notice("status.savedKeptDraft", slug, false)
        return
      }
      engine.clearPreview()
      if (engine.standard) engine._remember()
      engine.standard = false
      engine._setDraftBaseHash(targetScreen, "")
      if (targetScreen) {
        var mons = {}
        for (var k in engine.monitorSkins) mons[k] = engine.monitorSkins[k]
        mons[targetScreen] = slug
        engine.monitorSkins = mons
        engine._setMonitorDraft(targetScreen, null)
      } else {
        engine.activeSkinId = slug
        engine.hasCustomDraft = false
        engine.customSkin = toSave
        if (engine.themeSkin) engine.followTheme = false
      }
      engine.revision++
      engine.persistState()
      engine.notice("status.saved", slug, false)
    }, { noClobber: !target.overwrite, expect: expectHash })
    return { ok: true, needsConfirm: false, slug: slug, conflictName: "" }
  }

  function renameUserSkin(id, rawName) {
    var skin = null
    for (var i = 0; i < userSkins.length; i++) if (userSkins[i].id === id) skin = userSkins[i]
    var cleanName = SkinParser.sanitizeLabel(rawName, 40)
    if (!skin || !cleanName || cleanName === skin.name) return ""
    clearPreview()
    var slug = slugForName(cleanName, id, true)
    var oldPath = skin.path || skinPath(id)
    var renamed = SkinParser.normalizeSkin(skin, slug, "user")
    renamed.id = slug
    renamed.name = cleanName
    renamed.source = "user"
    renamed.path = skinPath(slug)
    var sameFile = oldPath === renamed.path
    var removeOld = (!sameFile && SkinParser.isSafeSkinPath(oldPath, [engine.userSkinsDir, engine.legacySkinsDir])) ? oldPath : ""
    var oldHash = SkinParser.sanitizeMd5(store.hashForPath(oldPath))
    if (!oldHash) {
      store.rescan()
      engine.notice("status.renameChangedExternally", skin.name, true)
      return ""
    }
    var legacySibling = removeOld ? store.legacySiblingPath(removeOld) : ""
    var legacySiblingHash = legacySibling ? SkinParser.sanitizeMd5(store.hashForPath(legacySibling)) : ""

    // Write and byte-verify the replacement file on disk and confirm oldPath
    // still matches its scanned hash before updating Studio state.
    store.writeFile(renamed.path, SkinParser.serializeToml(renamed), function(ok, code) {
      if (!ok) {
        if (code === 3) {
          store.rescan()
          engine.notice("status.renameChangedExternally", skin.name, true)
        } else if (code === 4) {
          store.rescan()
          engine.notice("status.renamePartial", cleanName, true)
        } else {
          if (code === 5) store.rescan()
          engine.notice(code === 2 ? "status.saveExists" : "status.saveFailed", slug, true)
        }
        return
      }
      engine.replaceUserSkin(id, renamed)
      engine._forgetSavedSlug(id)
      engine._rememberSavedSlug(slug)
      // A draft that started from the old file now starts from the renamed
      // one, unless the old file had already changed under it.
      var newHash = store.hashForPath(renamed.path)
      function carryBase(screen) {
        var had = engine._draftBaseHashFor(screen)
        if (had) engine._setDraftBaseHash(screen, had === oldHash ? newHash : "")
      }
      engine._updateLooks(id, function(t) {
        return { id: slug, draft: t.draft, base: t.base === oldHash ? newHash : "", saved: t.saved ? renamed : null }
      })
      if (engine.activeSkinId === id && engine.hasCustomDraft) carryBase("")
      for (var ds in engine.monitorSkins) {
        if (engine.monitorSkins[ds] === id && engine.hasDraftFor(ds)) carryBase(ds)
      }
      if (engine.activeSkinId === id) {
        engine.activeSkinId = slug
        if (!engine.hasCustomDraft) engine.customSkin = renamed
      }
      var mons = {}
      for (var screen in engine.monitorSkins) {
        mons[screen] = engine.monitorSkins[screen] === id ? slug : engine.monitorSkins[screen]
      }
      engine.monitorSkins = mons
      engine.revision++
      engine.persistState()
      engine.skinRenamed(id, slug)
      engine.notice("status.renamed", cleanName, false)
      if (removeOld && legacySiblingHash) {
        if (legacySiblingHash === oldHash) {
          store.removeLegacySibling(removeOld, function() { engine.notice("status.legacyCopyKept", skin.name, true) }, legacySiblingHash)
        } else {
          engine.notice("status.legacyCopyKept", skin.name, true)
        }
      }
    }, { noClobber: !sameFile, expect: sameFile ? oldHash : "", removeAfter: removeOld, expectOld: removeOld ? oldHash : "" })
    return slug
  }

  function deleteSnapshotFor(id) {
    var victim = null
    for (var i = 0; i < userSkins.length; i++) {
      if (userSkins[i].id === id) victim = userSkins[i]
    }
    if (!victim) return null
    var victimPath = victim.path || skinPath(id)
    var hash = SkinParser.sanitizeMd5(store.hashForPath(victimPath))
    var legacyPath = store.legacySiblingPath(victimPath)
    var legacyHash = legacyPath ? SkinParser.sanitizeMd5(store.hashForPath(legacyPath)) : ""
    return { id: id, path: victimPath, hash: hash, legacyPath: legacyPath, legacyHash: legacyHash }
  }

  function deleteUserSkin(id, snapshot) {
    var victim = null
    for (var i = 0; i < userSkins.length; i++) {
      if (userSkins[i].id === id) victim = userSkins[i]
    }
    if (!victim) return
    clearPreview()
    var victimPath = victim.path || skinPath(id)
    var victimHash = SkinParser.sanitizeMd5(store.hashForPath(victimPath))
    var pinnedHashes = null
    var pinnedLegacyHash = undefined
    if (snapshot && typeof snapshot === "object") {
      var snapHash = SkinParser.sanitizeMd5(snapshot.hash)
      if (snapshot.id !== id || snapshot.path !== victimPath || !snapHash) {
        store.rescan()
        engine.notice("status.deleteChangedExternally", victim.name, true)
        return
      }
      victimHash = snapHash
      pinnedHashes = {}
      pinnedHashes[victimPath] = snapHash
      pinnedLegacyHash = snapshot.legacyPath ? SkinParser.sanitizeMd5(snapshot.legacyHash) : ""
    } else {
      var curLegacy = store.legacySiblingPath(victimPath)
      pinnedLegacyHash = curLegacy ? SkinParser.sanitizeMd5(store.hashForPath(curLegacy)) : ""
    }

    // Only remove from state and report success after confirmed file removal.
    store.removeSkinFiles([victimPath], function(ok, code) {
      if (!ok) {
        store.rescan()
        engine.notice(code === 3 ? "status.deleteChangedExternally" : "status.deleteFailed", victim.name, true)
        return
      }
      var kept = []
      for (var j = 0; j < engine.userSkins.length; j++) {
        if (engine.userSkins[j].id !== id) kept.push(engine.userSkins[j])
      }
      // The bar doesn't change under you: a deleted skin that's on stays on as
      // an unsaved draft until something else is picked.
      if (engine.activeSkinId === id && !engine.hasCustomDraft && !engine.usingThemeSkin) {
        engine.customSkin = SkinParser.normalizeSkin(victim, id, "custom")
        engine.hasCustomDraft = true
        engine._setDraftBaseHash("", "")
      }
      engine.userSkins = kept
      engine._forgetSavedSlug(id)
      var mons = {}
      for (var screen in engine.monitorSkins) {
        if (engine.monitorSkins[screen] !== id) {
          mons[screen] = engine.monitorSkins[screen]
          continue
        }
        if (!engine.monitorDraftFor(screen)) engine._setMonitorDraft(screen, SkinParser.normalizeSkin(victim, id, "custom"))
        engine._setDraftBaseHash(screen, "")
      }
      engine.monitorSkins = mons
      engine.revision++
      engine.persistState()
      engine.notice("status.deleted", victim.name, false)
      if (pinnedLegacyHash) {
        if (pinnedLegacyHash === victimHash) {
          store.removeLegacySibling(victimPath, function() { engine.notice("status.legacyCopyKept", victim.name, true) }, pinnedLegacyHash)
        } else {
          engine.notice("status.legacyCopyKept", victim.name, true)
        }
      }
    }, pinnedHashes)
  }

  // ---- Clipboard -----------------------------------------------------------

  function exportToml(screenName) {
    return SkinParser.serializeToml(committedSkinFor(screenName), { compact: true })
  }

  function exportActiveToml() {
    return exportToml("")
  }

  // The TOML goes to wl-copy over stdin, never as an argument.
  function copyToml(screenName) {
    if (standardFor(screenName)) {
      engine.notice("status.copyStandard", "", true)
      return false
    }
    store.runJob(["wl-copy"], exportToml(screenName), function(code) {
      if (code === 0) engine.notice("status.copied", "", false)
      else engine.notice("status.copyFailed", "", true)
    })
    return true
  }

  function copyActiveToml() {
    copyToml("")
  }

  property string _pasteTarget: ""
  property string _pasteToken: ""

  function importFromClipboard(screenName) {
    if (pasteProc.running) return
    _pasteTarget = normalizeTarget(screenName)
    _pasteToken = _tokenFor(_pasteTarget)
    _pasteText = ""
    _pasteStreamDone = false
    _pasteProcDone = false
    _pasteExitCode = 0
    pasteProc.running = true
  }

  function importText(text, screenName) {
    var target = normalizeTarget(screenName)
    var raw = String(text || "")
    if (raw.length > 32768) {
      notice("status.importTooLarge", "", true)
      return false
    }
    var res = SkinParser.inspectToml(raw, "imported", "custom", function(id) { return engine.findSkinById(id) })
    if (res.errors && res.errors.length > 0) {
      notice("status.importError", res.errors[0].message, true)
      return false
    }
    // A paste has to change the look: a name or description alone is not a skin.
    if (!res.skin || !(res.styleCount > 0)) {
      if (res.newerFormat && res.skippedKeys && res.skippedKeys.length > 0) {
        notice("status.importUnsupported", res.skippedSummary, true)
      } else {
        notice("status.importFailed", "", true)
      }
      return false
    }
    var skin = res.skin
    clearPreview()
    _remember()
    _bumpToken(target)
    standard = false
    if (target) {
      _setMonitorDraft(target, skin)
    } else {
      customSkin = skin
      hasCustomDraft = true
    }
    _setDraftBaseHash(target, "")
    revision++
    persistState()
    if (res.newerFormat) {
      var skipped = res.skippedSummary
      var fmtNote = (res.skippedKeys && res.skippedKeys.length > 0)
        ? strings.t("status.skippedNote").replace("%1", function() { return skipped })
        : strings.t("status.newerFormatNote")
      notice("status.importedAdjusted", skin.name + " (" + fmtNote + ")", false)
    } else if (res.adjustments && res.adjustments.length > 0) {
      notice("status.importedAdjusted", skin.name + " (" + res.adjustments[0].message + ")", false)
    } else {
      notice("status.imported", skin.name, false)
    }
    return true
  }

  // ---- Settings: shell.json `bar.barcraft` ---------------------------------

  readonly property var configBlock: barConfig && typeof barConfig === "object"
    && barConfig.barcraft && typeof barConfig.barcraft === "object" ? barConfig.barcraft : null
  property string _lastConfigJson: ""
  // bar.barcraft exactly as saved last, or "" once shell.json came with another.
  property string _savedJson: ""
  property bool migrated: false

  onConfigBlockChanged: if (stateLoaded) Qt.callLater(engine.applyConfigBlock)
  // One save can change the look and name another bar. By then the engine is on
  // its way out.
  property bool _gone: false
  Component.onDestruction: _gone = true

  function stateJson() {
    return JSON.stringify(SkinParser.stateToJson(
      activeSkinId, followTheme, hasCustomDraft ? customSkin : null,
      prefs, monitorSkins, standard, monitorDrafts,
      {
        studioButtonPlaced: studioButtonPlaced,
        preBlurBackground: preBlurBackground,
        presetsVersion: presetsVersion,
        draftBaseHash: hasCustomDraft ? draftBaseHash : "",
        monitorDraftBaseHashes: monitorDraftBaseHashes
      }))
  }

  function _studioButtonChanged(result) {
    return result === "restored" || result === "flagged"
  }

  function persistState() {
    persistDebounce.stop()
    if (!stateLoaded) {
      persistDebounce.restart()
      return false
    }
    if (!isPrimary || !shellApi || typeof shellApi.mutateShellConfig !== "function") return false
    if (_backgroundPending) return false
    // A blurred skin is never saved without the background to return to, and
    // the user's own Glassy never with one.
    if (settled && !_glassyBack && _wantsGlassy() && currentOmarchyBackground() !== "glassy") preBlurBackground = currentOmarchyBackground()
    var json = stateJson()
    if (json === _lastConfigJson) return true
    var ok = shellApi.mutateShellConfig(function(config) {
      if (!config.bar || typeof config.bar !== "object") config.bar = {}
      config.bar.barcraft = JSON.parse(json)
    })
    if (ok === false) return false
    _lastConfigJson = json
    _savedJson = json
    return true
  }

  // Disambiguated user files (draft/standard from 0.6, or any saved file whose
  // filename slug now matches a newly added built-in preset) load as "<id>-saved".
  // Reserved action ids always migrate; built-in id collisions migrate once per
  // presetsVersion bump, and only for the built-ins it added, so whoever chose a
  // built-in is never moved. Before version 2 a saved skin won over a built-in.
  property var _renamedSkinIds: ({})
  property bool _initialScanDone: false
  function _migrateRenamedIds() {
    var map = _renamedSkinIds || {}
    if (!stateLoaded) return
    var migrateAll = _initialScanDone && presetsVersion < SkinParser.PRESETS_VERSION
    function moved(id) {
      var key = String(id || "")
      if (key === "theme" || key === "theme-skin") return ""
      var isNew = migrateAll && (presetsVersion < 2 || SkinParser.PRESET_SINCE[key] > presetsVersion)
      if (!isNew && key !== "draft" && key !== "standard") return ""
      return Object.prototype.hasOwnProperty.call(map, key) ? String(map[key]) : ""
    }
    var changed = false
    var nextActive = moved(activeSkinId)
    if (nextActive) {
      activeSkinId = nextActive
      changed = true
    }
    var mons = {}
    for (var screen in monitorSkins) {
      var to = moved(monitorSkins[screen])
      mons[screen] = to || monitorSkins[screen]
      if (to) changed = true
    }
    if (migrateAll && hasCustomDraft && customSkin && customSkin.id) {
      var nextDraftId = moved(customSkin.id)
      if (nextDraftId) {
        var nextCustom = SkinParser.copySkin(customSkin)
        nextCustom.id = nextDraftId
        customSkin = nextCustom
        changed = true
      }
    }
    if (migrateAll && monitorDrafts) {
      var nextMDrafts = {}
      var mdChanged = false
      for (var ds in monitorDrafts) {
        var md = monitorDrafts[ds]
        var nextMdId = md && md.id ? moved(md.id) : ""
        if (nextMdId) {
          var copyMd = SkinParser.copySkin(md)
          copyMd.id = nextMdId
          nextMDrafts[ds] = copyMd
          mdChanged = true
        } else {
          nextMDrafts[ds] = md
        }
      }
      if (mdChanged) {
        monitorDrafts = nextMDrafts
        changed = true
      }
    }
    if (migrateAll) {
      presetsVersion = SkinParser.PRESETS_VERSION
      changed = true
    }
    if (!changed) return
    monitorSkins = mons
    revision++
    persistState()
  }

  function applyState(st) {
    _tokenEpoch++
    _undoLooks = []
    _redoLooks = []
    _lastEdit = ""
    _glassyBack = false
    activeSkinId = st.activeSkinId
    followTheme = st.followTheme
    standard = !!st.standard
    studioButtonPlaced = !!st.studioButtonPlaced
    preBlurBackground = st.preBlurBackground || ""
    presetsVersion = st.presetsVersion || 1
    prefs = st.prefs
    monitorSkins = st.monitors || ({})
    monitorDrafts = st.monitorDrafts || ({})
    monitorDraftBaseHashes = st.monitorDraftBaseHashes || ({})
    if (st.draft) {
      customSkin = st.draft
      hasCustomDraft = true
      draftBaseHash = st.draftBaseHash || ""
    } else {
      hasCustomDraft = false
      draftBaseHash = ""
    }
    revision++
  }

  function applyConfigBlock() {
    var block = _gone ? null : configBlock
    if (!block) return
    var st = null
    try {
      st = SkinParser.stateFromJson(block, function(id) { return engine.findSkinById(id) })
    } catch (e) {
      console.warn("Barcraft: ignoring malformed bar.barcraft config block: " + e)
      return
    }
    var json = JSON.stringify(SkinParser.stateToJson(
      st.activeSkinId, st.followTheme, st.draft, st.prefs, st.monitors, st.standard, st.monitorDrafts,
      {
        studioButtonPlaced: st.studioButtonPlaced,
        preBlurBackground: st.preBlurBackground,
        presetsVersion: st.presetsVersion,
        draftBaseHash: st.draftBaseHash,
        monitorDraftBaseHashes: st.monitorDraftBaseHashes
      }))
    if (json === _lastConfigJson) return
    _lastConfigJson = json
    _savedJson = ""
    applyState(st)
    if (settled) Qt.callLater(engine.syncIntegration)
  }

  // Barcraft 0.2 kept its state in ~/.config/omarchy/barcraft.toml. Moved
  // into shell.json once; the old file is kept as barcraft.toml.migrated.
  function applyLegacyText(raw) {
    var st = SkinParser.parseStateToml(raw)
    st.draft = SkinParser.parseToml(raw, st.activeSkinId, "custom", function(id) { return engine.findSkinById(id) })
    applyState(st)
  }

  property bool _pendingLegacyArchive: false
  property int _legacyArchiveTries: 0
  // What moves once shell.json holds the state: barcraft.toml to .migrated
  // after a migration, or .migrated to .migrated.restored after recovering
  // from it, so the recovery runs once and a later reset of bar.barcraft
  // (omarchy bar defaults) doesn't bring 0.2's settings back each time.
  property var _legacyArchiveMove: []

  function _startLegacyArchive(from, to) {
    _legacyArchiveMove = [from, to]
    _pendingLegacyArchive = true
    _legacyArchiveTries = 0
    _verifyAndArchiveLegacy()
  }

  function _verifyAndArchiveLegacy() {
    if (!_pendingLegacyArchive || !isPrimary) return
    if (!store || typeof store.readTextFile !== "function") {
      _pendingLegacyArchive = false
      return
    }
    store.readTextFile(userShellJsonPath, function(status, text) {
      if (!engine._pendingLegacyArchive) return
      if (status === "ok" && SkinParser.shellJsonHasBarcraftState(text)) {
        engine._pendingLegacyArchive = false
        engine.migrated = true
        var move = engine._legacyArchiveMove && engine._legacyArchiveMove.length === 2
          ? engine._legacyArchiveMove : [engine.legacyStatePath, engine.legacyStatePath + ".migrated"]
        // Numbered backup instead of -n: a target left from an earlier move
        // must not make this one a silent no-op (the source would then be
        // migrated or recovered again on every reset).
        engine.runCommand(["mv", "--backup=numbered", "-T", "--", move[0], move[1]])
        return
      }
      if (engine._legacyArchiveTries < 6) {
        engine._legacyArchiveTries++
        legacyArchiveTimer.restart()
        return
      }
      engine._pendingLegacyArchive = false
    })
  }

  function loadState() {
    if (stateLoaded) return
    if (SkinParser.hasPersistedState(configBlock)) {
      applyConfigBlock()
      if (isPrimary && !studioButtonPlaced && typeof ensureStudioButtonFn === "function") {
        if (_studioButtonChanged(ensureStudioButtonFn(false))) {
          studioButtonPlaced = true
          _lastConfigJson = stateJson()
        }
      }
      stateLoaded = true
    } else {
      if (isPrimary && legacyStateView.path && (!legacyStateView.settled || !legacyMigratedView.settled) && _legacyWaits++ < 25) {
        loadTimer.restart()
        return
      }
      var alreadyPlaced = !!(configBlock && configBlock.studioButtonPlaced === true)
      var activeLegacyText = isPrimary && legacyStateView.loaded ? String(legacyStateView.text() || "") : ""
      var migratedFallbackText = isPrimary && legacyMigratedView.loaded ? String(legacyMigratedView.text() || "") : ""
      var hasActiveLegacy = !!activeLegacyText.trim()
      var hasFallbackLegacy = !hasActiveLegacy && !!migratedFallbackText.trim()
      var hasLegacy = hasActiveLegacy || hasFallbackLegacy
      if (hasLegacy) {
        applyLegacyText(hasActiveLegacy ? activeLegacyText : migratedFallbackText)
      }
      if (alreadyPlaced) studioButtonPlaced = true
      if (isPrimary && !studioButtonPlaced && typeof ensureStudioButtonFn === "function") {
        if (_studioButtonChanged(ensureStudioButtonFn(false))) {
          studioButtonPlaced = true
          if (!hasLegacy) _lastConfigJson = stateJson()
        }
      }
      stateLoaded = true
      if (hasLegacy) {
        var persisted = persistState()
        if (persisted) {
          if (hasActiveLegacy) _startLegacyArchive(legacyStatePath, legacyStatePath + ".migrated")
          else _startLegacyArchive(legacyStatePath + ".migrated", legacyStatePath + ".migrated.restored")
        }
      }
    }
    _migrateRenamedIds()
    _rescanIfPinnedMissing()
    var waiting = _waitingChanges
    _waitingChanges = []
    for (var i = 0; i < waiting.length; i++) waiting[i]()
    settleTimer.restart()
  }

  // A skin picked in the first moments of a new bar waits for the saved
  // settings, which would replace it.
  property var _waitingChanges: []

  function whenLoaded(change) {
    if (stateLoaded) change()
    else _waitingChanges = _waitingChanges.concat([change])
  }

  Timer {
    id: legacyArchiveTimer
    interval: 250
    repeat: false
    onTriggered: engine._verifyAndArchiveLegacy()
  }

  FileView {
    id: legacyStateView
    property bool loaded: false
    property bool settled: false
    path: engine.isPrimary ? engine.legacyStatePath : ""
    printErrors: false
    watchChanges: false
    onLoaded: { loaded = true; settled = true }
    onLoadFailed: settled = true
  }

  FileView {
    id: legacyMigratedView
    property bool loaded: false
    property bool settled: false
    path: engine.isPrimary ? (engine.legacyStatePath + ".migrated") : ""
    printErrors: false
    watchChanges: false
    onLoaded: { loaded = true; settled = true }
    onLoadFailed: settled = true
  }

  Timer {
    id: loadTimer
    interval: 400
    repeat: false
    onTriggered: engine.loadState()
  }

  // Commands run one after another, never cancelling the one before.
  property var _commandQueue: []
  property var _currentCommandDone: null

  // Launches GUI apps / URLs using Omarchy's scrubbed child environment when
  // available so shell-only overrides (MALLOC_CONF, QT_QPA_PLATFORMTHEME)
  // never leak into launched apps.
  function launchApp(argv) {
    if (typeof Util !== "undefined" && typeof Util.execArgv === "function") {
      Util.execArgv(argv)
      return
    }
    runCommand(argv)
  }

  function runCommand(argv, onDone) {
    var next = _commandQueue.slice()
    // Coalesce identical consecutive fire-and-forget commands so bursts don't evict earlier ones.
    if (!onDone && next.length > 0 && !next[next.length - 1].onDone
        && JSON.stringify(next[next.length - 1].argv) === JSON.stringify(argv)) {
      if (!commandProc.running) _nextCommand()
      return
    }
    next.push({ argv: argv, onDone: onDone || null })
    // Keep pending restores ahead of disposable notifications. Even a queue
    // full of callbacks must release the state owned by a cancelled command.
    var dropped = null
    if (next.length > 32) {
      var index = next.findIndex(function(entry) { return !entry.onDone })
      dropped = next.splice(index < 0 ? 0 : index, 1)[0]
    }
    _commandQueue = next
    if (dropped && dropped.onDone) dropped.onDone(-1)
    if (!commandProc.running) _nextCommand()
  }

  function _nextCommand() {
    if (commandProc.running || _commandQueue.length === 0) return
    var entry = _commandQueue[0]
    _commandQueue = _commandQueue.slice(1)
    _currentCommandDone = entry.onDone || null
    commandProc.command = entry.argv
    commandProc.running = true
    commandWatchdog.restart()
  }

  Timer {
    id: commandWatchdog
    interval: 8000
    repeat: false
    onTriggered: {
      if (!commandProc.running) return
      console.warn("Barcraft: command timed out, stopping: " + JSON.stringify(commandProc.command))
      var cb = engine._currentCommandDone
      engine._currentCommandDone = null
      commandProc.running = false
      if (cb) cb(-1)
      Qt.callLater(engine._nextCommand)
    }
  }

  Process {
    id: commandProc
    onExited: function(code) {
      commandWatchdog.stop()
      var cb = engine._currentCommandDone
      engine._currentCommandDone = null
      if (cb) cb(code)
      Qt.callLater(engine._nextCommand)
    }
  }

  function rescanUserSkins() {
    store.rescan()
  }

  Timer {
    id: persistDebounce
    interval: 120
    repeat: false
    onTriggered: engine.persistState()
  }

  Timer {
    id: settleTimer
    interval: 1500
    repeat: false
    onTriggered: {
      engine.settled = true
      engine.syncBlur()
      engine.applyIconScale()
      engine.syncIntegration()
      if (engine.isPrimary && engine.restartNeeded) integrations.announceUpdate()
    }
  }

  FileView {
    id: themeColorsView
    path: Commons.Color.currentThemePath + "/colors.toml"
    watchChanges: true
    printErrors: false
    onLoaded: {
      var colors = SkinParser.themeColorMap(text())
      engine.themeColors = colors
      engine.themePalette = SkinParser.paletteFromMap(colors)
    }
    onLoadFailed: {
      engine.themePalette = []
      engine.themeColors = ({})
    }
    onFileChanged: reload()
  }

  Connections {
    target: Commons.Color
    function onShellValuesChanged() { themeColorsView.reload() }
  }

  // ---- Omarchy integration: menu entries, update hook, icon tokens, updates

  Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  readonly property real committedIconScale: standard ? 1 : (committedSkin ? Number(committedSkin.iconScale || 1) : 1)

  function disableUpdateCheckPref() {
    if (!prefs || !prefs.updateCheck) return
    var nextPrefs = {}
    for (var k in prefs) nextPrefs[k] = prefs[k]
    nextPrefs.updateCheck = false
    prefs = SkinParser.normalizePrefs(nextPrefs)
    persistDebounce.restart()
  }

  BarcraftIntegrations {
    id: integrations
    engine: engine
    store: store
    strings: strings
    isPrimary: engine.isPrimary
    settled: engine.settled
    pluginDir: engine.pluginDir
    installedVersion: engine.installedVersion
    runningVersion: engine.pluginVersion
    userShellJsonPath: engine.userShellJsonPath
    userShellTomlPath: engine.userShellTomlPath
    menuExtensionPath: engine.menuExtensionPath
    updateHookPath: engine.updateHookPath
    repositoryUrl: engine.repositoryUrl
    issuesUrl: engine.issuesUrl
    shareSkinsUrl: engine.shareSkinsUrl
    remoteManifestUrl: engine.remoteManifestUrl
    committedIconScale: engine.committedIconScale
    onNotice: function(key, arg, isError) { engine.notice(key, arg, isError) }
  }

  function syncIntegration() { integrations.syncAll() }
  function syncMenu() { integrations.syncMenu() }
  function syncUpdateHook() { integrations.syncUpdateHook() }
  function applyIconScale() { integrations.applyIconScale() }
  function checkForUpdates() { integrations.checkForUpdates() }
  function requestPluginUpdate() { integrations.requestPluginUpdate() }
  function restartShell() { integrations.restartShell() }
  function openRepository() { integrations.openRepository() }
  function openIssues() { integrations.openIssues() }
  function openShareSkins() { integrations.openShareSkins() }

  // A plain-text health report: `omarchy-shell barcraft doctor`. The lines
  // about the bar's widgets come from the bar.
  function doctor(widgetLines) {
    var layout = barConfig && barConfig.layout ? barConfig.layout : {}
    var placed = false
    for (var section in layout) {
      var list = layout[section] || []
      for (var i = 0; i < list.length; i++) {
        var entry = list[i]
        var id = entry && typeof entry === "object" ? entry.id : entry
        if (id === "thepixelgardener.barcraft") placed = true
      }
    }
    var mons = []
    var seenScreens = {}
    for (var screen in monitorSkins) {
      seenScreens[screen] = true
      var tag = monitorSkins[screen]
      if (monitorDraftFor(screen)) tag += " (edited)"
      else if (!monitorSkinFor(screen)) tag += " (unavailable, using main)"
      mons.push(screen + "=" + tag)
    }
    for (var dScreen in monitorDrafts) {
      if (!seenScreens[dScreen]) mons.push(dScreen + "=draft(" + monitorDrafts[dScreen].name + ")")
    }
    var bgLabel = currentOmarchyBackground()
    var lines = [
      "Barcraft " + pluginVersion + " is the active bar"
        + (restartNeeded ? "; " + installedVersion + " is installed and takes over when the shell restarts (omarchy restart shell)" : ""),
      "Studio widget on the bar: " + (placed ? "yes" : "no (omarchy-shell barcraft restoreButton)"),
      "Settings: shell.json bar.barcraft" + (configBlock ? "" : " (not written yet: still the defaults)") + (migrated ? ", moved from barcraft.toml" : ""),
      "Wearing: " + currentName() + " (" + currentId() + ")" + (standard ? ", Omarchy standard on" : ""),
      "Per-monitor skins: " + (mons.length ? mons.join(", ") : "none"),
      "Blur: skin " + (committedBlur ? "wants it" : "doesn't") + ", Omarchy background is " + (bgLabel === "none" ? "clear" : bgLabel),
      "Icon size: " + Math.round(committedIconScale * 100) + "%" + (Math.abs(committedIconScale - 1) > 0.001 ? " via [bar] tokens in ~/.config/omarchy/shell.toml" : ""),
      "Saved skins: " + userSkins.length + " in " + userSkinsDir
        + (truncatedSkinCount > 0
          ? " (" + (truncatedSkinCount >= 1000 ? "1000+" : truncatedSkinCount) + " more skipped; limit is " + SkinParser.MAX_SCANNED_SKINS + ")"
          : ""),
      "Omarchy menu entries: " + (prefs.omarchyMenu ? "on" : "off") + ", update check hook: " + (prefs.updateCheck ? "on" : "off"),
      "Plugin folder: " + pluginDir,
      "Omarchy bar base: scripts/sync-upstream.sh --check tells whether Omarchy's bar moved"
    ].concat(widgetLines || [])
    var diagLines = []
    if (themeSkinInspection) {
      for (var te = 0; te < themeSkinInspection.errors.length; te++) {
        diagLines.push("  theme [bar-skin]: " + themeSkinInspection.errors[te].message)
      }
      for (var ta = 0; ta < themeSkinInspection.adjustments.length; ta++) {
        diagLines.push("  theme [bar-skin]: " + themeSkinInspection.adjustments[ta].message)
      }
    }
    for (var d = 0; d < skinDiagnostics.length; d++) {
      var item = skinDiagnostics[d]
      for (var e = 0; e < item.errors.length; e++) {
        diagLines.push("  " + item.path + ": " + item.errors[e].message)
      }
      for (var a = 0; a < item.adjustments.length; a++) {
        diagLines.push("  " + item.path + ": " + item.adjustments[a].message)
      }
    }
    if (diagLines.length > 0) {
      lines.push("Skin diagnostics:")
      for (var dl = 0; dl < diagLines.length; dl++) lines.push(diagLines[dl])
    }
    return lines.join("\n")
  }

  // A paste into a Studio field (LineField asks rather than reading the
  // clipboard itself): one line of text, bounded in both bytes and time.
  property var _fieldPaste: null
  property string _fieldPasteText: ""
  property bool _fieldPasteStreamDone: false
  property bool _fieldPasteProcDone: false
  property int _fieldPasteExitCode: 0

  function pasteInto(field) {
    if (!field || !field.takesPaste || field.readOnly || fieldPasteProc.running) return
    _fieldPaste = { field: field, value: field.text, from: field.selectionStart, to: field.selectionEnd }
    _fieldPasteText = ""
    _fieldPasteStreamDone = false
    _fieldPasteProcDone = false
    _fieldPasteExitCode = 0
    fieldPasteProc.running = true
  }

  function _finishFieldPaste() {
    if (!_fieldPasteStreamDone || !_fieldPasteProcDone) return
    var request = _fieldPaste
    var text = _fieldPasteText
    var code = _fieldPasteExitCode
    _fieldPaste = null
    _fieldPasteText = ""
    _fieldPasteStreamDone = false
    _fieldPasteProcDone = false
    _fieldPasteExitCode = 0
    if (code !== 0) return
    var field = request ? request.field : null
    if (!field || !field.activeFocus || field.text !== request.value
        || field.selectionStart !== request.from || field.selectionEnd !== request.to) return
    field.insertPastedText(text)
  }

  Process {
    id: fieldPasteProc
    command: ["bash", "-c",
      "t=$(mktemp) || exit 1; trap 'rm -f -- \"$t\"' EXIT; " +
      "timeout -k 1 2 wl-paste --no-newline --type text 2>/dev/null | head -c 256 > \"$t\"; " +
      "ps=(\"${PIPESTATUS[@]}\"); " +
      "[ \"${ps[1]}\" -eq 0 ] || exit 1; " +
      "if [ \"$(wc -c < \"$t\")\" -lt 256 ] && [ \"${ps[0]}\" -ne 0 ]; then exit 4; fi; " +
      "cat -- \"$t\""]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        engine._fieldPasteText = text
        engine._fieldPasteStreamDone = true
        engine._finishFieldPaste()
      }
    }
    onExited: function(code) {
      engine._fieldPasteExitCode = code
      engine._fieldPasteProcDone = true
      engine._finishFieldPaste()
    }
  }

  // Clipboard text, bounded in time (with SIGKILL fallback) and checked in
  // exact UTF-8 bytes so multi-byte pastes cannot be silently truncated.
  property string _pasteText: ""
  property bool _pasteStreamDone: false
  property bool _pasteProcDone: false
  property int _pasteExitCode: 0

  function _finishPaste() {
    if (!_pasteStreamDone || !_pasteProcDone) return
    var code = _pasteExitCode
    var text = _pasteText
    var target = _pasteTarget
    var token = _pasteToken
    _pasteText = ""
    _pasteStreamDone = false
    _pasteProcDone = false
    _pasteExitCode = 0
    if (token !== _tokenFor(target)) return
    if (code === 3) {
      notice("status.importTooLarge", "", true)
      return
    }
    if (code !== 0) {
      notice("status.importFailed", "", true)
      return
    }
    importText(text, target)
  }

  Process {
    id: pasteProc
    command: ["bash", "-c",
      "t=$(mktemp) || exit 1; trap 'rm -f -- \"$t\"' EXIT; " +
      "timeout -k 1 2 wl-paste --no-newline --type text 2>/dev/null | head -c 32769 > \"$t\"; " +
      "ps=(\"${PIPESTATUS[@]}\"); " +
      "[ \"${ps[1]}\" -eq 0 ] || exit 1; " +
      "if [ \"$(wc -c < \"$t\")\" -gt 32768 ]; then exit 3; fi; " +
      "[ \"${ps[0]}\" -eq 0 ] || exit 4; " +
      "cat -- \"$t\""]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        engine._pasteText = text
        engine._pasteStreamDone = true
        engine._finishPaste()
      }
    }
    onExited: function(code) {
      engine._pasteExitCode = code
      engine._pasteProcDone = true
      engine._finishPaste()
    }
  }

  Component.onCompleted: {
    loadTimer.restart()
  }
}
