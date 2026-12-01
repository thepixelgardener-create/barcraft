import QtQuick
import QtQuick.Layouts
import "kit/Ui" as O

// A keyboard-focusable action button with optional disabled tooltip.
StudioNavItem {
  id: action

  property string text: ""
  property string iconText: ""
  property string tooltipText: ""
  property bool selected: false
  property bool disabled: false
  signal triggered()

  navEnabled: !disabled
  implicitWidth: actionButton.implicitWidth
  implicitHeight: actionButton.implicitHeight
  Layout.preferredWidth: implicitWidth
  Layout.preferredHeight: implicitHeight
  width: implicitWidth
  height: implicitHeight
  onActivate: if (!disabled) triggered()

  O.Button {
    id: actionButton
    anchors.fill: parent
    opacity: action.disabled ? 0.45 : 1
    text: action.text
    iconText: action.iconText
    tooltipText: action.disabled ? "" : action.tooltipText
    selected: !action.disabled && action.selected
    hasCursor: !action.disabled && action.navFocused
    bordered: true
    onClicked: if (!action.disabled) action.triggered()
  }

  MouseArea {
    id: disabledShield
    anchors.fill: parent
    visible: action.disabled
    hoverEnabled: true
    cursorShape: Qt.ArrowCursor
  }

  O.PanelToolTip {
    visible: action.disabled && disabledShield.containsMouse && action.tooltipText !== ""
    delay: 300
    text: action.tooltipText
  }
}
