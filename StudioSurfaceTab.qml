import QtQuick
import "kit/Theme"

// EFFECTS tab: controls for the active background and widget treatment.
Column {
  id: tab

  required property var studio
  required property var look

  width: parent ? parent.width : 0
  spacing: Style.spacing.xxs

  StudioStandardHint { studio: tab.studio }

  StudioSliderRow {
    studio: tab.studio
    navKey: "opacity"
    label: tab.studio.tr("label.opacity", "Opacity")
    autoAvailable: true
    isAuto: tab.look.alphaAuto
    valueText: tab.studio.percent(tab.look.backgroundAlpha)
    minimum: 0
    maximum: 1.0
    step: 0.02
    integer: false
    value: tab.look.backgroundAlpha
    onChangedValue: function(v) { tab.studio.engine.updateField("backgroundAlpha", v, tab.studio.screenTarget) }
    onAutoToggled: tab.studio.engine.updateField("backgroundAlpha", isAuto ? tab.look.backgroundAlpha : "auto", tab.studio.screenTarget)
  }

  StudioChoiceRow {
    studio: tab.studio
    navKey: "border"
    visible: !tab.look.hasArt
    label: tab.studio.tr("label.borderRole", "Border")
    value: tab.look.borderRole
    options: [
      { value: "none", label: tab.studio.tr("border.none", "None") },
      { value: "subtle", label: tab.studio.tr("border.subtle", "Subtle") },
      { value: "accent", label: tab.studio.tr("border.accent", "Accent") },
      { value: "hyprland", label: tab.studio.tr("border.hyprland", "Hyprland") }
    ]
    onPicked: function(v) {
      tab.studio.engine.updateField("border", v, tab.studio.screenTarget)
      if (v !== "none" && tab.look.borderWidth === 0) tab.studio.engine.updateField("borderWidth", 1, tab.studio.screenTarget)
    }
  }

  StudioChoiceRow {
    studio: tab.studio
    navKey: "widgetStyle"
    label: tab.studio.tr("label.widgetStyle", "Widgets")
    value: tab.look.widgetStyle
    options: [
      { value: "plain", label: tab.studio.tr("widgetStyle.plain", "Plain") },
      { value: "pills", label: tab.studio.tr("widgetStyle.pills", "Pills") },
      { value: "chips", label: tab.studio.tr("widgetStyle.chips", "Chips") }
    ]
    onPicked: function(v) { tab.studio.engine.updateField("widgetStyle", v, tab.studio.screenTarget) }
  }

  StudioToggleRow {
    studio: tab.studio
    navKey: "shadow"
    visible: !tab.look.hasArt
    label: tab.studio.tr("label.shadow", "Shadow")
    hint: tab.studio.tr("label.shadowHint", "")
    checked: tab.look.shadow
    onToggled: tab.studio.engine.updateField("shadow", !tab.look.shadow, tab.studio.screenTarget)
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "shadowStrength"
    visible: !tab.look.hasArt && tab.look.shadow
    label: tab.studio.tr("label.shadowStrength", "Shadow depth")
    valueText: tab.studio.percent(tab.look.shadowStrength)
    minimum: 0.1
    maximum: 1.0
    step: 0.05
    integer: false
    value: tab.look.shadowStrength
    onChangedValue: function(v) { tab.studio.engine.updateField("shadowStrength", v, tab.studio.screenTarget) }
  }

  StudioToggleRow {
    studio: tab.studio
    navKey: "blur"
    label: tab.studio.sharedLabel(tab.studio.tr("label.blur", "Glass blur"))
    hint: tab.studio.tr("label.blurHint", "")
    // The bars are blurred now, or would be if a display wore this skin.
    checked: tab.look.blur || (!!tab.studio.engine && tab.studio.engine.blurActive)
    onToggled: tab.studio.engine.setBlur(!checked, tab.studio.screenTarget)
  }

  StudioChoiceRow {
    studio: tab.studio
    navKey: "bezel"
    visible: !tab.look.hasArt
    label: tab.studio.tr("section.bezel", "Bezel")
    value: tab.look.bezel
    options: [
      { value: "none", label: tab.studio.tr("bezel.none", "Flat") },
      { value: "raised", label: tab.studio.tr("bezel.raised", "Raised") },
      { value: "inset", label: tab.studio.tr("bezel.inset", "Inset") },
      { value: "ridge", label: tab.studio.tr("bezel.ridge", "Ridge") },
      { value: "glass", label: tab.studio.tr("bezel.glass", "Glass") }
    ]
    onPicked: function(v) { tab.studio.engine.updateField("bezel", v, tab.studio.screenTarget) }
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "bezelStrength"
    visible: !tab.look.hasArt && tab.look.bezel !== "none"
    label: tab.studio.tr("label.bezelStrength", "Bezel depth")
    valueText: tab.studio.percent(tab.look.bezelStrength)
    minimum: 0.15
    maximum: 1.0
    step: 0.05
    integer: false
    value: tab.look.bezelStrength
    onChangedValue: function(v) { tab.studio.engine.updateField("bezelStrength", v, tab.studio.screenTarget) }
  }

  Text {
    visible: tab.look.hasArt
    x: Style.spacing.rowPaddingX
    width: parent.width - Style.spacing.rowPaddingX * 2
    textFormat: Text.PlainText
    wrapMode: Text.WordWrap
    text: tab.studio.tr("hint.artSurface", "For borders, shadows and bezels, choose Skins → Artwork only → Clean.")
    color: tab.studio.dimFg
    font.family: Style.font.family
    font.pixelSize: Style.font.caption
  }
}
