import QtQuick
import QtQuick.Layouts
import Quickshell
import "SkinParser.js" as SkinParser
import "kit/Theme"
import "kit/Theme" as Kit
import "kit/Ui" as O

// Barcraft Studio, drawn with the Omarchy UI kit (kit/, github.com/omacom/
// omarchy-ui): the shell's own components as a library, so the Studio looks
// and behaves like Omarchy Control and follows the theme the same way.
//
// Tabs: Skins (pick, preview on hover or under the cursor, give a screen its
// own skin, manage saved skins), then Colors, Layout, Effects and Behavior,
// every skin field as a settings row, save and share below them.
//
// Keyboard: arrows or hjkl move the cursor, Left/Right adjust the row under
// it, Return or Space activates, 1-5 pick a tab, R renames and Delete removes
// a saved skin, Ctrl+Z takes back the last change (with Shift, brings it back),
// Esc closes, Tab moves to the next panel on the bar.
Column {
  id: root

  property var bar: null
  property var engine: null
  property string hostScreenName: ""
  property var strings: null
  // The card's room for this content, so the body scrolls rather than grows.
  property real maxHeight: Style.space(680)
  property bool panelOpen: true
  // Set by the widget to open on a tab (`omarchy-shell barcraft studio layout`).
  property string requestedTab: ""
  property int tabRequest: 0
  onTabRequestChanged: if (requestedTab !== "") setTab(requestedTab)
  Component.onCompleted: {
    if (requestedTab !== "") setTab(requestedTab)
    if (panelOpen) syncInitialScreenTarget()
  }
  // The key catcher, to hand the keyboard back to after editing text.
  property Item keyTarget: null

  property string activeTab: "presets"
  property bool artworkOnly: false
  // Hover previews must never become the base for the next artwork choice.
  readonly property var artworkBase: artworkOnly && engine && engine.revision >= 0
    ? engine.committedSkinFor(screenTarget) : null

  property string colorTarget: "surface"
  property string screenTarget: ""
  property string statusMessage: ""
  property bool statusError: false
  property string renamingId: ""
  property string confirmDeleteId: ""
  property var confirmDeleteSnapshot: null
  property string confirmOverwriteName: ""
  // The display, destination path, and exact on-disk hash an armed overwrite
  // confirmation belongs to: confirming on a different target, path, or after
  // another edit lands on disk must never force-overwrite.
  property string confirmOverwriteTarget: ""
  property string confirmOverwriteHash: ""
  property string confirmOverwriteDest: ""
  property string pendingPreview: ""

  SkinLook {
    id: targetLook
    skin: {
      if (!root.engine || root.engine.revision < 0) return null
      return root.engine.skinForScreen(root.screenTarget)
    }
    paletteMap: root.engine ? root.engine.themeColors : ({})
    barGlassy: !!root.engine && root.engine.ownBackground === "glassy"
    standard: root.engine ? root.engine.standardFor(root.screenTarget) : false
    vertical: root.engine ? root.engine.vertical : false
  }

  function sharedLabel(text) {
    return root.screenTarget !== "" ? root.tr("label.sharedSuffix", "%1 (shared)").arg(text) : text
  }

  property bool keyboardMode: false
  property var navItems: []
  property Item navCurrent: null
  property point lastPointer: Qt.point(-1, -1)

  readonly property bool textEditing: (draftControls.visible && nameField.activeFocus) || renamingId !== ""
  readonly property color fg: Kit.Color.popups.text
  readonly property color dimFg: Kit.Color.textDim
  readonly property var screenNames: {
    var out = []
    var list = Quickshell.screens
    for (var i = 0; i < list.length; i++) out.push(list[i].name)
    return out
  }
  function resetDisconnectedTarget() {
    // An empty list is a transient state while outputs reconfigure.
    if (screenNames.length === 0) return
    if (screenTarget !== "" && screenNames.indexOf(screenTarget) === -1) {
      screenTarget = ""
      confirmOverwriteName = ""
      confirmOverwriteTarget = ""
      confirmOverwriteHash = ""
      confirmOverwriteDest = ""
      pendingPreview = ""
      previewTimer.stop()
      if (engine) engine.clearPreview()
    }
  }
  function syncInitialScreenTarget() {
    resetDisconnectedTarget()
    // When opening on a monitor that wears its own override, land on that
    // monitor instead of Main skin so live previews and edits show on the
    // bar right above Studio.
    if (screenTarget === "" && engine && hostScreenName !== ""
        && screenNames.indexOf(hostScreenName) !== -1
        && engine.hasMonitorSkin(hostScreenName)) {
      screenTarget = hostScreenName
    }
  }
  onScreenNamesChanged: resetDisconnectedTarget()
  readonly property bool allScreensOverridden: {
    if (!root.engine || root.engine.revision < 0 || root.screenNames.length === 0) return false
    for (var i = 0; i < root.screenNames.length; i++) {
      if (!root.engine.hasMonitorSkin(root.screenNames[i])) return false
    }
    return true
  }
  readonly property var palette: engine ? engine.themeColors : ({})

  spacing: Style.spacing.md

  function tr(key, fallback) {
    return strings ? strings.t(key) : (fallback || key)
  }

  function num(value, decimals) {
    return Kit.I18n.formatNumber(value, decimals || 0)
  }

  function percent(value) {
    return num(Math.round(value * 100)) + "%"
  }

  // A built-in skin's description in the Omarchy language; saved skins keep
  // the words their author wrote.
  function skinDescription(skin) {
    if (!skin) return ""
    if (skin.source !== "builtin") return skin.description || ""
    var key = "skin." + skin.id
    var text = strings ? strings.t(key) : key
    return text && text !== key ? text : (skin.description || "")
  }

  // ---- Status line ---------------------------------------------------------

  Timer {
    id: statusTimer
    interval: 3200
    repeat: false
    onTriggered: root.statusMessage = ""
  }

  function showStatus(msg, isError) {
    statusMessage = msg
    statusError = !!isError
    statusTimer.restart()
  }

  function formatNotice(tpl, arg) {
    var text = String(tpl || "")
    if (text.indexOf("%1") === -1) return text
    var val = String(arg === undefined || arg === null ? "" : arg)
    return text.replace("%1", function() { return val })
  }

  Connections {
    target: root.engine
    function onNotice(key, arg, isError) {
      root.showStatus(root.formatNotice(root.tr(key), arg), isError)
    }
    function onSaveOverwriteArmed(name, target, expectedHash, expectedDest) {
      // Arm the confirmation only for the exact path and hash observed at warning
      // time and while Studio still edits the target that save came from.
      if (root.panelOpen && name !== "" && target === root.screenTarget && expectedHash !== "") {
        root.confirmOverwriteName = name
        root.confirmOverwriteTarget = target
        root.confirmOverwriteHash = expectedHash
        root.confirmOverwriteDest = String(expectedDest || "")
        overwriteTimer.restart()
        // Save emptied the field, and has to find the same name again.
        if (!nameField.text) nameField.text = name
      }
    }
    function onSkinRenamed(oldId, newId) {
      if (!newId) return
      root.restoreKey = "card:" + newId
      for (var i = 0; i < root.navItems.length; i++) {
        if (root.navItems[i].navKey === root.restoreKey) {
          root.navCurrent = root.navItems[i]
          root.restoreKey = ""
          break
        }
      }
    }
  }

  onPanelOpenChanged: {
    if (panelOpen) {
      syncInitialScreenTarget()
      return
    }
    artworkOnly = false
    keyboardMode = false
    if (nameField.activeFocus) nameField.focus = false
    renamingId = ""
    confirmDeleteId = ""
    confirmDeleteSnapshot = null
    confirmOverwriteName = ""
    confirmOverwriteTarget = ""
    confirmOverwriteHash = ""
    confirmOverwriteDest = ""
    pendingPreview = ""
    previewTimer.stop()
    if (engine) engine.clearPreview()
  }

  // ---- Preview -------------------------------------------------------------

  Timer {
    id: previewTimer
    interval: 160
    repeat: false
    onTriggered: {
      if (!root.engine) return
      if (root.panelOpen && root.pendingPreview !== "" && root.activeTab === "presets")
        root.engine.previewById(root.pendingPreview, root.screenTarget, root.artworkOnly)
      else root.engine.clearPreview()
    }
  }

  function hoverPreview(id, on) {
    if (on) pendingPreview = id
    else if (pendingPreview === id) pendingPreview = ""
    previewTimer.restart()
  }

  readonly property var tabs: ["presets", "colors", "geometry", "surface", "behavior"]
  readonly property bool hasUnsavedDraft: !!root.engine && root.engine.revision >= 0
    && root.engine.hasDraftFor(root.screenTarget)
  readonly property bool hasOtherMainDraft: root.screenTarget !== "" && !root.hasUnsavedDraft
    && !!root.engine && root.engine.revision >= 0 && root.engine.hasDraftFor("")
  readonly property bool canUndo: !!root.engine && root.engine.revision >= 0 && root.engine.canUndo()
  readonly property bool canRedo: !!root.engine && root.engine.revision >= 0 && root.engine.canRedo()
  readonly property var themeSkinErrors: root.engine && root.engine.themeSkinInspection
    && root.engine.themeSkinInspection.errors ? root.engine.themeSkinInspection.errors : []
  readonly property int themeSkinErrorCount: root.engine && root.engine.themeSkinInspection
    ? Math.max(themeSkinErrors.length, Number(root.engine.themeSkinInspection.errorCount) || 0) : 0

  function selectScreenTarget(target) {
    root.screenTarget = target
    root.confirmOverwriteName = ""
    root.confirmOverwriteTarget = ""
    root.confirmOverwriteHash = ""
    root.confirmOverwriteDest = ""
    root.pendingPreview = ""
    previewTimer.restart()
  }

  function setTab(tab) {
    // Keep the original IPC names and accept the visible English labels.
    if (tab === "skins") tab = "presets"
    if (tab === "layout") tab = "geometry"
    if (tab === "effects") tab = "surface"
    if (activeTab === tab || tabs.indexOf(tab) < 0) return
    if (textEditing) {
      renamingId = ""
      restoreKeys()
    }
    activeTab = tab
    navCurrent = tabRow
    restoreKey = ""
    pendingPreview = ""
    previewTimer.stop()
    if (engine) engine.clearPreview()
    body.flickable.contentY = 0
  }

  function stepTab(direction) {
    var i = tabs.indexOf(activeTab)
    setTab(tabs[(i + direction + tabs.length) % tabs.length])
  }

  // ---- Choosing and managing skins -------------------------------------------

  function setArtworkOnly(enabled) {
    if (artworkOnly === enabled) return
    pendingPreview = ""
    previewTimer.stop()
    if (engine) engine.clearPreview()
    confirmDeleteId = ""
    confirmDeleteSnapshot = null
    artworkOnly = enabled
    moveCursorTo("applyMode")
    body.flickable.contentY = 0
  }

  function pickSkin(id, isUser) {
    if (!engine) return
    stopPreview()
    if (artworkOnly) {
      if (artworkBase && artworkBase.art === id && !engine.standard) engine.clearPreview()
      else engine.updateField("art", id, screenTarget)
      return
    }
    if (!isUser && id === "standard") {
      engine.setStandard(!engine.standard)
      return
    }
    replaceSkin(function() {
      if (root.screenTarget === "") root.engine.selectSkin(id)
      else root.engine.selectForScreen(root.screenTarget, id)
    })
  }

  // Unsaved edits aren't lost when another skin takes their place. Says so.
  function replaceSkin(change) {
    var hadDraft = engine.hasDraftFor(screenTarget)
    change()
    if (hadDraft && !engine.hasDraftFor(screenTarget)) showStatus(tr("status.draftReplaced"), false)
  }

  function undo() {
    stopPreview()
    if (engine) engine.undo()
  }

  function redo() {
    stopPreview()
    if (engine) engine.redo()
  }

  function stopPreview() {
    pendingPreview = ""
    previewTimer.stop()
  }

  function chosenId() {
    if (!engine || engine.revision < 0) return ""
    if (artworkBase) return engine.standard ? "" : artworkBase.art
    return engine.chosenIdFor(screenTarget)
  }

  Timer {
    id: confirmTimer
    interval: 3000
    repeat: false
    onTriggered: {
      root.confirmDeleteId = ""
      root.confirmDeleteSnapshot = null
    }
  }

  function requestDelete(id, name) {
    if (!engine) return
    if (confirmDeleteId === id) {
      var snap = confirmDeleteSnapshot
      confirmDeleteId = ""
      confirmDeleteSnapshot = null
      engine.deleteUserSkin(id, snap)
      return
    }
    confirmDeleteId = id
    confirmDeleteSnapshot = typeof engine.deleteSnapshotFor === "function" ? engine.deleteSnapshotFor(id) : null
    confirmTimer.restart()
    showStatus(tr("status.confirmDelete").arg(name), true)
  }

  function startRename(id) {
    confirmDeleteId = ""
    confirmDeleteSnapshot = null
    renamingId = id
  }

  function finishRename(id, text, commit) {
    if (renamingId !== id) return
    renamingId = ""
    if (commit && engine) engine.renameUserSkin(id, text)
    restoreKeys()
  }

  Timer {
    id: overwriteTimer
    interval: 4000
    repeat: false
    onTriggered: {
      root.confirmOverwriteName = ""
      root.confirmOverwriteTarget = ""
      root.confirmOverwriteHash = ""
      root.confirmOverwriteDest = ""
    }
  }

  function saveSkin() {
    if (!engine) return
    var current = engine.committedSkinFor(screenTarget)
    var wanted = nameField.text || (current ? current.name : "")
    var confirmed = confirmOverwriteName !== "" && confirmOverwriteName === wanted
      && confirmOverwriteTarget === screenTarget && confirmOverwriteHash !== ""
    var expectedHash = confirmed ? confirmOverwriteHash : ""
    var expectedDest = confirmed ? confirmOverwriteDest : ""
    var res = engine.saveUserSkin(wanted, confirmed, screenTarget, expectedHash, expectedDest)
    if (res && res.needsConfirm) {
      confirmOverwriteName = wanted
      confirmOverwriteTarget = screenTarget
      confirmOverwriteHash = String(res.confirmHash || "")
      confirmOverwriteDest = String(res.confirmDest || "")
      overwriteTimer.restart()
      showStatus(formatNotice(tr("status.confirmOverwrite"), res.conflictName), true)
      return
    }
    confirmOverwriteName = ""
    confirmOverwriteTarget = ""
    confirmOverwriteHash = ""
    confirmOverwriteDest = ""
    overwriteTimer.stop()
    nameField.text = ""
    if (nameField.activeFocus) {
      nameField.focus = false
      restoreKeys()
    }
  }

  function restoreKeys() {
    if (keyTarget) Qt.callLater(function() { if (root.keyTarget) root.keyTarget.forceActiveFocus() })
  }

  // ---- Keyboard cursor -------------------------------------------------------

  // A card rebuilt under the cursor (saved skins reload, a rename gives it a
  // new id) takes the cursor back by its key.
  property string restoreKey: ""

  function registerNav(item) {
    if (navItems.indexOf(item) < 0) navItems = navItems.concat([item])
    if (restoreKey !== "" && item.navKey === restoreKey) {
      navCurrent = item
      restoreKey = ""
    }
  }

  // Puts the cursor on an already registered item by its key.
  function moveCursorTo(key) {
    for (var i = 0; i < navItems.length; i++) {
      if (navItems[i].navKey === key) {
        navCurrent = navItems[i]
        return
      }
    }
  }

  function unregisterNav(item) {
    var i = navItems.indexOf(item)
    if (i >= 0) {
      var next = navItems.slice()
      next.splice(i, 1)
      navItems = next
    }
    if (navCurrent === item) {
      navCurrent = null
      if (restoreKey === "") restoreKey = item.navKey
    }
  }

  // Visible rows in reading order, with their centers.
  function visibleNav() {
    var out = []
    for (var i = 0; i < navItems.length; i++) {
      var item = navItems[i]
      if (!item || !item.visible || !item.navEnabled || item.width <= 0 || item.height <= 0) continue
      var p = item.mapToItem(root, item.width / 2, item.height / 2)
      // Compare rows in the full document. Scrolled-off rows otherwise
      // overlap the pinned tabs and footer in window coordinates.
      var scroll = body.flickable
      var offset = item.inFooter ? Math.max(0, scroll.contentHeight - scroll.height)
        : item.inHeader ? 0 : scroll.contentY
      out.push({ item: item, x: p.x, y: p.y + offset })
    }
    out.sort(function(a, b) { return Math.abs(a.y - b.y) > 6 ? a.y - b.y : a.x - b.x })
    return out
  }

  function setCurrent(item) {
    navCurrent = item
    if (!item) return
    pendingPreview = item.navPreviewId
    previewTimer.restart()
  }

  onNavCurrentChanged: Qt.callLater(showCurrent)
  function showCurrent() {
    if (keyboardMode && navCurrent && !navCurrent.inHeader && !navCurrent.inFooter) body.ensureVisible(navCurrent)
  }

  function navMove(dx, dy) {
    keyboardMode = true
    var list = visibleNav()
    if (list.length === 0) return
    var idx = -1
    for (var i = 0; i < list.length; i++) if (list[i].item === navCurrent) idx = i
    if (idx < 0) {
      setCurrent(list[0].item)
      return
    }
    var cur = list[idx]
    if (dy !== 0) {
      var rowGap = Infinity
      for (var j = 0; j < list.length; j++) {
        var d = (list[j].y - cur.y) * dy
        if (d > 6 && d < rowGap) rowGap = d
      }
      if (rowGap === Infinity) return
      var best = null
      for (var k = 0; k < list.length; k++) {
        var dk = (list[k].y - cur.y) * dy
        if (Math.abs(dk - rowGap) > 6) continue
        if (!best || Math.abs(list[k].x - cur.x) < Math.abs(best.x - cur.x)) best = list[k]
      }
      if (best) setCurrent(best.item)
    } else if (dx !== 0) {
      if (cur.item.navGrid) {
        var n = list[idx + dx]
        if (n) setCurrent(n.item)
      } else {
        cur.item.adjust(dx)
      }
    }
  }

  function navActivate() {
    keyboardMode = true
    if (navCurrent && navCurrent.visible && navCurrent.navEnabled) navCurrent.activate()
    else navMove(0, 1)
  }

  function navDelete() {
    if (navCurrent && navCurrent.visible) navCurrent.remove()
  }

  function navText(t, modifiers) {
    if (modifiers & Qt.ControlModifier) {
      // With Ctrl held, Z arrives as the control character U+001A and Y as U+0019.
      if (t === "\u0019" || t === "y") redo()
      else if (t === "\u001a" || t === "z" || t === "Z") {
        if (modifiers & Qt.ShiftModifier) redo()
        else undo()
      }
      return
    }
    var n = parseInt(t, 10)
    if (n >= 1 && n <= tabs.length) { setTab(tabs[n - 1]); return }
    if (navCurrent && navCurrent.visible) navCurrent.textKey(t)
  }

  // The pointer moving takes the keyboard cursor away.
  HoverHandler {
    onPointChanged: {
      var p = point.scenePosition
      if (root.keyboardMode && (Math.abs(p.x - root.lastPointer.x) > 4 || Math.abs(p.y - root.lastPointer.y) > 4)) root.keyboardMode = false
      root.lastPointer = Qt.point(p.x, p.y)
    }
  }

  // ---- Header and tabs ---------------------------------------------------------

  O.PanelHero {
    id: hero
    width: parent.width
    foreground: root.fg
    title: root.tr("title", "Barcraft")
    meta: {
      if (!root.engine || root.engine.revision < 0) return ""
      if (root.engine.previewing) {
        var previewName = root.artworkOnly ? root.tr("art." + root.engine.previewSkin.art, root.engine.previewSkin.art) : root.engine.previewSkin.name
        if (root.screenTarget === "" && root.allScreensOverridden && root.engine.previewSkin.id !== "standard")
          return root.tr("meta.previewHidden", "Previewing %1 · all displays overridden").arg(previewName)
        return root.tr("meta.preview").arg(previewName)
      }
      if (root.engine.standard) return root.tr("meta.standard", "Omarchy standard")
      var target = root.screenTarget
      var skin = root.engine.committedSkinFor(target)
      var name = skin ? skin.name : ""
      var label = ""
      if (target === "" && root.engine.usingThemeSkin) label = root.tr("meta.theme").arg(name)
      else if (root.engine.hasDraftFor(target)) label = root.tr("meta.custom").arg(name)
      else label = root.tr("meta.preset").arg(name)
      return target !== "" ? root.tr("meta.screen", "%1 · %2").arg(target).arg(label) : label
    }
    iconComponent: Component {
      BarcraftMark {
        width: Math.round(Style.font.display * 1.3)
        height: Math.round(width * 0.6)
        ink: root.fg
      }
    }
    trailingControl: Component {
      Row {
        spacing: Style.spacing.xs
        visible: !!root.engine

        StudioActionButton {
          studio: root
          navKey: "copyHero"
          inHeader: true
          navGrid: true
          // The committed switch, not standardFor(): that one turns false
          // during a hover preview and would make Copy blink on and off.
          readonly property bool isStandard: !!root.engine && root.engine.standard
          disabled: isStandard
          text: root.tr("action.copy", "Copy")
          iconText: "󰆏"
          tooltipText: isStandard
            ? root.tr("tooltip.copyStandard", "Switch off Omarchy standard to copy a skin")
            : root.tr("tooltip.copyToml", "Copy the active skin as [bar-skin] TOML")
          onTriggered: if (root.engine) root.engine.copyToml(root.screenTarget)
        }

        StudioActionButton {
          studio: root
          navKey: "pasteHero"
          inHeader: true
          navGrid: true
          text: root.tr("action.pasteShort", "Paste")
          iconText: "󰆒"
          tooltipText: root.tr("tooltip.pasteSkin", "Paste a [bar-skin] TOML snippet from the clipboard")
          onTriggered: if (root.engine) root.engine.importFromClipboard(root.screenTarget)
        }
      }
    }
  }

  StudioNavItem {
    id: tabRow
    studio: root
    navKey: "tabs"
    inHeader: true
    width: parent.width
    implicitHeight: tabBar.implicitHeight
    height: implicitHeight
    onAdjust: function(direction) { root.stepTab(direction) }
    onActivate: root.stepTab(1)

    O.Tabs {
      id: tabBar
      width: parent.width
      model: [
        root.tr("tab.presets", "Skins"),
        root.tr("tab.colors", "Colors"),
        root.tr("tab.geometry", "Layout"),
        root.tr("tab.surface", "Effects"),
        root.tr("tab.behavior", "Behavior")
      ]
      // Tabs assigns currentIndex on pointer selection. A separate Binding
      // keeps it synchronized across clicks, number shortcuts and IPC.
      Binding on currentIndex { value: root.tabs.indexOf(root.activeTab) }
      cursorIndex: tabRow.navFocused ? currentIndex : -1
      activeFocusOnTab: false
      onActiveFocusChanged: if (activeFocus) root.restoreKeys()
      onActivated: function(index) { root.setTab(root.tabs[index]) }
    }

    // There once a skin was changed. The keyboard has Ctrl+Z.
    Row {
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      visible: root.canUndo || root.canRedo

      StepButton {
        enabled: root.canUndo
        iconText: "󰕌"
        tooltipText: root.tr("tooltip.undo", "Undo (Ctrl+Z)")
        onClicked: root.undo()
      }
      StepButton {
        enabled: root.canRedo
        iconText: "󰑎"
        tooltipText: root.tr("tooltip.redo", "Redo (Ctrl+Shift+Z)")
        onClicked: root.redo()
      }
    }
  }

  // Target selector pinned across all five tabs when multiple monitors exist.
  Column {
    id: targetBar
    width: parent.width
    spacing: Style.spacing.xs
    visible: (root.screenNames.length > 1 || root.screenTarget !== "") && !!root.engine

    StudioChoiceRow {
      studio: root
      navKey: "screens"
      inHeader: true
      label: root.tr("label.editing", "Editing")
      value: root.screenTarget === "" ? "*main*" : root.screenTarget
      options: {
        var out = [{ value: "*main*", label: root.tr("screens.main", "Main skin") }]
        for (var i = 0; i < root.screenNames.length; i++) out.push({ value: root.screenNames[i], label: root.screenNames[i] })
        return out
      }
      onPicked: function(v) {
        root.selectScreenTarget(v === "*main*" ? "" : v)
      }
    }

    RowLayout {
      width: parent.width
      visible: root.screenTarget !== ""
      spacing: Style.spacing.md

      HintText {
        Layout.fillWidth: true
        text: root.tr("hint.screenSkin", "").arg(root.screenTarget)
      }

      StudioActionButton {
        studio: root
        navKey: "useMain"
        inHeader: true
        visible: !!root.engine && root.engine.revision >= 0 && root.engine.hasMonitorAssignment(root.screenTarget)
        text: root.tr("action.useMain", "Use main skin")
        onTriggered: if (root.engine) root.replaceSkin(function() { root.engine.selectForScreen(root.screenTarget, "") })
      }
    }

    RowLayout {
      width: parent.width
      visible: root.screenTarget === "" && root.allScreensOverridden
      spacing: Style.spacing.md

      HintText {
        Layout.fillWidth: true
        text: root.tr("hint.allScreensOverridden", "Every display uses its own skin. Main skin previews and edits won't show until a display uses it.")
      }

      StudioActionButton {
        studio: root
        navKey: "useMainAll"
        inHeader: true
        text: root.tr("action.useMainAll", "Use main on all")
        onTriggered: {
          if (!root.engine) return
          root.engine.clearAllMonitorSkins()
          root.moveCursorTo("screens")
        }
      }
    }
  }

  // ---- Body (scrolls) -------------------------------------------------------

  O.ScrollArea {
    id: body
    readonly property real chrome: hero.height + tabRow.height
      + (targetBar.visible ? targetBar.implicitHeight + root.spacing : 0)
      + (footer.visible ? footer.implicitHeight + root.spacing : 0)
      + (statusText.visible ? statusText.implicitHeight + root.spacing : 0)
      + (keysHint.visible ? keysHint.implicitHeight + root.spacing : 0)
      + root.spacing * 2
    width: parent.width
    maxHeight: Math.max(Style.space(140), root.maxHeight - chrome)
    // Messages and key hints come and go below, and take the room with them.
    onHeightChanged: Qt.callLater(root.showCurrent)
    spacing: Style.spacing.md

    // ========================================================================
    // SKINS
    // ========================================================================
    Column {
      id: gallery
      // Tiles, headings and hints line up with the words and controls of the
      // rows. That leaves the scrollbar its room at the right edge, too.
      readonly property real inset: Style.spacing.rowPaddingX
      readonly property real contentWidth: width - inset * 2
      width: parent.width
      spacing: Style.spacing.md
      visible: root.activeTab === "presets" && !!root.engine

      StudioChoiceRow {
        studio: root
        navKey: "applyMode"
        label: root.tr("label.apply", "Apply")
        value: root.artworkOnly ? "art" : "full"
        options: [
          { value: "full", label: root.tr("apply.full", "Full skin") },
          { value: "art", label: root.tr("apply.art", "Artwork only") }
        ]
        onPicked: function(v) { root.setArtworkOnly(v === "art") }
      }

      Column {
        visible: root.artworkOnly
        x: gallery.inset
        width: gallery.contentWidth
        spacing: Style.spacing.md
        StudioStandardHint { studio: root }
        HintText {
          width: parent.width
          text: root.tr("hint.artOnly", "Keep your size and spacing. Choose Clean to remove the artwork.")
        }
        StudioSkinCard {
          studio: root
          width: parent.width
          navKey: "art:clean"
          cardId: "none"
          skinData: root.artworkBase ? SkinParser.withArtwork(root.artworkBase, "none") : null
          title: root.tr("art.none", "Clean")
          subtitle: root.tr("hint.clean", "Remove the artwork and restore the background, borders and shadows.")
        }
      }

      // Stock and theme are actions with special selection semantics.
      Row {
        x: gallery.inset
        width: gallery.contentWidth
        spacing: Style.spacing.md
        readonly property bool showStandard: root.screenTarget === ""
        readonly property bool showTheme: !!root.engine && root.engine.themeSkin !== null
        visible: !root.artworkOnly && (showStandard || showTheme)
        readonly property real tileWidth: showStandard && showTheme
          ? Math.floor((width - spacing) / 2) : width

        StudioSkinCard {
          studio: root
          visible: parent.showStandard
          width: parent.tileWidth
          cardId: "standard"
          standardTile: true
          title: root.tr("tile.standard", "Omarchy")
          subtitle: root.tr("label.standardHint", "")
        }

        StudioSkinCard {
          studio: root
          visible: parent.showTheme
          width: parent.tileWidth
          cardId: "theme"
          skinData: root.engine ? root.engine.themeSkin : null
          title: root.tr("card.theme", "Theme skin")
          subtitle: root.engine && root.engine.themeSkin ? root.engine.themeSkin.name : ""
        }
      }

      // One-line diagnostic hint when the active theme ships a [bar-skin] with
      // errors — visible even if the error prevented the theme skin from loading.
      Item {
        id: themeErrorHint
        visible: !root.artworkOnly && root.screenTarget === "" && root.themeSkinErrors.length > 0
        x: gallery.inset
        width: gallery.contentWidth
        implicitHeight: themeErrorText.implicitHeight
        height: implicitHeight

        HoverHandler { id: themeErrorHover }

        Text {
          id: themeErrorText
          width: parent.width
          textFormat: Text.PlainText
          text: {
            var errs = root.themeSkinErrors
            if (errs.length === 0) return ""
            var first = errs[0].message || ""
            var total = Math.max(errs.length, root.themeSkinErrorCount)
            // %2 first: the message itself may contain "%2".
            return total > 1
              ? root.formatNotice(root.tr("hint.themeSkinErrorMore", "Theme [bar-skin]: %1 (+%2 more)")
                  .replace("%2", function() { return String(total - 1) }), first)
              : root.formatNotice(root.tr("hint.themeSkinError", "Theme [bar-skin]: %1"), first)
          }
          color: Kit.Color.urgent
          font.family: Style.font.family
          font.pixelSize: Style.font.caption
          elide: Text.ElideRight
        }

        O.PanelToolTip {
          visible: themeErrorHover.hovered && root.themeSkinErrors.length > 0
          delay: 300
          text: root.themeSkinErrors.map(function(e) { return e.message }).join("\n")
        }
      }

      // Only when the theme ships a [bar-skin] to follow.
      StudioToggleRow {
        studio: root
        navKey: "followTheme"
        visible: !root.artworkOnly && root.screenTarget === "" && !!root.engine && root.engine.themeSkin !== null
        label: root.tr("label.followTheme", "Follow theme skin")
        hint: root.tr("label.followThemeHint", "")
        checked: root.engine ? root.engine.followTheme : true
        onToggled: if (root.engine) root.replaceSkin(function() { root.engine.setFollowTheme(!root.engine.followTheme) })
      }

      // Keep personal skins within reach as the bundled gallery grows.
      SkinGroup {
        studio: root
        title: root.tr("section.user", "Your skins")
        skins: !root.artworkOnly && root.engine ? root.engine.userSkins : []
        saved: true
        emptyText: root.artworkOnly ? "" : root.tr("hint.noSavedSkins", "Change a setting, name your skin at the bottom and press Save.")
      }
      SkinGroup {
        studio: root
        title: root.tr("section.essentials", "Essentials")
        skins: !root.artworkOnly && root.engine ? root.engine.essentialsSkins : []
      }
      SkinGroup {
        studio: root
        title: root.tr("section.omarchyThemes", "Omarchy signatures")
        skins: root.engine ? root.engine.omarchySkins : []
      }
      SkinGroup {
        studio: root
        title: root.tr("section.wild", "Wild Craft")
        skins: root.engine ? root.engine.wildSkins : []
      }
    }

    // Secondary tabs are instantiated lazily on demand so opening Studio on
    // Skins avoids creating hidden pickers, sliders, and toggles up front.
    Loader {
      width: parent.width
      active: root.activeTab === "colors" && !!root.engine
      visible: active
      sourceComponent: Component { StudioColorsTab { studio: root; look: targetLook } }
    }

    Loader {
      width: parent.width
      active: root.activeTab === "geometry" && !!root.engine
      visible: active
      sourceComponent: Component { StudioGeometryTab { studio: root; look: targetLook } }
    }

    Loader {
      width: parent.width
      active: root.activeTab === "surface" && !!root.engine
      visible: active
      sourceComponent: Component { StudioSurfaceTab { studio: root; look: targetLook } }
    }

    Loader {
      width: parent.width
      active: root.activeTab === "behavior" && !!root.engine
      visible: active
      sourceComponent: Component { StudioBehaviorTab { studio: root; look: targetLook } }
    }
  }

  // ---- Contextual Draft Bar: appears on any tab while unsaved edits or a
  // pasted skin are active, so trying a skin and saving or undoing happen in
  // one place without cluttering clean tabs.

  Column {
    id: footer
    width: parent.width
    spacing: Style.spacing.sm
    visible: root.hasUnsavedDraft || root.hasOtherMainDraft

    O.PanelSeparator {
      width: parent.width
      foreground: root.fg
    }

    Column {
      id: draftControls
      width: parent.width
      spacing: Style.spacing.sm
      visible: root.hasUnsavedDraft
      onVisibleChanged: {
        if (!visible && nameField.activeFocus) {
          nameField.focus = false
          root.restoreKeys()
        }
      }

      RowLayout {
        width: parent.width
        spacing: Style.spacing.sm

        StudioNavItem {
          id: nameNav
          studio: root
          navKey: "skinName"
          inFooter: true
          Layout.fillWidth: true
          implicitHeight: Style.spacing.controlHeight
          Layout.preferredHeight: implicitHeight
          onActivate: nameField.forceActiveFocus()
          onTextKey: function(t) {
            nameField.forceActiveFocus()
            nameField.insert(nameField.length, t)
          }

          // The kit's field chrome around a LineField (see LineField.qml).
          O.BorderSurface {
            anchors.fill: parent
            radius: Style.cornerRadius
            color: Style.normalFillFor(root.fg, Kit.Color.accent)
            borderSpec: Border.controlSpec(nameField.activeFocus ? "focus" : (nameNav.navFocused || nameHover.hovered ? "hover-cursor" : "normal"), root.fg, Kit.Color.accent)

            HoverHandler {
              id: nameHover
              cursorShape: Qt.IBeamCursor
            }

            Item {
              anchors.fill: parent
              anchors.leftMargin: Style.spacing.controlPaddingX
              anchors.rightMargin: Style.spacing.controlPaddingX
              clip: true

              Text {
                anchors.verticalCenter: parent.verticalCenter
                visible: nameField.text === ""
                textFormat: Text.PlainText
                text: root.tr("placeholder.skinName", "Save as skin name…")
                color: Kit.Color.textFaint
                font.family: Style.font.family
                font.pixelSize: Style.font.body
              }

              LineField {
                id: nameField
                anchors.verticalCenter: parent.verticalCenter
                color: root.fg
                selectionColor: Style.selectionFillFor(root.fg, Kit.Color.accent)
                font.family: Style.font.family
                font.pixelSize: Style.font.body
                maximumLength: 40
                takesPaste: true
                onPasteRequested: if (root.engine) root.engine.pasteInto(nameField)
                onKeyPressed: function(event) {
                  if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
                    event.accepted = true
                    root.saveSkin()
                    root.restoreKeys()
                  } else if (event.key === Qt.Key_Escape) {
                    event.accepted = true
                    root.restoreKeys()
                  }
                }
              }
            }
          }
        }

        StudioActionButton {
          studio: root
          navKey: "save"
          inFooter: true
          text: root.tr("action.save", "Save")
          selected: nameField.text.trim().length > 0
          onTriggered: root.saveSkin()
        }
      }

      RowLayout {
        width: parent.width
        spacing: Style.spacing.sm

        HintText {
          Layout.fillWidth: true
          text: root.tr("hint.editedDraft", "Unsaved edits — save as a skin, or reset")
        }

        StudioActionButton {
          studio: root
          navKey: "reset"
          inFooter: true
          text: root.tr("action.reset", "Reset")
          iconText: "󰜉"
          onTriggered: {
            if (nameField.activeFocus) {
              nameField.focus = false
              root.restoreKeys()
            }
            if (root.engine) root.engine.resetTarget(root.screenTarget)
          }
        }
      }
    }

    // Shown while editing a clean monitor when shared edits (Icon size, Glass
    // blur) or earlier changes left an unsaved draft on the Main skin.
    RowLayout {
      id: mainDraftNotice
      width: parent.width
      spacing: Style.spacing.sm
      visible: root.hasOtherMainDraft

      HintText {
        Layout.fillWidth: true
        text: root.tr("hint.mainDraftPending", "Main skin has unsaved edits")
      }

      StudioActionButton {
        studio: root
        navKey: "editMainDraft"
        inFooter: true
        text: root.tr("action.editMain", "Edit main")
        onTriggered: {
          root.selectScreenTarget("")
          // This notice hides on Main; hand the cursor to Main's name field
          // instead of leaving it on a hidden button.
          root.moveCursorTo("skinName")
        }
      }

      StudioActionButton {
        studio: root
        navKey: "resetMainDraft"
        inFooter: true
        text: root.tr("action.reset", "Reset")
        iconText: "󰜉"
        onTriggered: if (root.engine) root.engine.resetTarget("")
      }
    }
  }

  Text {
    id: statusText
    visible: root.statusMessage !== ""
    textFormat: Text.PlainText
    text: root.statusMessage
    color: root.statusError ? Kit.Color.urgent : Kit.Color.accent
    font.family: Style.font.family
    font.pixelSize: Style.font.caption
    wrapMode: Text.WordWrap
    maximumLineCount: 3
    elide: Text.ElideRight
    width: parent.width
  }

  // The keys, as key caps, while the keyboard drives.
  Flow {
    id: keysHint
    width: parent.width
    topPadding: Style.spacing.md
    visible: root.keyboardMode && root.statusMessage === ""
    spacing: Style.spacing.md

    Repeater {
      model: [
        { keys: "Up+Down", label: root.tr("keys.move", "move") },
        { keys: "Left+Right", label: root.tr("keys.adjust", "adjust") },
        { keys: "Enter", label: root.tr("keys.pick", "pick") },
        { keys: "1-5", label: root.tr("keys.tabs", "tabs") }
      ].concat(root.canUndo ? [{ keys: "Ctrl+Z", label: root.tr("keys.undo", "undo") }] : []).concat(root.activeTab !== "presets" ? [] : root.artworkOnly ? [
        { keys: "Delete", label: root.tr("keys.clearArt", "clear art") }
      ] : root.engine && root.engine.userSkins.length > 0 ? [
        { keys: "R", label: root.tr("keys.rename", "rename") },
        { keys: "Delete", label: root.tr("keys.delete", "delete") }
      ] : [])

      Row {
        required property var modelData
        spacing: Style.spacing.xxs

        O.KeyCombo {
          anchors.verticalCenter: parent.verticalCenter
          keys: modelData.keys
        }

        Text {
          anchors.verticalCenter: parent.verticalCenter
          textFormat: Text.PlainText
          text: modelData.label
          color: root.dimFg
          font.family: Style.font.family
          font.pixelSize: Style.font.caption
        }
      }
    }
  }

  component SkinGroup: Column {
    id: group
    required property var studio
    required property string title
    required property var skins
    property bool saved: false
    // Shown in place of the skins while there are none.
    property string emptyText: ""
    // Four to a row.
    readonly property real cardWidth: Math.floor((width - Style.spacing.md * 3) / 4)

    x: gallery.inset
    width: gallery.contentWidth
    topPadding: Style.spacing.md
    spacing: Style.spacing.md
    visible: skins.length > 0 || emptyText !== ""

    O.PanelSectionHeader {
      width: parent.width
      foreground: group.studio.fg
      text: group.title
    }
    HintText {
      visible: group.skins.length === 0
      width: parent.width
      text: group.emptyText
    }
    Grid {
      visible: group.skins.length > 0
      width: parent.width
      columns: 4
      columnSpacing: Style.spacing.md
      rowSpacing: Style.spacing.md

      Repeater {
        model: group.skins
        StudioSkinCard {
          required property var modelData
          studio: group.studio
          width: group.cardWidth
          cardId: modelData.id
          skinData: group.studio.artworkBase ? SkinParser.withArtwork(group.studio.artworkBase, modelData.art) : modelData
          title: modelData.name
          subtitle: group.studio.skinDescription(modelData)
          userSkin: group.saved
        }
      }
    }
  }

  component StepButton: O.Button {
    height: tabBar.height - Style.spacing.xs
    horizontalPadding: Style.spacing.xs
    opacity: enabled ? 1 : 0.4
  }

  component HintText: Text {
    textFormat: Text.PlainText
    color: root.dimFg
    font.family: Style.font.family
    font.pixelSize: Style.font.caption
    wrapMode: Text.WordWrap
  }
}
