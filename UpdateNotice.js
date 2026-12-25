.pragma library

// The installed version last announced (BarcraftIntegrations.qml). A library is
// shared by every bar the shell builds, so a bar that is built again doesn't
// announce the same update twice.
var _announced = ""

function isNews(version) {
  if (version === _announced) return false
  _announced = version
  return true
}
