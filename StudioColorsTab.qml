import QtQuick
import "SkinParser.js" as SkinParser
import "kit/Theme"
import "kit/Theme" as Kit

// COLORS tab: fill, what to paint, the color picker, and tone sliders.
Column {
  id: tab

  required property var studio
  required property var look

  // A target can disappear when changing skin, fill, or monitor. Bind the
  // selected button, swatch and write destination to the same visible choice.
  readonly property bool signature: SkinParser.isTextureArt(look.art)
  readonly property bool canBlend: !look.hasArt && look.fill === "gradient"
  readonly property string paintTarget: (signature && studio.colorTarget === "surface")
    || (!canBlend && studio.colorTarget === "gradient") ? "foreground" : studio.colorTarget

  width: parent ? parent.width : 0
  spacing: Style.spacing.xxs

  StudioStandardHint { studio: tab.studio }

  StudioToggleRow {
    studio: tab.studio
    navKey: "themeTint"
    visible: tab.look.hasArt
    label: tab.studio.tr("label.themeTint", "Tint art with theme")
    hint: tab.studio.tr("label.themeTintHint", "")
    checked: tab.look.themeTint
    onToggled: tab.studio.engine.updateField("themeTint", !tab.look.themeTint, tab.studio.screenTarget)
  }

  StudioChoiceRow {
    studio: tab.studio
    navKey: "fill"
    visible: !tab.look.hasArt
    label: tab.studio.tr("label.fill", "Fill")
    value: tab.look.fill
    options: [
      { value: "solid", label: tab.studio.tr("fill.solid", "Solid") },
      { value: "gradient", label: tab.studio.tr("fill.gradient", "Gradient") }
    ]
    onPicked: function(v) {
      tab.studio.engine.updateField("fill", v, tab.studio.screenTarget)
      if (v === "gradient") tab.studio.colorTarget = "gradient"
      else if (tab.studio.colorTarget === "gradient") tab.studio.colorTarget = "surface"
    }
  }

  StudioChoiceRow {
    studio: tab.studio
    navKey: "colorTarget"
    label: tab.studio.tr("label.colorTarget", "Edit")
    value: tab.paintTarget
    options: {
      var out = [
        { value: "foreground", label: tab.studio.tr("colorTarget.foreground", "Icons") },
        { value: "accent", label: tab.studio.tr("colorTarget.accent", "Accent") }
      ]
      if (!tab.signature) out.unshift({ value: "surface", label: tab.studio.tr("colorTarget.surface", "Background") })
      if (tab.canBlend) out.push({ value: "gradient", label: tab.studio.tr("colorTarget.gradient", "Blend") })
      return out
    }
    onPicked: function(v) { tab.studio.colorTarget = v }
  }

  StudioNavItem {
    id: colorNav
    studio: tab.studio
    navKey: "color"
    width: parent.width
    implicitHeight: picker.implicitHeight + Style.spacing.md * 2
    height: implicitHeight
    onAdjust: function(direction) { picker.stepSwatch(direction) }
    onActivate: picker.pickerExpanded = !picker.pickerExpanded

    readonly property string field: tab.paintTarget === "foreground" ? "customForeground"
      : (tab.paintTarget === "accent" ? "customAccent"
        : (tab.paintTarget === "gradient" ? "gradientTo" : "customBackground"))
    readonly property string value: tab.look[field]

    Rectangle {
      anchors.fill: parent
      radius: Style.cornerRadius
      color: colorNav.navFocused ? Style.hoverFillFor(tab.studio.fg, Kit.Color.accent) : "transparent"
    }

    ColorPickerField {
      id: picker
      x: Style.spacing.rowPaddingX
      y: Style.spacing.md
      width: parent.width - Style.spacing.rowPaddingX * 2
      strings: tab.studio.strings
      foreground: tab.studio.fg
      dimForeground: tab.studio.dimFg
      themePalette: tab.studio.engine ? tab.studio.engine.themePalette : []
      resetLabel: tab.paintTarget === "foreground" || tab.paintTarget === "gradient"
        ? tab.studio.tr("color.auto", "Auto") : tab.studio.tr("color.theme", "Theme")
      currentValue: colorNav.value
      resolvedColor: {
        if (!tab.studio.engine || !tab.studio.engine.themeColors || colorNav.value === "") return fallbackColor
        var hex = tab.look.resolveRef(colorNav.value)
        return hex !== "" ? Qt.color(hex) : fallbackColor
      }
      fallbackColor: {
        if (!tab.studio.engine) return Kit.Color.background
        if (tab.paintTarget === "foreground") return tab.look.effectiveForeground
        if (tab.paintTarget === "accent" || tab.paintTarget === "gradient") return tab.look.resolvedAccent
        return tab.look.surfaceColor
      }
      onColorPicked: function(value) { tab.studio.engine.updateField(colorNav.field, value, tab.studio.screenTarget) }
    }
  }

  StudioSection {
    studio: tab.studio
    title: tab.studio.tr("section.tone", "Tone")

    StudioSliderRow {
      studio: tab.studio
      navKey: "surfaceTone"
      visible: !tab.look.hasArt
      label: tab.studio.tr("label.surfaceTone", "Background depth")
      valueText: tab.studio.percent(tab.look.surfaceTone)
      minimum: 0.5
      maximum: 1.5
      step: 0.05
      integer: false
      value: tab.look.surfaceTone
      onChangedValue: function(v) { tab.studio.engine.updateField("surfaceTone", v, tab.studio.screenTarget) }
    }

    StudioSliderRow {
      studio: tab.studio
      navKey: "contrast"
      label: tab.studio.tr("label.contrast", "Text contrast")
      valueText: tab.studio.percent(tab.look.contrast)
      minimum: 0.5
      maximum: 1.5
      step: 0.05
      integer: false
      value: tab.look.contrast
      onChangedValue: function(v) { tab.studio.engine.updateField("contrast", v, tab.studio.screenTarget) }
    }
  }
}
