import QtQuick
import "kit/Theme"
import "kit/Ui" as O

// A settings row with a pick-one control (kit SettingRow + ButtonGroup).
StudioNavItem {
  id: choice

  property string label: ""
  property string value: ""
  property var options: []
  signal picked(string value)

  width: parent ? parent.width : 0
  implicitHeight: choiceRow.implicitHeight
  height: implicitHeight

  function indexOfValue() {
    for (var i = 0; i < options.length; i++) if (options[i].value === value) return i
    return -1
  }

  onAdjust: function(direction) {
    if (options.length === 0) return
    var i = indexOfValue()
    var next = i < 0 ? 0 : Math.max(0, Math.min(options.length - 1, i + direction))
    if (next !== i) picked(options[next].value)
  }
  onActivate: {
    if (options.length === 0) return
    picked(options[(indexOfValue() + 1) % options.length].value)
  }

  O.SettingRow {
    id: choiceRow
    width: parent.width
    label: choice.label
    hasCursor: choice.navFocused
    foreground: choice.studio.fg

    O.ButtonGroup {
      focusable: false
      foreground: choice.studio.fg
      fontSize: Style.font.bodySmall
      value: choice.value
      options: choice.options
      cursorIndex: choice.navFocused ? choice.indexOfValue() : -1
      onChanged: function(v) { choice.picked(v) }
    }
  }
}
