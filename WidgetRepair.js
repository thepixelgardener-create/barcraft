.pragma library

// How soon WidgetRepair.qml may ask for another rescan. A library is shared by
// every bar the shell builds, so this holds even if a rescan itself were to
// rebuild the bar: repairs that work are never held back, and ones that lead
// nowhere soon become rare.

var QUICK_RESCANS = 5
var REST_MS = 30000

// Rescans since one last brought a widget back, and when the latest was.
var _futile = 0
var _latest = 0

// Milliseconds until another rescan is allowed; 0 when one is allowed now.
function waitFor(now) {
  var since = now - _latest
  // Below zero when the clock was set back.
  return _futile < QUICK_RESCANS || since < 0 || since >= REST_MS ? 0 : REST_MS - since
}

function asked(now) {
  _futile++
  _latest = now
}

function worked() {
  _futile = 0
}
