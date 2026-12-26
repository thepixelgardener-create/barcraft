import QtQuick

QtObject {
  property string path: ""
  property bool preload: true
  property bool blockLoading: false
  property bool blockAllReads: false
  property bool watchChanges: false
  property bool printErrors: true
  signal loaded()
  signal loadFailed(int error)
  signal fileChanged()

  function text() { return path in Computer.files ? Computer.files[path] : "" }
  function reload() { if (path in Computer.files) loaded(); else loadFailed(1) }
  onPathChanged: if (preload && path) Qt.callLater(reload)
}
