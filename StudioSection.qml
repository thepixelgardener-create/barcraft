import QtQuick
import "kit/Theme"
import "kit/Ui" as O

// A group inside a Studio tab: the kit's section header, then its rows.
Column {
  id: section

  required property var studio
  property string title: ""
  width: parent ? parent.width : 0
  spacing: Style.spacing.xxs
  topPadding: Style.spacing.md

  O.PanelSectionHeader {
    visible: section.title !== ""
    x: Style.spacing.rowPaddingX
    foreground: section.studio.fg
    text: section.title
  }
}
