pragma Singleton
import QtQuick
import Quickshell.Io

QtObject {
  property var screens: [{ name: "DP-1" }, { name: "DP-2" }]
  function env(name) { return name === "HOME" ? "/home/test" : "" }
  function execDetached(command) {
    Computer.run(Array.isArray(command) ? command : command.command, "")
  }
}
