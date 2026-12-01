import QtQuick
import "kit/Ui" as O

// A settings row with a switch; its explanation is a tooltip.
StudioNavItem {
  id: tRow

  property string label: ""
  property string hint: ""
  property bool checked: false
  signal toggled()

  width: parent ? parent.width : 0
  implicitHeight: toggleRow.implicitHeight
  height: implicitHeight
  onAdjust: function(direction) { if ((direction > 0) !== checked) toggled() }
  onActivate: toggled()

  HoverHandler { id: toggleHover }

  O.SettingRow {
    id: toggleRow
    width: parent.width
    label: tRow.label
    hasCursor: tRow.navFocused
    foreground: tRow.studio.fg

    O.ToggleSwitch {
      checked: tRow.checked
      hasCursor: tRow.navFocused
      foreground: tRow.studio.fg
      onToggled: tRow.toggled()
    }
  }

  O.PanelToolTip {
    visible: toggleHover.hovered && tRow.hint !== ""
    delay: 500
    text: tRow.hint
  }
}
