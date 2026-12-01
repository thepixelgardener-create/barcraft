import QtQuick

// Anything the Studio keyboard cursor can stop on. Rows react to the signals
// and draw the cursor the kit's way (hasCursor).
Item {
  id: navItem

  required property var studio
  property string navKey: ""
  property bool navEnabled: true
  property bool inHeader: false
  property bool inFooter: false
  // Left/Right move between tiles or footer controls.
  property bool navGrid: inFooter
  // A skin id to preview on the bar while the cursor rests here.
  property string navPreviewId: ""
  readonly property bool navFocused: !!studio && studio.keyboardMode && studio.navCurrent === navItem

  signal adjust(int direction)
  signal activate()
  signal remove()
  signal textKey(string text)

  Component.onCompleted: if (studio) studio.registerNav(navItem)
  Component.onDestruction: if (studio) studio.unregisterNav(navItem)
}
