import QtQuick

// English, from the plugin's own catalog. Reading it takes the
// QML_XHR_ALLOW_FILE_READ that tests/qt.sh sets.
QtObject {
  property var directory: ""
  readonly property var strings: {
    const request = new XMLHttpRequest()
    request.open("GET", directory + "/en.json", false)
    request.send()
    return JSON.parse(request.responseText)
  }
  function t(key) { return strings[key] || key }
}
