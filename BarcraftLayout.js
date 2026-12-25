// Barcraft-owned layout helpers, kept separate from upstream
// BarModel.js so Omarchy bar syncs leave BarModel.js untouched.

var sections = ["left", "centerBegin", "center", "centerEnd", "tray", "right"]

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function entryId(entry) {
  if (typeof entry === "string") return entry.trim()
  if (entry && typeof entry === "object" && typeof entry.id === "string") return entry.id.trim()
  return ""
}

// Where the Studio button can be reached in a layout. An entry in the tray
// drawer only counts while the tray itself is on the bar; without it the
// drawer is never drawn and the button is unreachable.
function studioButtonPlacement(layout, widgetId) {
  var out = { found: false, reachable: false, section: "", index: -1 }
  if (!isPlainObject(layout)) return out
  var trayOnBar = false
  for (var s = 0; s < sections.length; s++) {
    var list = layout[sections[s]]
    if (!Array.isArray(list)) continue
    for (var i = 0; i < list.length; i++) {
      var id = entryId(list[i])
      if (id === "omarchy.tray" && sections[s] !== "tray") trayOnBar = true
      if (id === widgetId && !out.found) {
        out.found = true
        out.section = sections[s]
        out.index = i
      }
    }
  }
  out.reachable = out.found && (out.section !== "tray" || trayOnBar)
  return out
}

// Ensures the Barcraft Studio button sits in `bar.layout` on a genuine first
// run (when `bar.barcraft` does not exist yet), sets
// `bar.barcraft.studioButtonPlaced = true`, and never re-adds a button the
// user later removed or an existing 0.7 user intentionally took off the bar.
// Pass `{ force: true }` for an explicit `restoreButton` request, which also
// moves a button stranded in the drawer of a tray that is gone.
// `fallbackLayout` (an object, or a function returning one) is Omarchy's stock
// layout, read only when `bar.layout` is missing; without it nothing is
// written, so a missing layout is never replaced by a partial one.
// Returns the mutated `config` when a change was made, or `null` when nothing
// needed to change.
function placeStudioButton(config, id, fallbackLayout, options) {
  var widgetId = String(id || "").trim()
  if (!isPlainObject(config) || !widgetId) return null
  var force = !!(options && options.force)
  var bar = isPlainObject(config.bar) ? config.bar : null
  var hasBarcraft = !!(bar && isPlainObject(bar.barcraft))
  var alreadyFlagged = hasBarcraft && bar.barcraft.studioButtonPlaced === true

  function cloneLayout(source) {
    var out = {}
    for (var s = 0; s < sections.length; s++) {
      var name = sections[s]
      var entries = source && Array.isArray(source[name]) ? source[name] : []
      var copy = []
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i]
        copy.push(e && typeof e === "object" ? JSON.parse(JSON.stringify(e)) : e)
      }
      out[name] = copy
    }
    return out
  }

  function markPlaced() {
    if (!isPlainObject(bar.barcraft)) bar.barcraft = {}
    bar.barcraft.studioButtonPlaced = true
  }

  if (!force) {
    if (alreadyFlagged) return null
    if (hasBarcraft) {
      bar.barcraft.studioButtonPlaced = true
      return config
    }
  }

  var layoutMissing = !bar || !isPlainObject(bar.layout) || Object.keys(bar.layout).length === 0
  var placement = layoutMissing ? { found: false, reachable: false } : studioButtonPlacement(bar.layout, widgetId)

  if (placement.reachable) {
    if (alreadyFlagged) return null
    markPlaced()
    return config
  }

  if (layoutMissing) {
    var stock = typeof fallbackLayout === "function" ? fallbackLayout() : fallbackLayout
    if (!isPlainObject(stock)) return null
    if (!bar) {
      config.bar = {}
      bar = config.bar
    }
    bar.layout = cloneLayout(stock)
    placement = studioButtonPlacement(bar.layout, widgetId)
    if (placement.reachable) {
      markPlaced()
      return config
    }
  }

  // Found only in the drawer of a tray that is gone: move it out.
  if (placement.found) bar.layout[placement.section].splice(placement.index, 1)
  if (!Array.isArray(bar.layout.right)) bar.layout.right = []
  bar.layout.right.push({ id: widgetId })
  markPlaced()
  return config
}

// A centered clock can have different numbers of widgets on either side.
// Reserve its actual reach in each direction, including the gaps between
// island surfaces. With no center, the two outside groups share one span.
function fittedLength(room, percent, start, end, before, after, gap) {
  var requested = Math.round(room * percent / 100)
  var minimum = before + after > 0
    ? 2 * Math.max(start + gap + before, end + gap + after)
    : start + gap + end
  return Math.min(room, Math.max(requested, Math.ceil(minimum)))
}

// Omarchy keeps some background services to its own bar. On a replacement bar
// these panels of Omarchy's go without one, and so does every third-party
// widget whose plugin brings its own service along.
var PANEL_SERVICES = {
  "omarchy.power": "omarchy.battery",
  "omarchy.agents": "omarchy.local-models"
}

function panelService(widgetId) {
  return Object.prototype.hasOwnProperty.call(PANEL_SERVICES, widgetId) ? PANEL_SERVICES[widgetId] : ""
}

function withoutService(service) {
  if (service === "omarchy.battery") return "no battery history (omacom/omarchy#21626)"
  if (service === "omarchy.local-models") return "no local models"
  return "can't reach its background service and may miss data (omacom/omarchy#13194)"
}

// The doctor's lines about the widgets on the bar. Each one is { id, loaded,
// unreachable }: whether it loaded, and the service it can't reach, or "".
function widgetReport(widgets) {
  var lost = []
  var limits = []
  for (var i = 0; i < widgets.length; i++) {
    var widget = widgets[i]
    if (!widget.loaded) lost.push(widget.id)
    else if (widget.unreachable) limits.push("  " + widget.id + ": " + withoutService(widget.unreachable))
  }
  var lines = ["Widgets on the bar: " + widgets.length + (lost.length ? ", not loaded: " + lost.join(", ") : ", all loaded")]
  if (limits.length) lines.push("Only complete on Omarchy's own bar:")
  return lines.concat(limits)
}

if (typeof module !== "undefined") {
  module.exports = {
    fittedLength: fittedLength,
    panelService: panelService,
    placeStudioButton: placeStudioButton,
    studioButtonPlacement: studioButtonPlacement,
    widgetReport: widgetReport
  }
}
