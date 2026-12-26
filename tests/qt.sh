#!/usr/bin/env bash
# The Qt Quick tests. They use stand-ins for the shell's modules, and read the
# translations.
cd "$(dirname "$0")" || exit 2
QT_QPA_PLATFORM=offscreen QT_QUICK_BACKEND=software QML_XHR_ALLOW_FILE_READ=1 \
  exec /usr/lib/qt6/bin/qmltestrunner -import stand-ins -input "${@:-.}"
