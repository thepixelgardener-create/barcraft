import QtQuick
import Quickshell
import Quickshell.Io
import "OmarchyFiles.js" as OmarchyFiles
import "UpdateNotice.js" as UpdateNotice

// Peripheral Omarchy integrations owned by SkinEngine:
// - Fenced Barcraft menu block in ~/.config/omarchy/extensions/omarchy-menu.jsonc
// - Opt-in post-update drift hook in ~/.config/omarchy/hooks/post-update.d/barcraft-sync
// - [bar] icon token overrides in ~/.config/omarchy/shell.toml
// - Explicit on-demand GitHub manifest update check + external links
// - The notification that an installed update waits for a shell restart
// - Taking all of that back out when another bar takes over, and putting back
//   shell.json when Omarchy's defaults replace it
Item {
  id: integrations

  visible: false
  width: 0
  height: 0

  required property var engine
  required property var store
  required property var strings

  property bool isPrimary: true
  property bool settled: false
  property string pluginDir: ""
  property string installedVersion: ""
  property string runningVersion: ""
  property string userShellJsonPath: ""
  property string userShellTomlPath: ""
  property string menuExtensionPath: ""
  property string updateHookPath: ""
  property string repositoryUrl: ""
  property string issuesUrl: ""
  property string shareSkinsUrl: ""
  property string remoteManifestUrl: ""
  property real committedIconScale: 1.0

  // "idle" | "checking" | "uptodate" | "available" | "ahead" | "error"
  property string updateState: "idle"
  property string remoteVersion: ""

  signal notice(string key, string arg, bool isError)

  function menuEntries() {
    var parent = "appearance.top-bar.barcraft"
    var pill = "󰍜"
    var check = function(id) { return "[[ $(omarchy-shell -q barcraft current) == " + OmarchyFiles.shellQuoteSingle(id) + " ]]" }
    var rows = [
      [parent, { icon: pill, label: "Barcraft", when: "omarchy-shell barcraft ping >/dev/null 2>&1" }],
      [parent + ".studio", { icon: "󰏘", label: strings.t("menu.studio"), action: "omarchy-shell shell toggle thepixelgardener.barcraft" }],
      [parent + ".standard", { icon: "󰍜", label: strings.t("label.standard"), checked: check("standard"), action: "omarchy-shell barcraft setSkin standard" }]
    ]
    if (engine.themeSkin) rows.push([parent + ".theme", { icon: "󰏘", label: strings.t("card.theme"), checked: check("theme"), action: "omarchy-shell barcraft setSkin theme" }])
    // Keep the Omarchy menu focused on Studio, Standard, Theme, and Essentials
    // so each row's `omarchy-shell -q barcraft current` check stays fast even
    // as the preset library grows; full gallery lives in Studio.
    var builtins = engine.essentialsSkins || []
    for (var i = 0; i < builtins.length; i++) {
      var b = builtins[i]
      if (!b || b.source !== "builtin" || b.group !== "essentials" || typeof b.id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(b.id)) continue
      rows.push([parent + "." + b.id, { icon: pill, label: b.name, checked: check(b.id), action: "omarchy-shell barcraft setSkin " + OmarchyFiles.shellQuoteSingle(b.id) }])
    }
    return rows
  }

  function updateHookScript() {
    return OmarchyFiles.updateHookScript(pluginDir, strings.t("hook.changed"), Qt.md5)
  }

  function legacyUpdateHookScripts() {
    return OmarchyFiles.legacyUpdateHookScripts(pluginDir)
  }

  property bool _menuSyncBusy: false
  property bool _menuSyncAgain: false
  property bool _hookSyncBusy: false
  property bool _hookSyncAgain: false
  property bool _iconSyncBusy: false
  property bool _iconSyncAgain: false

  function syncAll() {
    if (!isPrimary || !settled) return
    syncMenu()
    syncUpdateHook()
  }

  function syncMenu() {
    if (!isPrimary || !settled) return
    if (_menuSyncBusy) {
      _menuSyncAgain = true
      return
    }
    _menuSyncBusy = true
    _menuSyncAgain = false
    var want = !!(engine && engine.prefs && engine.prefs.omarchyMenu)

    var conflict = false
    var touched = false
    store.editSharedFile(menuExtensionPath, function(current) {
      if (!want && current.indexOf("barcraft:begin") < 0) return null
      touched = true
      var next = OmarchyFiles.menuEdit(current, want ? integrations.menuEntries() : null)
      conflict = next === null
      return next
    }, function(ok) {
      integrations._menuSyncBusy = false
      if (conflict || (!ok && (want || touched))) {
        console.warn("Barcraft: could not safely update " + integrations.menuExtensionPath)
        integrations.notice("status.menuConflict", "", true)
      }
      if (integrations._menuSyncAgain) Qt.callLater(integrations.syncMenu)
    })
  }

  function syncUpdateHook() {
    if (!isPrimary || !settled) return
    if (_hookSyncBusy) {
      _hookSyncAgain = true
      return
    }
    _hookSyncBusy = true
    _hookSyncAgain = false
    var want = !!(engine && engine.prefs && engine.prefs.updateCheck)

    function finish() {
      integrations._hookSyncBusy = false
      if (integrations._hookSyncAgain) Qt.callLater(integrations.syncUpdateHook)
    }

    store.readTextFile(updateHookPath, function(status, text) {
      if (status === "missing") {
        if (!want) {
          finish()
          return
        }
        store.writeFile(integrations.updateHookPath, integrations.updateHookScript(), function(ok) {
          if (!ok) integrations.notice("status.hookWriteFailed", "post-update.d/barcraft-sync", true)
          finish()
        }, { expect: "missing", chmodExec: true })
        return
      }

      var pristine = status === "ok"
        && OmarchyFiles.isPristineUpdateHook(text, Qt.md5, integrations.legacyUpdateHookScripts())
      if (pristine && !want) {
        store.removeFileIfUnchanged(integrations.updateHookPath, Qt.md5(text), function(ok) {
          if (!ok) integrations.notice("status.hookRemoveFailed", "post-update.d/barcraft-sync", true)
          finish()
        })
        return
      }
      if (pristine) {
        var desired = integrations.updateHookScript()
        if (text === desired) {
          finish()
          return
        }
        store.writeFile(integrations.updateHookPath, desired, function(ok) {
          if (!ok) integrations.notice("status.hookWriteFailed", "post-update.d/barcraft-sync", true)
          finish()
        }, { expect: Qt.md5(text) })
        return
      }
      if (!want) {
        finish()
        return
      }

      console.warn("Barcraft: keeping existing " + updateHookPath + " (not Barcraft's, or edited since)")
      if (engine && engine.prefs && engine.prefs.updateCheck) engine.disableUpdateCheckPref()
      integrations.notice("status.hookConflict", "post-update.d/barcraft-sync", true)
      finish()
    })
  }

  // The bar is going away. Which files hold lines of Barcraft's is read from
  // the files themselves, so one written before the last shell start counts too.
  Component.onDestruction: {
    if (!isPrimary) return
    var id = "thepixelgardener.barcraft"
    var shellJson = _readNow(userShellJsonPath)
    Quickshell.execDetached(OmarchyFiles.leaveCommand({
      path: userShellJsonPath,
      keep: OmarchyFiles.settingsToKeep(shellJson.exists ? shellJson.text : null, _lastShellJson, id)
    }, { id: id, folder: pluginDir }, engine.preBlurBackground, {
      icons: _readNow(userShellTomlPath),
      menu: _readNow(menuExtensionPath),
      hook: _readNow(updateHookPath)
    }, Qt.md5, legacyUpdateHookScripts()))
  }

  function _readNow(path) {
    leavingFile.path = path
    leavingFile.reload()
    var text = String(leavingFile.text() || "")
    return { path: path, text: text, exists: leavingFile.loaded }
  }

  // shell.json as it was when it last named Barcraft, as readSettings returns it.
  // By the time the bar goes, a program that saves the file in place may have
  // emptied it, and a link may point at another one.
  property var _lastShellJson: null

  FileView {
    id: shellJsonFile
    path: integrations.isPrimary ? integrations.userShellJsonPath : ""
    watchChanges: true
    printErrors: false
    onLoaded: shellJsonReader.running = true
    // Once it has settled: a change during a read would be missed.
    onFileChanged: shellJsonTimer.restart()
  }

  Process {
    id: shellJsonReader
    command: OmarchyFiles.readCommand(integrations.userShellJsonPath)
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var read = OmarchyFiles.readSettings(text, "thepixelgardener.barcraft")
        if (read) integrations._lastShellJson = read
      }
    }
  }

  Timer {
    id: shellJsonTimer
    interval: 200
    onTriggered: shellJsonFile.reload()
  }

  FileView {
    id: leavingFile
    preload: false
    blockAllReads: true
    watchChanges: false
    printErrors: false
  }

  onCommittedIconScaleChanged: if (isPrimary && settled) iconScaleDebounce.restart()

  Timer {
    id: iconScaleDebounce
    interval: 450
    repeat: false
    onTriggered: integrations.applyIconScale()
  }

  function applyIconScale() {
    if (!isPrimary || !settled) return
    if (_iconSyncBusy) {
      _iconSyncAgain = true
      return
    }
    _iconSyncBusy = true
    _iconSyncAgain = false
    var targetScale = committedIconScale
    var reset = Math.abs(targetScale - 1) < 0.001

    store.editSharedFile(userShellTomlPath, function(current) {
      if (reset && current.indexOf("# barcraft") < 0) return null
      return OmarchyFiles.applyBarIconOverrides(current, targetScale)
    }, function() {
      integrations._iconSyncBusy = false
      if (integrations._iconSyncAgain) Qt.callLater(integrations.applyIconScale)
    })
  }

  // ---- Explicit on-demand plugin update check ------------------------------

  property string _updatePayload: ""
  property bool _updateStreamDone: false
  property bool _updateProcDone: false
  property int _updateExitCode: -1
  property bool _updateTimedOut: false

  function checkForUpdates() {
    if (updateCheckProc.running) return
    updateState = "checking"
    remoteVersion = ""
    _updateTimedOut = false
    _updatePayload = ""
    _updateStreamDone = false
    _updateProcDone = false
    _updateExitCode = -1
    updateCheckProc.running = true
    updateCheckWatchdog.restart()
  }

  function _finishUpdateCheck() {
    if (_updateTimedOut || !_updateStreamDone || !_updateProcDone) return
    updateCheckWatchdog.stop()
    if (_updateExitCode !== 0) {
      updateState = "error"
      notice("status.updateCheckFailed", "", true)
      return
    }
    var remote = ""
    var cmp = null
    try {
      remote = OmarchyFiles.parseRemoteManifestVersion(_updatePayload, "thepixelgardener.barcraft")
      cmp = remote ? OmarchyFiles.compareSemver(remote, installedVersion) : null
    } catch (e) {
      remote = ""
      cmp = null
    }
    if (!remote || cmp === null) {
      updateState = "error"
      notice("status.updateCheckFailed", "", true)
      return
    }
    remoteVersion = remote
    if (cmp > 0) {
      updateState = "available"
      notice("status.updateAvailable", remote, false)
    } else if (cmp === 0) {
      updateState = "uptodate"
      notice("status.updateCurrent", installedVersion, false)
    } else {
      updateState = "ahead"
      notice("status.updateAhead", installedVersion, false)
    }
  }

  function requestPluginUpdate() {
    engine.launchApp(["omarchy-launch-floating-terminal-with-presentation", "omarchy plugin update thepixelgardener.barcraft"])
  }

  function announceUpdate() {
    if (!UpdateNotice.isNews(installedVersion)) return
    // Transient, or Omarchy would show it again after that very restart.
    engine.runCommand(["omarchy-notification-send", "--transient", "-t", "30000", "-g", "󰚰",
      strings.t("notify.updateInstalled").replace("%1", installedVersion),
      strings.t("notify.updateWaits").replace("%1", runningVersion),
      "--action", strings.t("action.restartShell"), "omarchy-restart-shell"])
  }

  function restartShell() {
    engine.launchApp(["omarchy-restart-shell"])
  }

  function openRepository() {
    engine.launchApp(["xdg-open", repositoryUrl])
  }

  function openIssues() {
    engine.launchApp(["xdg-open", issuesUrl])
  }

  function openShareSkins() {
    engine.launchApp(["xdg-open", shareSkinsUrl])
  }

  Timer {
    id: updateCheckWatchdog
    interval: 8000
    repeat: false
    onTriggered: {
      if (!updateCheckProc.running) return
      integrations._updateTimedOut = true
      updateCheckProc.running = false
      integrations.updateState = "error"
      integrations.notice("status.updateCheckFailed", "", true)
    }
  }

  Process {
    id: updateCheckProc
    command: ["bash", "-c",
      "set -o pipefail; curl -q -fsSL --proto =https --proto-redir =https --tlsv1.2 --connect-timeout 4 --max-redirs 3 --max-time 6 --max-filesize 16384 -- \"$1\" 2>/dev/null | head -c 16385",
      "bash", integrations.remoteManifestUrl]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        integrations._updatePayload = text
        integrations._updateStreamDone = true
        integrations._finishUpdateCheck()
      }
    }
    onExited: function(code) {
      integrations._updateExitCode = code
      integrations._updateProcDone = true
      integrations._finishUpdateCheck()
    }
  }
}
