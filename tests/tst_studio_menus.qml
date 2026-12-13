import QtQuick
import QtTest
import ".."
import "../SkinParser.js" as Skins

// Instantiate the shipped controls, including the vendored kit. The standalone
// lint configuration cannot verify every property on a custom QML component.
Item {
  width: 450
  height: 900

  QtObject {
    id: harness
    property color fg: "white"
    property color dimFg: "gray"
    property bool keyboardMode: false
    property string screenTarget: "DP-1"
    property string colorTarget: "surface"
    property var strings: null
    property var rows: ({})
    property var engine: QtObject {
      property bool standard: false
      property var look: skinLook
      property bool blurActive: false
      property var themePalette: []
      property var themeColors: ({})
      property string lastTarget: ""
      property string lastKey: ""
      property var lastValue: null
      function updateField(key, value, target) {
        lastKey = key
        lastValue = value
        lastTarget = target
        if (key === "themeTint") skinLook.themeTint = value
      }
    }
    function registerNav(row) { rows[row.navKey] = row }
    function unregisterNav(row) { delete rows[row.navKey] }
    function sharedLabel(label) { return label }
    function tr(key, fallback) { return fallback }
    function num(v) { return String(v) }
    function percent(v) { return Math.round(v * 100) + "%" }
  }

  QtObject {
    id: skinLook
    property bool vertical: false
    property string mode: "islands"
    property bool heightAuto: false
    property bool sideAuto: false
    property bool edgeAuto: false
    property bool radiusAuto: false
    property int skinHeight: 30
    property int sideMargin: 12
    property int edgeMargin: 6
    property int widthPercent: 68
    property int radius: 12
    property real iconScale: 1
    property string art: "none"
    readonly property bool hasArt: art !== "none"
    property string fill: "gradient"
    property string customBackground: ""
    property string customForeground: ""
    property string customAccent: ""
    property string gradientTo: ""
    property color surfaceColor: "black"
    property color effectiveForeground: "white"
    property color resolvedAccent: "blue"
    property real contrast: 1
    property real surfaceTone: 1
    property bool themeTint: false
    property bool alphaAuto: false
    property real backgroundAlpha: 1
    property string borderRole: "none"
    property string widgetStyle: "plain"
    property bool shadow: true
    property real shadowStrength: 0.5
    property string bezel: "raised"
    property real bezelStrength: 0.5
  }

  StudioSurfaceTab { id: effects; studio: harness; look: skinLook }
  StudioGeometryTab { studio: harness; look: skinLook; y: 920 }
  StudioColorsTab { id: colors; studio: harness; look: skinLook; y: 510 }

  SignatureSurface {
    id: strip
    width: vertical ? 30 : 420
    height: vertical ? 420 : 30
    art: "none"
  }

  TestCase {
    name: "StudioMenus"
    property color signatureInk: strip.meta ? strip.meta.ink : "black"
    when: windowShown
    function init() {
      skinLook.art = "none"
      skinLook.themeTint = false
      skinLook.vertical = false
      skinLook.fill = "gradient"
      harness.colorTarget = "surface"
    }
    function test_bundledTextures() {
      for (var i = 0; i < Skins.TEXTURE_ART_IDS.length; i++) {
        strip.art = Skins.TEXTURE_ART_IDS[i]
        strip.vertical = i % 2 !== 0
        tryCompare(strip, "ready", true)
        verify(strip.texture.toString().endsWith("/assets/skins/" + strip.art + ".png"))
      }
      strip.art = "../other"
      compare(strip.texture.toString(), "")
      compare(strip.ready, false)
    }
    function test_retroGraphiteEnds() {
      strip.art = "retro-82"
      tryCompare(strip, "ready", true)
      compare(strip.meta.left, strip.meta.right)
      for (var vertical of [false, true]) {
        strip.vertical = vertical
        var image = grabImage(strip)
        for (var u = 2; u < 18; u++) {
          for (var v = 3; v < 27; v++) {
            var c = vertical ? image.pixel(29 - v, u) : image.pixel(u, v)
            verify(Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 0.1)
          }
        }
      }
      strip.art = "none"
    }
    function test_signatureInkOnRenderedStrip() {
      function linear(channel) {
        return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
      }
      function luminance(c) {
        return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b)
      }
      for (var i = 0; i < Skins.TEXTURE_ART_IDS.length; i++) {
        strip.art = Skins.TEXTURE_ART_IDS[i]
        strip.vertical = i % 2 !== 0
        tryCompare(strip, "ready", true)
        var meta = Skins.textureArtMeta(strip.art)
        var ink = luminance(signatureInk)
        var image = grabImage(strip)
        for (var u = 8 + Math.min(Skins.endLimit(420), meta.left); u < 412 - Math.min(Skins.endLimit(420), meta.right); u += 13) {
          for (var v = 9; v <= 21; v += 6) {
            var c = strip.vertical ? image.pixel(29 - v, u) : image.pixel(u, v)
            var bg = luminance(c)
            var ratio = (Math.max(ink, bg) + 0.05) / (Math.min(ink, bg) + 0.05)
            verify(c.a > 0.9 && ratio >= 4.5, strip.art + " at " + u + ", " + v + " contrast " + ratio)
          }
        }
      }
      strip.art = "none"
    }
    function test_artEffectsAndTint() {
      var rows = harness.rows
      verify(!rows.signatureArt && !rows.art)
      compare(rows.themeTint.parent, colors)
      compare(rows.opacity.parent, effects)
      verify(rows.border.visible && rows.bezel.visible && rows.shadow.visible)
      for (var i = 0; i < Skins.TEXTURE_ART_IDS.length; i++) {
        skinLook.art = Skins.TEXTURE_ART_IDS[i]
        verify(!rows.border.visible && !rows.bezel.visible && !rows.shadow.visible)
        verify(!rows.shadowStrength.visible && !rows.bezelStrength.visible)
        verify(rows.themeTint.visible && rows.opacity.visible)
      }
      rows.themeTint.activate()
      verify(skinLook.themeTint)
      compare(harness.engine.lastTarget, "DP-1")
      skinLook.art = "none"
      verify(rows.border.visible && rows.bezel.visible && rows.shadow.visible)
      verify(!rows.themeTint.visible)
    }
    function test_layoutMatchesOrientationAndArt() {
      var rows = harness.rows
      compare(rows.height.label, "Height")
      compare(rows.width.label, "Width")
      skinLook.vertical = true
      compare(rows.height.label, "Width")
      compare(rows.width.label, "Height")
      compare(rows.mode.value, "islands")
      skinLook.art = "jade-horse"
      compare(rows.mode.value, "floating")
      compare(rows.mode.options.length, 2)
      verify(!rows.radius.visible)
      skinLook.art = "none"
      compare(rows.mode.value, "islands")
      compare(rows.mode.options.length, 3)
      verify(rows.radius.visible)
      skinLook.art = "matrix"
      skinLook.radiusAuto = true
      skinLook.radius = 12
      rows.radius.autoToggled()
      compare(harness.engine.lastKey, "radius")
      compare(harness.engine.lastValue, 2)
      skinLook.radiusAuto = false
      skinLook.art = "none"
    }
    function test_signatureTintFollowsSignatureCorners() {
      strip.vertical = false
      strip.art = "ethereal"
      strip.cornerRadius = 0
      strip.tint = "transparent"
      tryCompare(strip, "ready", true)
      var before = grabImage(strip)
      strip.tint = "#80ff0000"
      var after = grabImage(strip)
      compare(after.pixel(0, 0), before.pixel(0, 0))
      verify(after.pixel(210, 15).r > before.pixel(210, 15).r + 0.1)
      strip.tint = "transparent"
      strip.art = "none"
    }
    function test_visiblePaintTargetMatchesEditedField() {
      var rows = harness.rows
      harness.colorTarget = "gradient"
      compare(rows.color.field, "gradientTo")
      skinLook.art = "matrix"
      compare(rows.colorTarget.value, "foreground")
      compare(rows.color.field, "customForeground")
      verify(!rows.fill.visible && !rows.surfaceTone.visible)
      harness.colorTarget = "surface"
      compare(rows.color.field, "customBackground")
      skinLook.art = "lumon"
      compare(rows.colorTarget.value, "foreground")
      compare(rows.color.field, "customForeground")
      rows.colorTarget.picked("accent")
      compare(rows.color.field, "customAccent")
      skinLook.art = "none"
      skinLook.themeTint = false
      skinLook.vertical = false
      skinLook.fill = "solid"
      harness.colorTarget = "gradient"
      compare(rows.color.field, "customForeground")
    }
  }
}
