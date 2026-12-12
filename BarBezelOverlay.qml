import QtQuick

// Tactile 3D bezel / bevel overlay for bar surfaces and island pills.
// Lazily instantiates a static Canvas only while a bezel style is active,
// zero per-frame overhead and zero Canvas allocation when bezel is "none".
Item {
  id: root

  property string bezelStyle: "none" // none | raised | inset | ridge | glass
  property real strength: 0.75
  property real radius: 0
  property color accentColor: "#ffffff"
  property bool vertical: false

  readonly property bool bezelActive: bezelStyle !== "" && bezelStyle !== "none" && width > 2 && height > 2
  readonly property bool canvasLoaded: bezelLoader.item !== null
  visible: bezelActive

  Loader {
    id: bezelLoader
    anchors.fill: parent
    // visible is the effective one: a Canvas loaded under a hidden parent
    // would never paint once shown, so load only while actually on screen.
    active: root.bezelActive && root.visible
    sourceComponent: bezelComponent
  }

  Component {
    id: bezelComponent

    Canvas {
      id: bezelCanvas
      anchors.fill: parent
      renderStrategy: Canvas.Cooperative

      Component.onCompleted: if (width > 2 && height > 2) requestPaint()
      onWidthChanged: if (width > 2 && height > 2) requestPaint()
      onHeightChanged: if (width > 2 && height > 2) requestPaint()

      Connections {
        target: root
        function onBezelStyleChanged() { bezelCanvas.requestPaint() }
        function onStrengthChanged() { bezelCanvas.requestPaint() }
        function onRadiusChanged() { bezelCanvas.requestPaint() }
        function onAccentColorChanged() { bezelCanvas.requestPaint() }
        function onVerticalChanged() { bezelCanvas.requestPaint() }
      }

      function roundedRectPath(ctx, x, y, w, h, r) {
        var cr = Math.max(0, Math.min(r, w / 2, h / 2))
        ctx.beginPath()
        ctx.moveTo(x + cr, y)
        ctx.lineTo(x + w - cr, y)
        if (cr > 0) ctx.arcTo(x + w, y, x + w, y + cr, cr)
        ctx.lineTo(x + w, y + h - cr)
        if (cr > 0) ctx.arcTo(x + w, y + h, x + w - cr, y + h, cr)
        ctx.lineTo(x + cr, y + h)
        if (cr > 0) ctx.arcTo(x, y + h, x, y + h - cr, cr)
        ctx.lineTo(x, y + cr)
        if (cr > 0) ctx.arcTo(x, y, x + cr, y, cr)
        ctx.closePath()
      }

      onPaint: {
        if (!root.bezelActive || width <= 2 || height <= 2) return
        var ctx = getContext("2d")
        ctx.clearRect(0, 0, width, height)

      var w = width
      var h = height
      var vert = root.vertical && h > w * 1.2
      var minor = Math.min(w, h)
      var r = Math.max(0, Math.min(root.radius, minor / 2))
      var s = Math.max(0.1, Math.min(1.0, root.strength))
      var style = root.bezelStyle

      ctx.save()
      roundedRectPath(ctx, 0, 0, w, h, r)
      ctx.clip()

      if (style === "raised" || style === "inset") {
        var raised = (style === "raised")
        // Keep bevel shading tightly confined to the outer chamfer perimeter so
        // the center icon & text lane stays uniform and high-contrast.
        var topWash = raised ? ("rgba(255,255,255," + (0.24 * s).toFixed(3) + ")") : ("rgba(0,0,0," + (0.36 * s).toFixed(3) + ")")
        var botWash = raised ? ("rgba(0,0,0," + (0.34 * s).toFixed(3) + ")") : ("rgba(255,255,255," + (0.22 * s).toFixed(3) + ")")
        var topRim = raised ? ("rgba(255,255,255," + (0.42 * s).toFixed(3) + ")") : ("rgba(0,0,0," + (0.56 * s).toFixed(3) + ")")
        var botRim = raised ? ("rgba(0,0,0," + (0.52 * s).toFixed(3) + ")") : ("rgba(255,255,255," + (0.34 * s).toFixed(3) + ")")
        var leadBand = Math.min(5, Math.max(2.5, minor * 0.15))
        var trailBand = Math.min(5.5, Math.max(2.5, minor * 0.17))

        if (vert) {
          var leftGrad = ctx.createLinearGradient(0, 0, leadBand, 0)
          leftGrad.addColorStop(0, topWash)
          leftGrad.addColorStop(1, "rgba(0,0,0,0)")
          ctx.fillStyle = leftGrad
          ctx.fillRect(0, 0, leadBand, h)

          var rightGrad = ctx.createLinearGradient(w - trailBand, 0, w, 0)
          rightGrad.addColorStop(0, "rgba(0,0,0,0)")
          rightGrad.addColorStop(1, botWash)
          ctx.fillStyle = rightGrad
          ctx.fillRect(w - trailBand, 0, trailBand, h)
        } else {
          // Top directional bevel catch-light / recessed shadow
          var topGrad = ctx.createLinearGradient(0, 0, 0, leadBand)
          topGrad.addColorStop(0, topWash)
          topGrad.addColorStop(1, "rgba(0,0,0,0)")
          ctx.fillStyle = topGrad
          ctx.fillRect(0, 0, w, leadBand)

          // Bottom directional bevel shadow / catch-light
          var botGrad = ctx.createLinearGradient(0, h - trailBand, 0, h)
          botGrad.addColorStop(0, "rgba(0,0,0,0)")
          botGrad.addColorStop(1, botWash)
          ctx.fillStyle = botGrad
          ctx.fillRect(0, h - trailBand, w, trailBand)
        }

        // Crisp 1.25px chamfered top/left & bottom/right rim strokes right at the outer edge
        ctx.lineWidth = 1.25
        ctx.strokeStyle = topRim
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(0, h)
        ctx.lineTo(0, 0)
        ctx.lineTo(w, 0)
        ctx.closePath()
        ctx.clip()
        roundedRectPath(ctx, 0.75, 0.75, w - 1.5, h - 1.5, Math.max(0, r - 0.75))
        ctx.stroke()
        ctx.restore()

        ctx.strokeStyle = botRim
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(w, 0)
        ctx.lineTo(w, h)
        ctx.lineTo(0, h)
        ctx.closePath()
        ctx.clip()
        roundedRectPath(ctx, 0.75, 0.75, w - 1.5, h - 1.5, Math.max(0, r - 0.75))
        ctx.stroke()
        ctx.restore()
      } else if (style === "ridge") {
        // Machined double-ring metallic ridge
        ctx.lineWidth = 1.5
        ctx.strokeStyle = "rgba(0,0,0," + (0.62 * s).toFixed(3) + ")"
        roundedRectPath(ctx, 0.75, 0.75, w - 1.5, h - 1.5, Math.max(0, r - 0.75))
        ctx.stroke()

        ctx.lineWidth = 1.25
        var ridgeGrad = vert ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(0, 0, 0, h)
        ridgeGrad.addColorStop(0, "rgba(255,255,255," + (0.50 * s).toFixed(3) + ")")
        ridgeGrad.addColorStop(0.5, "rgba(255,255,255," + (0.14 * s).toFixed(3) + ")")
        ridgeGrad.addColorStop(1, "rgba(255,255,255," + (0.32 * s).toFixed(3) + ")")
        ctx.strokeStyle = ridgeGrad
        roundedRectPath(ctx, 2.5, 2.5, w - 5, h - 5, Math.max(0, r - 2.5))
        ctx.stroke()
      } else if (style === "glass") {
        // Liquid-glass leading specular crescent + luminous rim
        var sheenBand = Math.max(3, minor * 0.24)
        var sheen = vert ? ctx.createLinearGradient(0, 0, sheenBand, 0) : ctx.createLinearGradient(0, 0, 0, sheenBand)
        sheen.addColorStop(0, "rgba(255,255,255," + (0.46 * s).toFixed(3) + ")")
        sheen.addColorStop(0.55, "rgba(255,255,255," + (0.08 * s).toFixed(3) + ")")
        sheen.addColorStop(1, "rgba(255,255,255,0)")
        ctx.fillStyle = sheen
        if (vert) ctx.fillRect(0, 0, sheenBand, h)
        else ctx.fillRect(0, 0, w, sheenBand)

        // A cool, narrow reflected edge opposite the white highlight.
        var bounce = Math.max(2, minor * 0.13)
        var reflection = vert ? ctx.createLinearGradient(w - bounce, 0, w, 0) : ctx.createLinearGradient(0, h - bounce, 0, h)
        reflection.addColorStop(0, "transparent")
        reflection.addColorStop(1, Qt.rgba(root.accentColor.r, root.accentColor.g, root.accentColor.b, 0.40 * s))
        ctx.fillStyle = reflection
        if (vert) ctx.fillRect(w - bounce, 0, bounce, h)
        else ctx.fillRect(0, h - bounce, w, bounce)

        var rim = vert ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(0, 0, 0, h)
        rim.addColorStop(0, "rgba(255,255,255," + (0.48 * s).toFixed(3) + ")")
        rim.addColorStop(0.45, "rgba(255,255,255," + (0.08 * s).toFixed(3) + ")")
        rim.addColorStop(1, "rgba(255,255,255," + (0.24 * s).toFixed(3) + ")")
        ctx.lineWidth = 1.25
        ctx.strokeStyle = rim
        roundedRectPath(ctx, 0.75, 0.75, w - 1.5, h - 1.5, Math.max(0, r - 0.75))
        ctx.stroke()
      }

      ctx.restore()
      }
    }
  }
}
