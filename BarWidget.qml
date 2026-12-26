import QtQuick
import Quickshell
import qs.Commons
import qs.Ui
import "SkinParser.js" as SkinParser

// The Barcraft button. Click opens Barcraft Studio, a keyboard panel, so it
// also opens from a keybinding (`omarchy-shell shell toggle
// thepixelgardener.barcraft`) and takes the keys at once. Right-click steps
// through the theme's skin, the classic presets and saved skins.
BarWidget {
  id: root
  moduleName: "thepixelgardener.barcraft"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  property bool panelOpen: false
  property bool popoutSwitchClosing: false
  // The engine of the Barcraft bar this widget sits in, found by walking up
  // to the bar strip (see Bar.qml barcraftEngine). Omarchy loads a bar
  // plugin's widget only while that bar is active, so it is always there
  // once the widget is placed; the local engine only covers the moment
  // before, and must never be what the Studio edits.
  property var hostEngine: null
  property string hostScreenName: ""
  property bool locateDone: false
  readonly property var skinEngine: hostEngine ? hostEngine : localEngineLoader.item
  readonly property string currentScreenName: hostScreenName
    || (panel && panel.screen && panel.screen.name ? panel.screen.name : "")
    || (root.bar && root.bar.screenName ? root.bar.screenName : "")

  function locateEngine() {
    for (var p = root.parent; p; p = p.parent) {
      if ("barcraftEngine" in p && p.barcraftEngine) {
        if (hostEngine !== p.barcraftEngine) hostEngine = p.barcraftEngine
        if ("barcraftScreenName" in p && p.barcraftScreenName && hostScreenName !== p.barcraftScreenName)
          hostScreenName = p.barcraftScreenName
        return
      }
    }
  }

  onParentChanged: Qt.callLater(root.locateEngine)

  Loader {
    id: localEngineLoader
    active: root.locateDone && !root.hostEngine
    sourceComponent: Component {
      SkinEngine { isPrimary: false }
    }
  }

  // The bar engine this open Studio holds still (see SkinEngine.studioOpen).
  property var heldEngine: null
  function syncStudioHold() {
    var want = panelOpen && hostEngine ? hostEngine : null
    if (heldEngine === want) return
    if (heldEngine && typeof heldEngine.releaseStudio === "function") heldEngine.releaseStudio()
    heldEngine = want
    if (heldEngine && typeof heldEngine.holdStudio === "function") heldEngine.holdStudio()
  }
  onPanelOpenChanged: {
    if (panelOpen) {
      settled = false
      hangsAt = Math.max(panel.barThickness, (bar ? bar.barSize : 0) + Style.gapsOut) + Style.gapsOut
    }
    syncStudioHold()
  }
  onHostEngineChanged: syncStudioHold()
  Component.onDestruction: {
    if (heldEngine && typeof heldEngine.releaseStudio === "function") heldEngine.releaseStudio()
    heldEngine = null
  }

  // ---- Where Studio hangs. Skins put the button in different places and need
  // more or less room, and a panel that went along would slide away under the
  // pointer. So it stays where it opened, low enough for a floating skin, and
  // only makes way for one that is thicker than the built-in ones.
  property bool settled: false
  property real settledAt: 0
  property real hangsAt: 0
  readonly property var barWindow: button.QsWindow.window
  readonly property real buttonAt: {
    const _ = buttonWatcher.transform  // mapToItem on its own doesn't notice moves
    var at = barWindow ? button.mapToItem(barWindow.contentItem, 0, 0) : Qt.point(0, 0)
    return root.vertical ? at.y : at.x
  }

  TransformWatcher {
    id: buttonWatcher
    a: root.barWindow ? root.barWindow.contentItem : null
    b: button
  }

  Timer {
    interval: 250
    running: root.panelOpen
    onTriggered: {
      root.settledAt = root.buttonAt
      root.settled = true
    }
  }

  // On another edge of the screen it follows the button again.
  Connections {
    target: root.bar
    ignoreUnknownSignals: true
    function onPositionChanged() { root.settled = false }
  }

  Item {
    id: anchor
    x: root.settled && !root.vertical ? root.settledAt - root.buttonAt : 0
    y: root.settled && root.vertical ? root.settledAt - root.buttonAt : 0
    width: button.width
    height: button.height
  }

  // ---- Panel contract the bar routes summon/hide/toggle and Tab through.
  readonly property bool opened: panelOpen

  function open() {
    locateEngine()
    if (skinEngine) skinEngine.rescanUserSkins()
    panelOpen = true
  }

  function close() {
    panelOpen = false
    if (skinEngine) skinEngine.clearPreview()
  }

  function toggle() {
    if (opened) close()
    else open()
  }

  // Open on a tab: skins, colors, layout, effects or behavior.
  property string requestedTab: ""
  property int tabRequest: 0
  function openTab(tab) {
    requestedTab = String(tab || "")
    tabRequest++
    open()
  }

  function closeForPopoutSwitch() {
    popoutSwitchClosing = true
    close()
    Qt.callLater(function() { root.popoutSwitchClosing = false })
  }

  function switchPanel(direction) {
    if (bar && typeof bar.switchPanelFrom === "function") return bar.switchPanelFrom(root, direction)
    return false
  }

  // Its own id: "strings" would be shadowed by StudioContent's property of
  // the same name, which then read itself and fell back to the key.
  Translations {
    id: barcraftStrings
    directory: Qt.resolvedUrl("i18n")
  }

  // Feed the vendored Omarchy UI kit (kit/) only while Studio is open so
  // multi-monitor bars don't keep idle FileView watchers for closed panels.
  Loader {
    active: root.panelOpen
    sourceComponent: Component { KitTheme {} }
  }

  Component.onCompleted: {
    locateEngine()
    if (!hostEngine) {
      Qt.callLater(function() {
        if (!root) return
        root.locateEngine()
        root.locateDone = true
      })
    } else {
      locateDone = true
    }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    // The mark is drawn, not a glyph: a slot the size of an icon glyph's.
    text: ""
    labelVisible: false
    hasVisualContent: true
    fixedWidth: root.vertical ? -1 : Style.bar.iconSlot
    fixedHeight: root.vertical ? Style.bar.iconSlot : -1
    tooltipText: {
      var eng = root.skinEngine
      if (!eng || eng.revision < 0) return barcraftStrings.t("tooltip").arg("")
      var screenName = root.currentScreenName
      var name = typeof eng.currentName === "function"
        ? eng.currentName(screenName)
        : (eng.standard ? barcraftStrings.t("label.standard") : (eng.committedSkin ? eng.committedSkin.name : ""))
      return barcraftStrings.t("tooltip").arg(SkinParser.neutralizeMarkup(name))
    }
    onPressed: function(mouseButton) {
      root.locateEngine()
      if (mouseButton === Qt.RightButton) {
        if (root.skinEngine) root.skinEngine.cycleSkin()
      } else {
        root.toggle()
      }
    }

    BarcraftMark {
      anchors.centerIn: parent
      ink: button.foreground
      lit: root.panelOpen
      scale: button.pressScale
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: anchor
    owner: root
    bar: root.bar
    open: root.panelOpen
    gap: Math.max(Math.min(Style.gapsOut, Style.space(4)), root.hangsAt - panel.barThickness)
    centerOnBar: false
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(474))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      implicitHeight: studio.implicitHeight
      blocked: studio.textEditing
      onMoveRequested: function(dx, dy) { studio.navMove(dx, dy) }
      onActivateRequested: function(modifiers) { studio.navActivate() }
      onCloseRequested: root.close()
      onDeleteRequested: studio.navDelete()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(text, modifiers) { studio.navText(text, modifiers) }

      StudioContent {
        id: studio
        width: parent.width
        bar: root.bar
        engine: root.skinEngine
        hostScreenName: root.currentScreenName
        strings: barcraftStrings
        panelOpen: root.panelOpen
        requestedTab: root.requestedTab
        tabRequest: root.tabRequest
        keyTarget: keyCatcher
        maxHeight: Math.max(Style.space(320), panel.availableCardHeight - panel.verticalContentInset)
      }
    }
  }
}
