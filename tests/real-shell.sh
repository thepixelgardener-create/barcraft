#!/usr/bin/env bash
# Barcraft in the real Omarchy shell: installs it, uses it, does what has
# broken it before, and removes it again.
#
#   tests/real-shell.sh                 on Omarchy's latest release and on its
#                                       development version
#   tests/real-shell.sh stable          on one of them (stable or dev)
#   tests/real-shell.sh <folder>        on an Omarchy source checkout
#
# Tests the working tree as it is, also as an update from the last release this
# checkout has a tag for. To test something else, name its git URL:
#   BARCRAFT_URL=https://github.com/thepixelgardener-create/barcraft tests/real-shell.sh
#
# Runs in Omarchy's own test/headless, a hidden compositor with a temporary
# home: nothing appears on the desktop and none of its settings are touched.
# Omarchy's source is kept in ~/.cache/barcraft-tests and updated on each run.
set -uo pipefail

self=$(readlink -f "${BASH_SOURCE[0]}")
repo=${self%/tests/*}
id=thepixelgardener.barcraft

# ---------------------------------------------------------------------------
# Outside: gets Omarchy and a copy of Barcraft to install, and starts the test

# Prints the folder of an Omarchy checkout for "stable", "dev" or a path.
omarchy_checkout() {
  local source=https://github.com/omacom/omarchy ref folder
  case $1 in
    stable) ref=$(git ls-remote --tags --refs "$source" | sed 's|.*refs/tags/||' | grep -E '^v[0-9]+(\.[0-9]+)+$' | sort -V | tail -1) ;;
    dev) ref=quattro ;;
    *) readlink -e "$1"; return ;;
  esac
  [[ -n $ref ]] || return 1
  folder=${XDG_CACHE_HOME:-$HOME/.cache}/barcraft-tests/omarchy-$1
  [[ -d $folder/.git ]] || { git init -q "$folder" && git -C "$folder" remote add origin "$source"; } || return 1
  git -C "$folder" fetch -q --depth 1 origin "$ref" && git -C "$folder" checkout -q --force FETCH_HEAD || return 1
  echo "$folder"
}

commit() { git -C "$1" add -A && git -C "$1" -c user.name=test -c user.email=test@example.invalid commit -qm "$2"; }

# The newest release in repo <folder> that isn't the version it has now.
last_release() {
  git -C "$1" tag --list 'v*' --sort=-v:refname |
    grep -vx "v$(git -C "$1" show HEAD:manifest.json | jq -r .version)" | head -1
}

# The working tree, new files included, as a repo that can be installed from,
# with the last release before it.
snapshot() {
  local release
  git init -q "$1" || return 1
  release=$(last_release "$repo")
  if [[ -n $release ]]; then
    git -C "$repo" archive "$release" | tar -C "$1" -xf - && commit "$1" "$release" &&
      git -C "$1" tag "$release" && git -C "$1" rm -rq . || return 1
  fi
  git -C "$repo" ls-files -z --cached --others --exclude-standard |
    while IFS= read -r -d '' file; do [[ -e $repo/$file ]] && printf '%s\0' "$file"; done |
    tar -C "$repo" --null --files-from=- -cf - | tar -C "$1" -xf - && commit "$1" "Working tree"
}

if [[ ${1:-} != --inside ]]; then
  for command in dbus-run-session git grim Hyprland jq magick node quickshell wl-copy wtype; do
    command -v "$command" >/dev/null || { echo "real-shell.sh needs $command" >&2; exit 2; }
  done
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  url=${BARCRAFT_URL:-}
  if [[ -z $url ]]; then
    snapshot "$work/barcraft" || { echo "Could not copy the working tree" >&2; exit 2; }
    url=file://$work/barcraft
  fi

  (( $# )) || set -- stable dev
  status=0
  for target; do
    checkout=$(omarchy_checkout "$target") || { echo "Could not get Omarchy $target" >&2; exit 2; }
    [[ -x $checkout/test/headless ]] || { echo "No Omarchy source at $checkout" >&2; exit 2; }
    echo "# Omarchy $target ($(git -C "$checkout" log -1 --format='%h, %cs' 2>/dev/null))"
    # The test reports on 3. The session bus and the portals it starts write to
    # the usual two, which only matters if the test never got going.
    #
    # Omarchy's Qt theme is left out: where KDE's icon library is installed, the
    # shell looks up its icons there, and one start in four crashes in it
    # (omacom/omarchy#16176). Without portals none crashes as the session ends,
    # which the desktop would report. Omarchy's dev version starts its shell the
    # same way.
    env -u QT_QPA_PLATFORMTHEME QT_NO_XDG_DESKTOP_PORTAL=1 "$checkout/test/headless" dbus-run-session -- bash "$self" --inside "$checkout" "$url" \
      3>&1 >"$work/session.log" 2>&1 || { status=1; grep -a '^test/headless: ' "$work/session.log"; }
  done
  exit $status
fi

# ---------------------------------------------------------------------------
# Inside the hidden session: helpers

exec >&3 2>&3 3>&-
url=$3
source "$2/test/shell.d/base-test.sh"
setup_scratch_shell
# Nothing here may change the machine's network, Bluetooth, screens or services.
for command in bluetoothctl brightnessctl ddcutil loginctl nmcli omarchy-update-available systemctl; do
  printf '#!/bin/bash\nexit 1\n' >"$SCRATCH_BIN/$command"
  chmod +x "$SCRATCH_BIN/$command"
done

# Notes the notifications on their way.
printf '#!/bin/bash\necho "$*" >>"%s"\nexec "%s" "$@"\n' "$SCRATCH_DIR/notifications.log" "$ROOT/bin/omarchy-notification-send" \
  >"$SCRATCH_BIN/omarchy-notification-send"
chmod +x "$SCRATCH_BIN/omarchy-notification-send"
touch "$SCRATCH_DIR/notifications.log"

omarchy_home=$SCRATCH_HOME/.config/omarchy
config=$omarchy_home/shell.json
toml=$omarchy_home/shell.toml
menu=$omarchy_home/extensions/omarchy-menu.jsonc
hook=$omarchy_home/hooks/post-update.d/barcraft-sync
keep=$SCRATCH_DIR/keep
logs=$SCRATCH_DIR/all.log
mkdir -p "$keep"
failures=0
missing=""

check() { # what it shows, then the command that shows it
  local what=$1
  shift
  missing=""
  if "$@"; then
    pass "$what"
  else
    printf 'not ok - %s\n' "$what"
    [[ -z $missing ]] || echo "#   missing: $missing"
    failures=$((failures + 1))
  fi
}

# Tries a command until it succeeds, for up to <seconds>.
within() {
  local end=$((SECONDS + $1 + 1))
  shift
  until "$@"; do
    (( SECONDS < end )) || return 1
    sleep 0.1
  done
}

# An Omarchy command, as someone would type it.
run() { (scratch_exec "$@") >>"$SCRATCH_DIR/commands.log" 2>&1; }
barcraft() { scratch_ipc barcraft "$@" 2>/dev/null; }

# The widgets that show, a name per line. A second monitor lists them twice.
widgets() { scratch_ipc shell debugBarGeometry 2>/dev/null | jq -r '.[] | select(.visible) | .id' 2>/dev/null | sort; }

# Whether all of Omarchy's widgets show on <monitors>, and Barcraft's button
# <buttons> times. More is fine: one that waits for the network may turn up
# after the list was made.
shows() {
  local monitors=$1 buttons=$2 now expected="" i
  now=$(widgets)
  for (( i = 0; i < monitors; i++ )); do expected+=$stock$'\n'; done
  missing=$(comm -23 <(printf '%s' "$expected" | sort) <(printf '%s\n' "$now") | paste -sd ' ')
  [[ -z $missing && $(grep -cx "$id" <<<"$now") == "$buttons" ]]
}

# The same list, once it has stopped changing for a second.
settled_widgets() {
  local now="" last="" quiet=0
  for _ in {1..200}; do
    now=$(widgets)
    if [[ -n $now && $now == "$last" ]]; then
      (( ++quiet < 10 )) || break
    else
      quiet=0
      last=$now
    fi
    sleep 0.1
  done
  echo "$now"
}

start() { start_scratch_shell; wait_scratch_shell; settled_widgets >/dev/null; }
keep_log() { tr -d '\000' <"$SCRATCH_LOG" >>"$logs"; }
stop() { keep_log; stop_scratch_shell; }

# Saves a file the way many editors do: emptied first, then written.
save_in_place() { cp "$1" "$keep/saving"; : >"$1"; sleep "${2:-0}"; cat "$keep/saving" >"$1"; }

# A program that takes its time does the same, but writes into the file it
# opened. While that is empty, Omarchy's own bar can replace it with a
# shell.json of Omarchy's defaults, and the program's text goes nowhere.
# The file is private here, and has to stay so.
saves_slowly() {
  local pause
  chmod 600 "$config"
  for pause in 0.3 0.5 0.7; do
    jq --arg pause "$pause" '.mine = $pause' "$config" >"$keep/saving"
    { sleep "$pause"; cat "$keep/saving"; } >"$config"
    sleep 2
    within 4 saved && within 6 shows 1 1 && [[ $(stat -c %a "$config") == 600 ]] ||
      { echo "#   empty for $pause s, then: $(jq -c '{mine, bar: .bar.id, skin: .bar.barcraft.skin}' "$config") $missing"; return 1; }
  done
}
saved() { [[ $(jq -S . "$config") == "$(jq -S . "$keep/saving")" ]]; }

# Whether shell.json has nothing but Omarchy's defaults for the bar.
is_reset() { jq -e '.bar | has("id") or has("barcraft") | not' "$config" >/dev/null && shows 1 0; }

edit_config() { jq "$1" "$config" >"$config.new" && mv "$config.new" "$config"; }

blur() { [[ -e $SCRATCH_HOME/.local/state/omarchy/toggles/hypr/bar-glassy.lua ]] && echo on || echo off; }

# Everything Barcraft changes about Omarchy itself.
changes() {
  echo "background=$(jq -r '.bar.background // "none"' "$config")" \
    "blur=$(blur)" \
    "icons=$(grep -qs '# barcraft' "$toml" && echo larger || echo stock)" \
    "menu=$(grep -qs barcraft "$menu" && echo extended || echo stock)" \
    "hook=$([[ -e $hook ]] && echo yes || echo no)"
}
changed() { [[ $(changes) == "background=glassy blur=on icons=larger menu=extended hook=yes" ]]; }
unchanged() {
  [[ $(changes) == "background=none blur=off icons=stock menu=stock hook=no" ]] &&
    cmp -s "$toml" "$keep/shell.toml" && cmp -s "$menu" "$keep/menu.jsonc"
}

wears_every_skin() {
  local skin
  for skin in $(node -p 'require(process.argv[1]).builtinSkins().map(s => s.id).join(" ")' "$omarchy_home/plugins/$id/SkinParser.js"); do
    barcraft setSkin "$skin"
    within 2 wears "$skin" || { echo "# $skin: wears $(barcraft current)"; return 1; }
    sleep 0.3
  done
}
wears() { [[ $(barcraft current) == "$1" ]]; }

# The skin worn and the one saved, Omarchy's background, the one to return to,
# and the blur.
look() {
  jq -r --arg worn "$(barcraft current)" --arg blur "$(blur)" \
    '[$worn, .bar.barcraft.skin, .bar.background, .bar.barcraft.preBlurBackground // "-", $blur] | join(" ")' "$config"
}

# Whether that is <look>, and stays so: before a change is through, the old one
# can look like the right one.
rests_at() { [[ $(look) == "$1" ]] && sleep 0.6 && [[ $(look) == "$1" ]]; }
plain="floating floating none - off"
blurred="frosted frosted glassy none on"

# The bar's color between the workspaces and the clock, where no widget is.
bar_color() { echo $(grim -g "320,22 1x1" -t ppm - | tail -c 3 | od -An -tu1); }
bar_is() { [[ $(bar_color) == "$1" ]]; }

# Picks a skin as soon as a new bar answers.
picks_at_once() {
  local picked=0
  for _ in {1..500}; do
    if [[ $(barcraft ping) == ok ]]; then barcraft setSkin frosted; picked=1; break; fi
    sleep 0.02
  done
  (( picked )) && within 8 rests_at "$blurred" || { echo "#   $(look)"; return 1; }
}

keeps_up_with_quick_picks() {
  local gap
  for gap in 0 0.05 0.1 0.2; do
    barcraft setSkin frosted; sleep "$gap"; barcraft setSkin floating
    within 5 rests_at "$plain" || { echo "#   to a plain skin after $gap s: $(look)"; return 1; }
    barcraft setSkin frosted
    within 5 rests_at "$blurred" || { echo "#   to a blurred skin: $(look)"; return 1; }
    barcraft setSkin floating; sleep "$gap"; barcraft setSkin frosted
    within 5 rests_at "$blurred" || { echo "#   to a blurred skin after $gap s: $(look)"; return 1; }
    barcraft setSkin floating
    within 5 rests_at "$plain" || { echo "#   to a plain skin: $(look)"; return 1; }
  done
}

undoes_and_redoes() {
  barcraft setSkin frosted
  within 5 rests_at "$blurred" &&
    [[ $(barcraft undo) == Floating ]] && within 5 rests_at "$plain" &&
    [[ $(barcraft redo) == Frosted ]] && within 5 rests_at "$blurred" &&
    [[ $(barcraft redo) == "nothing to redo" ]] || { echo "#   $(look)"; return 1; }
}

# Presses keys, as someone sitting there would. 3xDown is Down three times.
press() {
  local key times
  for key; do
    times=1
    [[ $key =~ ^([0-9]+)x(.+)$ ]] && times=${BASH_REMATCH[1]} key=${BASH_REMATCH[2]}
    while (( times-- )); do wtype -k "$key"; sleep 0.1; done
  done
}

# A skin's life in Studio, all of it by keyboard. The way to each button starts
# at an end of the page, so it only changes when the rows there do.
saved_skins() { (cd "$omarchy_home/bar/skins" 2>/dev/null && ls); }
copied() { [[ $(timeout 2 wl-paste --type text 2>/dev/null) == *'"Matrix"'* ]]; }
pasted() { wears draft && [[ $(jq -r .bar.barcraft.draft.name "$config") == Matrix ]]; }
saved_as() { wears "$1" && [[ $(saved_skins) == "$1.toml" ]]; }
deleted() { wears draft && [[ -z $(saved_skins) ]]; }
studio_works() {
  local step
  barcraft setSkin matrix
  barcraft studio colors
  sleep 1
  for step in copied pasted "saved_as matrix-custom" "saved_as my-matrix" deleted; do
    case $step in
      copied) press 8xUp 2xLeft Return ;;                        # first in the top row
      pasted) barcraft setSkin floating; press Right Return ;;   # beside it
      *matrix-custom) press 25xDown Up Return ;;                 # over Reset, the last one
      *my-matrix) press 1 8xUp 4xDown r; wtype "My Matrix"; press Return ;;
      deleted) press 2xDelete ;;
    esac
    within 3 $step || { echo "#   not $step: wears $(barcraft current), saved: $(saved_skins)"; return 1; }
  done
  press Escape
  barcraft setSkin floating
}

# Where Studio's panel is on the plain wallpaper. The bar above it is left out,
# and so is its shadow.
studio_at() { grim -g "0,44 960x300" -t ppm - | magick - -fuzz 10% -trim -format '%X%Y' info:; }

# Studio previews the skin that is pointed at. Skins put its button in different
# places, and a panel that went along would bring another skin under the pointer.
# With the button at the right end, the screen's edge would hold it in place.
stays_put() {
  local at
  edit_config '.bar.layout.right |= (map(select(.id == "'"$id"'")) + map(select(.id != "'"$id"'")))'
  sleep 1
  within 8 shows 1 1
  barcraft setSkin liquid
  barcraft studio skins
  sleep 1
  at=$(studio_at)
  for _ in {1..8}; do
    press Down
    sleep 0.5
    [[ $(studio_at) == "$at" ]] || { echo "#   from $at to $(studio_at)"; return 1; }
  done
  press Escape
  barcraft setSkin floating
}

# The user's own Glassy, which Studio's Glass blur turns off.
brings_glassy_back() {
  barcraft studio effects
  sleep 1
  press 25xDown Up Return   # over Bezel, the last one
  within 5 rests_at "$plain" &&
    [[ $(barcraft undo) == Floating ]] && within 5 rests_at "floating floating glassy - on" || { echo "#   $(look)"; return 1; }
  press Escape
}

reports_healthy() {
  local report
  report=$(barcraft doctor)
  grep -qE '^Widgets on the bar: [0-9]+, all loaded$' <<<"$report" || { sed 's/^/#   /' <<<"$report"; return 1; }
}

# Whether <version> of Barcraft is the one that runs, and says nothing of
# another one waiting.
runs() { [[ $(barcraft doctor | head -1) == "Barcraft $1 is the active bar" ]]; }

# Whether an update to <version> is announced: by the doctor, and by one
# notification that can restart the shell.
announces() {
  local sent
  sent=$(grep -c "Barcraft $1 .*omarchy-restart-shell" "$SCRATCH_DIR/notifications.log")
  [[ $(barcraft doctor | head -1) == *"; $1 is installed"* && $sent == 1 ]] ||
    { missing="$(barcraft doctor | head -1), $sent notifications"; return 1; }
}

keeps_everything() { wears big-glass && changed && runs "$version" && shows 1 1; }

nothing_logged() {
  # Rescans are how lost widgets come back, and the scanner says this of every
  # installed plugin.
  local lines
  lines=$(grep -aE 'WARN|ERROR' "$logs" | grep -ai barcraft | grep -avE 'asking for a plugin rescan|quickshell\.qmlscanner')
  [[ -z $lines ]] || { sort <<<"$lines" | uniq -c | head -20 | sed 's/^/#   /'; return 1; }
}

# ---------------------------------------------------------------------------
# The test

# Lines of the user's own, which have to survive.
mkdir -p "${menu%/*}"
printf '[launcher]\nwidth = 700\n' >"$toml"
printf '// mine\n{\n  "tools.mine": { "label": "Mine", "action": "true" },\n}\n' >"$menu"
cp "$toml" "$keep/shell.toml"
cp "$menu" "$keep/menu.jsonc"

# A plain dark blue wallpaper, which a bar that isn't solid lets through.
wallpaper=$SCRATCH_HOME/.local/state/omarchy/current/background
mkdir -p "${wallpaper%/*}"
magick -size 1920x1080 "xc:#000060" "$keep/blue.png"
ln -s "$keep/blue.png" "$wallpaper"

start
stock=$(settled_widgets)
check "Omarchy's own bar shows its widgets ($(wc -l <<<"$stock"))" test -n "$stock"

run omarchy-plugin-add "$url" --enable --yes
check "installs, keeps every widget and adds its button" within 8 shows 1 1
# Right after an install the shell still holds the widgets it loaded for the
# last bar, and what can empty the bar doesn't show. A restart ends that.
stop
start
check "shows them after a shell restart" within 5 shows 1 1
check "the doctor finds every widget loaded" reports_healthy
check "wears every skin" wears_every_skin

for pause in 0 0.1 1; do
  save_in_place "$config" "$pause"
  sleep 0.5
  check "gets its widgets back when shell.json is saved in place (empty for $pause s)" within 6 shows 1 1
done

check "loses no setting when a program takes its time to save shell.json" saves_slowly

hyprctl output create headless >/dev/null 2>&1
check "shows them on a second monitor" within 8 shows 2 2
save_in_place "$config"
sleep 0.5
check "gets them back on both" within 6 shows 2 2
hyprctl output remove "$(hyprctl -j monitors | jq -r '.[-1].name')" >/dev/null 2>&1
check "keeps them when that monitor goes" within 8 shows 1 1

run omarchy-bar use omarchy.bar
check "hands over to Omarchy's bar" within 8 shows 1 0
run omarchy-bar use "$id"
check "and takes over again" within 8 shows 1 1
cp "$config" "$keep/before.json"
run omarchy-bar defaults
sleep 5
check "a bar the user resets stays reset" is_reset
cp "$keep/before.json" "$config.new" && mv "$config.new" "$config"
within 8 shows 1 1

run omarchy-plugin-clone omarchy.bar
other=$(find "$omarchy_home/plugins" -mindepth 1 -maxdepth 1 ! -name "$id" -printf '%f\n' | head -1)
run omarchy-bar use "$other"
stop
start
run omarchy-bar use "$id"
sleep 0.5
check "takes over from another replacement bar after a start" within 8 shows 1 1
# Omarchy's dev version builds every plugin anew after this, so also the bar.
run omarchy-plugin-remove --yes "$other"
sleep 2

background() { [[ $(jq -r '.bar.background // "none"' "$config") == "$1" ]]; }
barcraft setSkin floating
within 5 rests_at "$plain"
solid=$(bar_color)
barcraft setSkin frosted
check "a blurred skin turns on Omarchy's Glassy" within 6 background glassy
barcraft setSkin floating
check "a plain one turns it off again" within 6 background none
check "and is as solid as before ($solid)" within 3 bar_is "$solid"
barcraft setSkin standard
check "Omarchy standard is as clear as Omarchy's own bar" within 5 bar_is "0 0 96"
barcraft setSkin floating
sleep 2
run omarchy-bar background glassy
sleep 2
stop
start
sleep 3
check "a Glassy the user picks stays through a restart" background glassy
check "goes off with Glass blur in Studio, and comes back with undo" brings_glassy_back
run omarchy-bar background none
sleep 1
# In a running shell a new bar answers before it has read its settings.
run omarchy-bar use omarchy.bar
within 8 shows 1 0
run omarchy-bar use "$id"
check "keeps a skin picked before its settings are read" picks_at_once
barcraft setSkin floating
within 5 rests_at "$plain"
check "skins picked quickly one after the other end up right" keeps_up_with_quick_picks
check "undo and redo take Omarchy's background along" undoes_and_redoes
check "Studio stays where it is while it previews skins" stays_put
check "Studio copies, pastes, saves, renames and deletes a skin by keyboard" studio_works

mkdir -p "$omarchy_home/bar/skins"
printf '[bar-skin]\nformat = 1\nname = "Big Glass"\npreset = "frosted"\nicon-scale = 1.30\n' >"$omarchy_home/bar/skins/big-glass.toml"
sleep 1
barcraft setSkin big-glass
sleep 1
edit_config '.bar.barcraft.omarchyMenu = true | .bar.barcraft.updateCheck = true'
check "a glass skin with bigger icons, the menu entries and the update check reach Omarchy" within 10 changed
save_in_place "$config"
sleep 5
check "stay when shell.json is saved in place" changed
stop
start
sleep 3
check "stay through a shell restart" changed
run omarchy-bar use omarchy.bar
check "are gone on Omarchy's bar, and the user's own lines still there" within 8 unchanged
run omarchy-bar use "$id"
check "and come back with Barcraft" within 10 changed

run omarchy-plugin-remove --yes "$id"
check "uninstalling takes them out again" within 8 unchanged
check "leaves Omarchy's bar with its widgets" within 8 shows 1 0
check "and no plugin folder" test ! -e "$omarchy_home/plugins/$id"
run omarchy-plugin-add "$url" --enable --yes
check "installing again brings back the skin" within 8 wears big-glass
keep_log

# Updates, the way users get them. Omarchy keeps running the old code until the
# shell restarts, so there is a while with old code and new files.
releases=$SCRATCH_DIR/releases
git clone -q "$url" "$releases" 2>/dev/null
now=$(git -C "$releases" rev-parse HEAD)
version=$(jq -r .version "$releases/manifest.json")
release=$(last_release "$releases")
if [[ -n $release ]]; then
  run omarchy-plugin-remove --yes "$id"
  within 8 unchanged
  git -C "$releases" reset -q --hard "$release"
  run omarchy-plugin-add "file://$releases" --enable --yes
  stop_scratch_shell
  start
  within 10 changed
  git -C "$releases" reset -q --hard "$now"
  run omarchy-plugin-update --yes "$id"
  sleep 3
  check "updating from $release leaves the bar complete" within 8 shows 1 1
  # The old version's log is not kept: only this one's is looked at below.
  stop_scratch_shell
  start
  check "and keeps the skin and the settings once the shell has restarted" within 12 keeps_everything
else
  echo "# no release to update from in this checkout"
fi
sed -i "s/\"$version\"/\"99.0.0\"/" "$releases/manifest.json" "$releases/SkinEngine.qml"
commit "$releases" "99.0.0"
run omarchy-plugin-update --yes "$id"
check "an update says that the shell has to restart" within 10 announces 99.0.0
save_in_place "$config"
sleep 4
check "once" announces 99.0.0
stop
start
check "and runs after that" within 5 runs 99.0.0
stop

check "logs no warnings of its own" nothing_logged
(( failures == 0 )) || { echo "# $failures failed"; tail -5 "$SCRATCH_DIR/commands.log" | sed 's/^/#   /'; exit 1; }
