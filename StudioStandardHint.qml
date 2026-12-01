import QtQuick
import "kit/Theme"
import "kit/Theme" as Kit

// Shown on the editing tabs while Omarchy standard is on.
Text {
  required property var studio

  width: parent ? parent.width : 0
  visible: !!studio && !!studio.engine && studio.engine.standard
  bottomPadding: Style.spacing.sm
  textFormat: Text.PlainText
  color: Kit.Color.accent
  font.family: Style.font.family
  font.pixelSize: Style.font.caption
  wrapMode: Text.WordWrap
  text: studio ? studio.tr("hint.standardCraft", "") : ""
}
