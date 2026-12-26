import QtQuick
import "WidgetRepair.js" as Limit

// Fills the bar again after Omarchy hands it a widget list without components.
//
// The shell owns the widgets' components and gives a replacement bar a copy of
// its list. When a bar goes away, Qt marks the components its Loaders used as
// deleted although they live on, and a copy made after that holds null in
// their place: every slot stays empty until the list is published again.
// Saving shell.json in place is enough to get there, because the file is empty
// for a moment and Omarchy swaps to its own bar and back
// (omacom/omarchy#12516, #22666). A plugin rescan publishes the list, and
// leaves panels, services and loaded widgets as they are.
Item {
  id: repair

  visible: false

  // The bar's widgets, each with a `moduleName` and a `componentMissing` flag.
  property var hosts: []
  // Asks Omarchy for a plugin rescan.
  property var rescanFn: null

  // A widget just put on the bar has no component either until it has
  // compiled, so nothing counts as lost until this long after the last change.
  property int settleMs: 400
  // How long a rescan gets to bring them back.
  property int recheckMs: 2000
  // Rescans spent on a widget that stays missing, as one whose own code fails
  // to load does.
  property int maxTries: 2

  // Rescans so far for each widget that is still missing.
  property var _tries: ({})

  // Call whenever a widget's component goes missing or arrives.
  function schedule() {
    if (!recheck.running) settle.restart()
  }

  function missingNames() {
    var names = []
    for (var i = 0; i < hosts.length; i++) {
      var host = hosts[i]
      if (host && host.componentMissing && names.indexOf(host.moduleName) === -1) names.push(host.moduleName)
    }
    return names
  }

  function check() {
    // Only what is missing now is carried over, so a widget that came back
    // starts afresh if it is ever lost again.
    var tries = {}
    var missing = missingNames()
    for (var i = 0; i < missing.length; i++) tries[missing[i]] = _tries[missing[i]] || 0
    for (var name in _tries) if (_tries[name] > 0 && !(name in tries)) Limit.worked()

    var worthTrying = missing.some(function(id) { return tries[id] < repair.maxTries })
    var now = Date.now()
    var wait = worthTrying ? Limit.waitFor(now) : 0
    if (worthTrying && wait === 0) {
      for (var j = 0; j < missing.length; j++) tries[missing[j]]++
      Limit.asked(now)
      console.warn("Barcraft: Omarchy handed over no component for " + missing.join(", ") + "; asking for a plugin rescan")
      if (rescanFn) rescanFn()
    }
    _tries = tries
    if (!worthTrying) return
    recheck.interval = wait || recheckMs
    recheck.restart()
  }

  Timer {
    id: settle
    interval: repair.settleMs
    onTriggered: repair.check()
  }

  // Looks again after a rescan, or once a postponed one is allowed.
  Timer {
    id: recheck
    onTriggered: repair.check()
  }
}
