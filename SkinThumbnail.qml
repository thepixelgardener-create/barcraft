import QtQuick
import QtQuick.Effects
import qs.Commons
import qs.Commons as Commons

// A small drawing of a skin on a strip of desktop, built from the skin's own
// values (mode, margins, corners, opacity, fill, border, shadow, widget
// style) and the live theme, so every card shows what picking it would do.
Item {
  id: thumb

  property var skin: null
  property var paletteMap: ({})
  // Draw Omarchy's own bar (the Omarchy standard tile).
  property bool standard: false
  property bool barTransparent: false
  property bool barGlassy: false
  // A floating bar sits in the middle of this much desktop, from the top.
  property real room: height

  readonly property real k: 0.42

  SkinLook {
    id: tl
    skin: thumb.skin
    paletteMap: thumb.paletteMap
    barGlassy: thumb.barGlassy
    standard: thumb.standard
  }

  // From the resolved pixels, so "auto" draws with this desktop's own
  // Hyprland rounding and gaps.
  readonly property real barH: Math.max(9, Math.round(tl.barSizePx * k))
  readonly property real sideRoom: tl.mode === "edge" ? 0 : Math.max(3, Math.round(tl.sidePx * k) + 3)
  readonly property real sideGap: sideRoom + Math.round((width - sideRoom * 2) * (100 - tl.widthPercent) / 200)
  readonly property real barRadius: Math.min(barH / 2, tl.radiusPx * k)
  readonly property color ink: tl.effectiveForeground

  clip: true

  // The desktop behind the bar: a wash from the theme's background toward its
  // accent, so a see-through skin reads as see-through.
  Rectangle {
    anchors.fill: parent
    radius: Math.max(0, Style.cornerRadius - 2)
    gradient: Gradient {
      orientation: Gradient.Horizontal
      GradientStop { position: 0.0; color: Qt.lighter(Commons.Color.background, 1.5) }
      GradientStop { position: 1.0; color: Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.45) }
    }
  }

  component MiniSurface: Item {
    id: mini
    property real r: thumb.barRadius

    RectangularShadow {
      anchors.fill: parent
      visible: tl.shadow
      radius: mini.r
      offset: Qt.vector2d(0, 1.5)
      blur: 4 + 4 * tl.shadowStrength
      color: Qt.rgba(0, 0, 0, 0.25 + 0.35 * tl.shadowStrength)
    }

    Rectangle {
      anchors.fill: parent
      radius: mini.r
      color: (tl.gradientActive || (thumb.standard && thumb.barTransparent)) ? "transparent" : tl.surfaceColor
      border.width: tl.borderWidth > 0 && tl.borderRole !== "none" && tl.mode !== "edge"
        ? Math.min(2, Math.max(1, Math.round(tl.borderWidth * 0.7))) : 0
      border.color: tl.borderRole === "hyprland" ? tl.surfaceBorderSpec.color : tl.borderPreviewColor

      Rectangle {
        visible: tl.gradientActive
        anchors.fill: parent
        anchors.margins: parent.border.width
        radius: Math.max(0, parent.radius - parent.border.width)
        gradient: Gradient {
          orientation: Gradient.Horizontal
          GradientStop { position: 0.0; color: tl.surfaceColor }
          GradientStop { position: 1.0; color: tl.gradientColor }
        }
      }

      // Lightweight pure-QML bezel cue (zero extra Canvas allocations across the card grid).
      Rectangle {
        visible: tl.bezel === "raised" || tl.bezel === "inset" || tl.bezel === "glass"
        anchors.fill: parent
        anchors.margins: parent.border.width
        radius: Math.max(0, parent.radius - parent.border.width)
        gradient: Gradient {
          orientation: Gradient.Vertical
          GradientStop {
            position: 0.0
            color: tl.bezel === "inset"
              ? Qt.rgba(0, 0, 0, 0.42 * tl.bezelStrength)
              : Qt.rgba(1, 1, 1, (tl.bezel === "glass" ? 0.36 : 0.34) * tl.bezelStrength)
          }
          GradientStop {
            position: tl.bezel === "glass" ? 0.52 : 0.45
            color: "transparent"
          }
          GradientStop {
            position: 1.0
            color: tl.bezel === "raised"
              ? Qt.rgba(0, 0, 0, 0.42 * tl.bezelStrength)
              : (tl.bezel === "inset"
                ? Qt.rgba(1, 1, 1, 0.24 * tl.bezelStrength)
                : Qt.rgba(1, 1, 1, 0.14 * tl.bezelStrength))
          }
        }
      }

      Rectangle {
        visible: tl.bezel === "ridge" || tl.bezel === "glass"
        anchors.fill: parent
        anchors.margins: tl.bezel === "ridge" ? 1.5 : 0.5
        radius: Math.max(0, parent.radius - anchors.margins)
        color: "transparent"
        border.width: 1
        border.color: Qt.rgba(1, 1, 1, (tl.bezel === "ridge" ? 0.34 : 0.28) * tl.bezelStrength)
      }
    }

    // Editorial's rule along the bottom edge.
    Rectangle {
      visible: tl.mode === "edge" && tl.borderWidth > 0 && tl.borderRole !== "none"
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.bottom: parent.bottom
      height: 1
      color: tl.borderPreviewColor
    }
  }

  // A widget: a dot, on a pill or chip when the skin draws them.
  component MiniWidget: Item {
    property real w: Math.max(4, Math.round(thumb.barH * 0.34))
    property color dot: Qt.rgba(thumb.ink.r, thumb.ink.g, thumb.ink.b, 0.7)
    width: tl.widgetStyle === "plain" ? w : w + 6
    height: thumb.barH

    Rectangle {
      visible: tl.widgetStyle !== "plain"
      anchors.centerIn: parent
      width: parent.width
      height: Math.max(5, parent.height - 4)
      radius: tl.widgetStyle === "pills" ? height / 2 : 1.5
      color: Qt.rgba(thumb.ink.r, thumb.ink.g, thumb.ink.b, 0.12)
      border.width: tl.widgetStyle === "chips" ? 1 : 0
      border.color: Qt.rgba(thumb.ink.r, thumb.ink.g, thumb.ink.b, 0.2)
    }

    Rectangle {
      anchors.centerIn: parent
      width: parent.w
      height: Math.max(2, Math.round(thumb.barH * 0.22))
      radius: height / 2
      color: parent.dot
    }
  }

  // Auto-hide reveal hairline cue along the screen edge.
  Rectangle {
    visible: tl.autoHide && tl.accentHairline
    x: Math.round((thumb.width - width) / 2)
    y: 1
    width: Math.round(thumb.width * 0.36)
    height: 1.5
    radius: 0.75
    color: tl.resolvedAccent
    opacity: 0.92
  }

  Item {
    id: barArea
    x: thumb.sideGap
    y: Math.max(tl.autoHide ? 4 : 0, tl.mode === "edge" ? 0 : Math.round((thumb.room - height) / 2))
    Behavior on y { NumberAnimation { duration: Style.duration(140); easing.type: Easing.OutCubic } }
    width: thumb.width - thumb.sideGap * 2
    height: thumb.barH
    opacity: tl.autoHide ? 0.56 : 1.0

    // Crafted art & signature textures draw themselves (lazy: 0 Canvases for non-art skins).
    BarArtLayer {
      id: artPreview
      anchors.fill: parent
      art: tl.hasArt ? tl.art : "none"
      themeTint: tl.themeTint
      customBackground: tl.customBackgroundHex
      customAccent: tl.customAccentHex
      contrast: tl.contrast
      backgroundAlpha: tl.effectiveAlpha
      cornerRadius: thumb.barRadius
    }

    MiniSurface {
      visible: !tl.hasArt && tl.mode !== "islands"
      anchors.fill: parent
      r: tl.mode === "edge" ? 0 : thumb.barRadius
    }

    MiniSurface {
      visible: !tl.hasArt && tl.mode === "islands" && leftDots.visible
      x: 0
      width: leftDots.width + 8
      height: parent.height
    }

    MiniSurface {
      visible: !tl.hasArt && tl.mode === "islands"
      x: Math.round((parent.width - width) / 2)
      width: centerDots.width + 10
      height: parent.height
    }

    MiniSurface {
      visible: !tl.hasArt && tl.mode === "islands" && rightDots.visible
      x: parent.width - width
      width: rightDots.width + 8
      height: parent.height
    }

    // Short previews can fit the central widget alone. Avoid painting the
    // side groups over it or over the artwork at either end.
    readonly property int leftPad: tl.hasArt ? Math.max(5, (artPreview.isTextureArt ? artPreview.startInset : 8) + 4)
      : (tl.mode === "islands" ? 4 : 5)
    readonly property int rightPad: tl.hasArt ? Math.max(5, (artPreview.isTextureArt ? artPreview.endInset : 8) + 4)
      : (tl.mode === "islands" ? 4 : 5)
    // Islands also need room for the edges of their pills, and a gap.
    readonly property real sideSpace: (width - centerDots.width) / 2 - (tl.mode === "islands" && !tl.hasArt ? 12 : 2)
    readonly property real dotWidth: Math.max(4, Math.round(thumb.barH * 0.34)) + (tl.widgetStyle === "plain" ? 0 : 6)
    readonly property real room: sideSpace - Math.max(leftPad, rightPad)

    Row {
      id: leftDots
      visible: barArea.room >= barArea.dotWidth
      x: barArea.leftPad
      spacing: 2
      MiniWidget { dot: tl.hasArt ? Qt.rgba(thumb.ink.r, thumb.ink.g, thumb.ink.b, 0.85) : tl.resolvedAccent }
      MiniWidget { visible: barArea.room >= barArea.dotWidth * 2 + leftDots.spacing }
    }

    Row {
      id: centerDots
      visible: width <= parent.width
      anchors.horizontalCenter: parent.horizontalCenter
      MiniWidget { w: Math.round(thumb.barH * 1.1) }
    }

    Row {
      id: rightDots
      visible: barArea.room >= barArea.dotWidth
      anchors.right: parent.right
      anchors.rightMargin: barArea.rightPad
      spacing: 2
      MiniWidget {}
      MiniWidget { visible: barArea.room >= barArea.dotWidth * 2 + rightDots.spacing }
      MiniWidget { visible: barArea.room >= barArea.dotWidth * 3 + rightDots.spacing * 2 }
    }
  }
}
