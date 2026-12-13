import QtQuick
import "kit/Theme"

// LAYOUT tab: mode, size, gaps, width, corners, icon size.
Column {
  id: tab

  required property var studio
  required property var look

  width: parent ? parent.width : 0
  spacing: Style.spacing.xxs

  StudioStandardHint { studio: tab.studio }

  StudioChoiceRow {
    studio: tab.studio
    navKey: "mode"
    label: tab.studio.tr("section.mode", "Bar style")
    value: tab.look.hasArt && tab.look.mode === "islands" ? "floating" : tab.look.mode
    // Artwork spans a continuous strip. Keep the saved islands mode for Clean.
    options: [
      { value: "edge", label: tab.studio.tr("mode.edge", "Edge") },
      { value: "floating", label: tab.studio.tr("mode.floating", "Floating") },
      { value: "islands", label: tab.studio.tr("mode.islands", "Islands") }
    ].slice(0, tab.look.hasArt ? 2 : 3)
    onPicked: function(v) { tab.studio.engine.updateField("mode", v, tab.studio.screenTarget) }
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "height"
    label: tab.look.vertical ? tab.studio.tr("label.width", "Width") : tab.studio.tr("label.height", "Height")
    autoAvailable: true
    isAuto: tab.look.heightAuto
    valueText: isAuto ? tab.studio.num(tab.look.barSizePx) + " px"
      : tab.studio.num(tab.look.skinHeight) + " px"
    minimum: 22
    maximum: 56
    step: 1
    value: tab.look.skinHeight
    onChangedValue: function(v) { tab.studio.engine.updateField("height", Math.round(v), tab.studio.screenTarget) }
    onAutoToggled: tab.studio.engine.updateField("height", isAuto ? tab.look.skinHeight : "auto", tab.studio.screenTarget)
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "edgeMargin"
    visible: tab.look.mode !== "edge"
    label: tab.studio.tr("label.edgeMargin", "Edge gap")
    autoAvailable: true
    isAuto: tab.look.edgeAuto
    valueText: isAuto ? tab.studio.num(tab.look.edgePx) + " px"
      : tab.studio.num(tab.look.edgeMargin) + " px"
    minimum: 0
    maximum: 24
    step: 1
    value: tab.look.edgeMargin
    onChangedValue: function(v) { tab.studio.engine.updateField("edgeMargin", Math.round(v), tab.studio.screenTarget) }
    onAutoToggled: tab.studio.engine.updateField("edgeMargin", isAuto ? tab.look.edgeMargin : "auto", tab.studio.screenTarget)
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "sideMargin"
    visible: tab.look.mode !== "edge"
    label: tab.studio.tr("label.sideMargin", "Side margin")
    autoAvailable: true
    isAuto: tab.look.sideAuto
    valueText: isAuto ? tab.studio.num(tab.look.sidePx) + " px"
      : tab.studio.num(tab.look.sideMargin) + " px"
    minimum: 0
    maximum: 48
    step: 1
    value: tab.look.sideMargin
    onChangedValue: function(v) { tab.studio.engine.updateField("sideMargin", Math.round(v), tab.studio.screenTarget) }
    onAutoToggled: tab.studio.engine.updateField("sideMargin", isAuto ? tab.look.sideMargin : "auto", tab.studio.screenTarget)
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "width"
    visible: tab.look.mode !== "edge"
    label: tab.look.vertical ? tab.studio.tr("label.height", "Height") : tab.studio.tr("label.width", "Width")
    valueText: tab.studio.num(tab.look.widthPercent) + "%"
    minimum: 30
    maximum: 100
    step: 5
    value: tab.look.widthPercent
    onChangedValue: function(v) { tab.studio.engine.updateField("width", Math.round(v), tab.studio.screenTarget) }
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "radius"
    visible: tab.look.mode !== "edge" && (!tab.look.hasArt || tab.look.art === "matrix")
    label: tab.studio.tr("label.radius", "Corners")
    autoAvailable: true
    isAuto: tab.look.radiusAuto
    valueText: tab.studio.num(Math.min(maximum, isAuto ? tab.look.radiusPx : tab.look.radius)) + " px"
    minimum: 0
    maximum: tab.look.art === "matrix" ? 2 : 28
    step: 1
    value: Math.min(maximum, tab.look.radius)
    onChangedValue: function(v) { tab.studio.engine.updateField("radius", Math.round(v), tab.studio.screenTarget) }
    onAutoToggled: tab.studio.engine.updateField("radius", isAuto ? Math.min(maximum, tab.look.radius) : "auto", tab.studio.screenTarget)
  }

  StudioSliderRow {
    studio: tab.studio
    navKey: "iconScale"
    label: tab.studio.sharedLabel(tab.studio.tr("label.iconScale", "Icon size"))
    valueText: tab.studio.percent(tab.studio.engine ? tab.studio.engine.look.iconScale : 1)
    minimum: 0.8
    maximum: 1.5
    step: 0.05
    integer: false
    value: tab.studio.engine ? tab.studio.engine.look.iconScale : 1
    onChangedValue: function(v) { tab.studio.engine.setSharedIconScale(v) }
  }
}
