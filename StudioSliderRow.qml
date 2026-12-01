import QtQuick
import "kit/Theme"
import "kit/Theme" as Kit
import "kit/Ui" as O

// A settings row with a slider: Auto (follow Omarchy), the slider, the value.
StudioNavItem {
  id: sRow

  property string label: ""
  property string valueText: ""
  property real minimum: 0
  property real maximum: 100
  property real step: 1
  property bool integer: true
  property real value: 0
  property bool autoAvailable: false
  property bool isAuto: false
  signal changedValue(real v)
  signal autoToggled()

  width: parent ? parent.width : 0
  implicitHeight: sliderRow.implicitHeight
  height: implicitHeight
  onActivate: if (autoAvailable) autoToggled()

  onAdjust: function(direction) {
    var next = Math.max(minimum, Math.min(maximum, value + step * direction))
    if (integer) next = Math.round(next)
    else next = Math.round(next / step) * step
    if (Math.abs(next - value) > 0.0001) changedValue(next)
  }

  O.SettingRow {
    id: sliderRow
    width: parent.width
    label: sRow.label
    hasCursor: sRow.navFocused
    foreground: sRow.studio.fg

    Row {
      spacing: Style.spacing.sm

      O.Button {
        visible: sRow.autoAvailable
        anchors.verticalCenter: parent.verticalCenter
        text: sRow.studio.tr("label.auto", "Auto")
        fontSize: Style.font.caption
        bordered: true
        selected: sRow.isAuto
        tooltipText: sRow.studio.tr("hint.auto", "")
        onClicked: sRow.autoToggled()
      }

      O.ValueSlider {
        anchors.verticalCenter: parent.verticalCenter
        width: Style.space(120)
        minimum: sRow.minimum
        maximum: sRow.maximum
        step: sRow.step
        integer: sRow.integer
        value: sRow.value
        onMoved: function(v) { sRow.changedValue(v) }
        onReleased: function(v) { sRow.changedValue(v) }
      }

      Text {
        anchors.verticalCenter: parent.verticalCenter
        width: Style.space(42)
        horizontalAlignment: Text.AlignRight
        textFormat: Text.PlainText
        text: sRow.valueText
        color: sRow.isAuto ? Kit.Color.accent : sRow.studio.dimFg
        font.family: Style.font.family
        font.pixelSize: Style.font.caption
        font.bold: true
      }
    }
  }
}
