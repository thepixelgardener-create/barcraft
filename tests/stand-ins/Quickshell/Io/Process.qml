import QtQuick

QtObject {
  id: process
  property var command: []
  property bool running: false
  property bool stdinEnabled: false
  property var stdout: null
  property string input: ""
  signal started()
  signal exited(int code, int status)

  function write(text) { input += text }
  onRunningChanged: {
    if (!running) return
    input = ""
    started()
    Qt.callLater(answer)
  }
  function answer() {
    const result = running ? Computer.run(command, input) : null
    if (!result) return
    if (stdout) stdout.receive(result.text || "")
    running = false
    exited(result.code, 0)
  }
}
