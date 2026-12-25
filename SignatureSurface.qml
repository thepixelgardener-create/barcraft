import QtQuick
import "SkinParser.js" as Skins

// Only packaged, registered art is addressable. Clip before scaling so only
// the middle of the strip stretches along the bar, including on side bars.
Item {
  id: surface
  required property string art
  property bool vertical: false
  property color tint: "transparent"
  property real cornerRadius: 0

  readonly property var meta: Skins.textureArtMeta(art)
  readonly property url texture: meta ? Qt.resolvedUrl("assets/skins/" + art + ".png") : ""
  readonly property int cap: meta ? meta.cap : 0
  readonly property bool ready: start.status === Image.Ready && middle.status === Image.Ready && end.status === Image.Ready
    && startMark.loaded && endMark.loaded
  visible: meta !== null

  Item {
    id: strip
    anchors.centerIn: parent
    width: surface.vertical ? parent.height : parent.width
    height: surface.vertical ? parent.width : parent.height
    rotation: surface.vertical ? 90 : 0
    readonly property int capPx: Math.min(Skins.endLimit(width), Math.round(height * surface.cap / Skins.TEXTURE_HEIGHT))

    Image {
      id: start
      width: strip.capPx
      height: strip.height
      source: surface.texture
      // Retro 82 uses the plain graphite cap at both ends.
      mirror: !!surface.meta && !!surface.meta.mirrorEnd
      sourceClipRect: mirror ? end.sourceClipRect : Qt.rect(0, 0, surface.cap, Skins.TEXTURE_HEIGHT)
      mipmap: true
    }
    Image {
      id: middle
      readonly property int span: Skins.TEXTURE_WIDTH - surface.cap * 2
      // A gallery tile squeezes the length far more than the height, and
      // mipmaps would blur the frame away with it. Loaded at the height it is
      // drawn, the image needs none.
      readonly property bool squeezed: height > 0 && width * Skins.TEXTURE_HEIGHT * 2 < height * span
      readonly property real zoom: squeezed ? Math.min(1, height * Screen.devicePixelRatio / Skins.TEXTURE_HEIGHT) : 1
      x: strip.capPx
      width: Math.max(0, strip.width - strip.capPx * 2)
      height: strip.height
      source: surface.texture
      sourceSize.width: Math.round(Skins.TEXTURE_WIDTH * zoom)
      sourceClipRect: Qt.rect(surface.cap * zoom, 0, span * zoom, Skins.TEXTURE_HEIGHT * zoom)
      mipmap: !squeezed
    }
    Image {
      id: end
      x: strip.width - strip.capPx
      width: strip.capPx
      height: strip.height
      source: surface.texture
      sourceClipRect: Qt.rect(Skins.TEXTURE_WIDTH - surface.cap, 0, surface.cap, Skins.TEXTURE_HEIGHT)
      mipmap: true
    }
    // Deepen the center of the pearl glass while leaving the translucent
    // highlights and the silhouette of the original texture intact.
    Loader {
      anchors.fill: parent
      active: surface.art === "ethereal"
      sourceComponent: Rectangle {
        radius: height / 2
        gradient: Gradient {
          orientation: Gradient.Horizontal
          GradientStop { position: 0.0; color: "#b3254267" }
          GradientStop { position: 0.32; color: "#bb202440" }
          GradientStop { position: 0.68; color: "#c4282a52" }
          GradientStop { position: 1.0; color: "#b3503764" }
        }
        border.width: 1
        border.color: "#99e4ebff"
      }
    }

    // Only the two packaged marks registered for this skin can be loaded.
    // The width follows the widget inset, never the stretched center.
    component EndMark: Image {
      required property bool trailing
      readonly property string mark: !surface.meta ? ""
        : ((trailing ? surface.meta.endMark : surface.meta.startMark) || "")
      readonly property bool loaded: !mark || status === Image.Ready
      readonly property real units: !surface.meta ? 0 : (trailing ? surface.meta.right : surface.meta.left)
      width: Math.min(Skins.endLimit(strip.width), Math.round(strip.height * units / 30))
      height: strip.height
      x: trailing ? strip.width - width : 0
      mirror: trailing
      source: mark ? Qt.resolvedUrl("assets/skins/details/" + mark + ".svg") : ""
      // Keep mountain silhouettes on the horizon when a small cap shrinks.
      verticalAlignment: surface.art === "last-horizon" ? Image.AlignBottom : Image.AlignVCenter
      opacity: surface.art === "fugue" || surface.art === "golden-spiral" ? 0.74 : 1
      sourceSize.height: 128
      mipmap: true
      fillMode: Image.PreserveAspectFit
    }

    EndMark { id: startMark; trailing: false }
    EndMark { id: endMark; trailing: true }

    Rectangle {
      anchors.fill: parent
      radius: surface.meta
        ? Math.min((surface.meta.radius === undefined ? 6 : surface.meta.radius) * height / 30, height / 2)
        : Math.min(surface.cornerRadius, height / 2)
      color: surface.tint
    }
  }
}
