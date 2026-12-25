#!/usr/bin/env bash
# Lint Barcraft's QML files with Qt 6 qmllint, using Omarchy's shell/.qmllint.ini
# baseline. When Omarchy's shell tree is installed (local dev), resolves
# `qs.Commons` and `qs.Ui` too; in standalone CI (no Quickshell/Omarchy),
# filters only missing-Quickshell/qs import noise while still failing on syntax,
# anchor, unused-import, comma, and expression warnings.
#
# On top of that baseline it looks for members that don't exist, such as an id
# read as if it were a property of another item. Members of plain QtObjects and
# Items are left out: Omarchy's style tokens and widgets are only known by those.
set -euo pipefail

cd "$(dirname "$0")/.."

qmllint_bin=""
if [[ -x /usr/lib/qt6/bin/qmllint ]]; then
  qmllint_bin="/usr/lib/qt6/bin/qmllint"
elif command -v qmllint >/dev/null 2>&1; then
  qmllint_bin="$(command -v qmllint)"
elif command -v qmllint6 >/dev/null 2>&1; then
  qmllint_bin="$(command -v qmllint6)"
else
  echo "qmllint not found" >&2
  exit 2
fi

mapfile -t qml_files < <(find . -maxdepth 1 -name '*.qml' -type f | sort)
[[ ${#qml_files[@]} -gt 0 ]] || { echo "No root QML files found" >&2; exit 2; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

import_args=()
has_shell=0
shell_dir="${OMARCHY_PATH:-/usr/share/omarchy}/shell"
if [[ -d "$shell_dir" ]]; then
  ln -s "$shell_dir" "$tmp/qs"
  import_args+=(-I "$tmp")
  has_shell=1
fi
[[ -d /usr/lib/qt6/qml ]] && import_args+=(-I /usr/lib/qt6/qml)
[[ -d /usr/lib/x86_64-linux-gnu/qt6/qml ]] && import_args+=(-I /usr/lib/x86_64-linux-gnu/qt6/qml)

json_out="$tmp/qmllint.json"
err_out="$tmp/qmllint.err"
"$qmllint_bin" --json "$json_out" --missing-property warning "${import_args[@]}" "${qml_files[@]}" 2>"$err_out" || true

if [[ ! -s "$json_out" ]]; then
  echo "qmllint failed to produce JSON report: $(cat "$err_out")" >&2
  exit 1
fi

python3 - "$PWD" "$json_out" "$has_shell" "${qml_files[@]}" <<'PY'
import json, os, re, sys

root = os.path.realpath(sys.argv[1])
data = json.load(open(sys.argv[2]))
has_shell = sys.argv[3] == "1"
expected = {os.path.relpath(os.path.realpath(p), root) for p in sys.argv[4:]}
# Qt 6.10 names them by their base type.
own_types = {os.path.splitext(rel)[0] for rel in expected} | {"Item"}

issues = []
reported = set()
for entry in data.get("files", []):
    rel = os.path.relpath(os.path.realpath(entry["filename"]), root)
    reported.add(rel)
    for w in entry.get("warnings", []):
        wid = w.get("id", "")
        msg = w.get("message", "")
        if wid == "missing-property":
            owner = re.search(r'on type "?([^"]*)', msg)
            owner = owner.group(1).strip() if owner else ""
            # Without the shell modules, only Barcraft's own types are known.
            if owner in ("QObject", "QQuickItem") or (not has_shell and owner not in own_types):
                continue
        if not has_shell and wid in ("import", "unresolved-type", "unused-imports", "required",
                                      "type-instantiated-recursively", "inheritance-cycle"):
            # Without Quickshell / Omarchy shell modules installed, qmllint
            # cannot resolve qs.* or Quickshell.* imports or types derived from them
            # (and BarWidget.qml resolves BarWidget to itself instead of qs.Ui.BarWidget).
            if any(tok in msg for tok in ("Quickshell", "qs.", "BarWidget", "PanelWindow",
                                          "PopupWindow", "Process", "FileView", "ShellIpc",
                                          "Variants", "ScriptModel", "KeyboardPanel", "EdgeMist",
                                          "WidgetButton", "Translations", "PluginBarApi",
                                          "PanelKeyCatcher", "BorderSurface", "margins", "tooltipWindow")):
                continue
            if wid in ("import", "unresolved-type") and (
                "not found" in msg or "is not resolved" in msg or "Failed to import" in msg
            ):
                continue
        issues.append(f"{rel}:{w.get('line', 0)}:{w.get('column', 0)}: [{wid}] {msg}")

for rel in sorted(expected - reported):
    issues.append(f"{rel}:0:0: [missing-report] qmllint omitted file from JSON report")

if issues:
    print("\n".join(issues), file=sys.stderr)
    sys.exit(1)

mode = "full (with Omarchy shell)" if has_shell else "standalone"
print(f"qmllint ({mode}): all {len(expected)} QML files passed with 0 warnings")
PY
