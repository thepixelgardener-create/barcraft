// Pure JS helpers for Barcraft's Omarchy filesystem integrations:
// verified atomic file scripts, skin scanner script, [bar] icon token overrides
// in ~/.config/omarchy/shell.toml, fenced omarchy-menu.jsonc blocks,
// post-update hook digests, and strict semver parsing for update checks.
//
// No QML imports, so the regression tests in tests/ run it under node.

// Verified atomic file I/O shell scripts shared by SkinStore.qml and tests.
//
// No hash-guarded step checks a file and then replaces or removes it as two
// separate steps, because another program could save it in between:
// - Replacing: the new file is swapped in with `mv --exchange` (renameat2
//   RENAME_EXCHANGE), and the file that swap took out is checked afterwards.
// - Removing: the file is renamed aside first, then checked.
// If the file taken out isn't the expected version, or another process still
// holds it open for writing (an in-place save in progress), it goes straight
// back, so another program's save is never silently lost. In a race, a file is
// deleted only if it is exactly the expected version or Barcraft's own
// unchanged copy and nobody has it open for writing; anything else is kept. Without atomic
// exchange (coreutils older than 9.5, or a filesystem without
// RENAME_EXCHANGE) nothing is replaced.

// Who may use a file, ACLs included. Also takes an open one, as
// /proc/self/fd/N.
var PERM =
  "perm() { " +
  "  pm=$(stat -Lc '%u:%g:%a' -- \"$1\" 2>/dev/null) || return 1; " +
  "  if command -v getfacl >/dev/null 2>&1; then " +
  "    pa=$(getfacl --omit-header --numeric -- \"$1\" 2>/dev/null) || return 1; " +
  "  else " +
  "    pa=$(ls -ldL -- \"$1\" 2>/dev/null | cut -d' ' -f1); " +
  "    [ -n \"$pa\" ] || return 1; " +
  "    case $pa in *+) return 1 ;; esac; " +
  "  fi; " +
  "  printf '%s|%s\\n' \"$pm\" \"$pa\"; " +
  "}; "

// Shell helpers the scripts below start with:
//   has PATH MD5   PATH is a regular non-symlink file with that MD5.
//   held PATH      another process has PATH open for writing. Once PATH has
//                  been swapped or renamed out, only descriptors opened before
//                  that can still reach it, so checking this before its hash
//                  leaves no gap for an in-place save. Candidates come from the
//                  `ino:` lines in /proc/*/fdinfo, so files on other (possibly
//                  hung network) filesystems are never stat'ed; kernels without
//                  that line get a full scan.
//   take PATH MD5  removes PATH only if it is that version and not held.
//                  Returns 0 removed, 2 missing, 3 changed (left in place),
//                  1 failed, 5 changed while PATH was created again meanwhile
//                  (the changed version is kept beside it as .barcraft.XXXXXX).
// From the moment a script touches its target it ignores HUP, INT and TERM, so
// a watchdog stop lets it finish instead of cutting it off mid-swap. Only
// SIGKILL can still stop it there, and that leaves the previous version in a
// .barcraft.XXXXXX file beside the target: nothing is deleted.
var FILE_GUARDS =
  "rollback_inode=; " +
  "md5() { md5sum | cut -d' ' -f1; }; " +
  "md5f() { if command -v timeout >/dev/null 2>&1; then timeout -s KILL 5 md5sum -- \"$1\" 2>/dev/null; else md5sum -- \"$1\" 2>/dev/null; fi | sed 's/^\\\\//; s/ .*//'; }; " +
  "has() { [ -n \"$2\" ] && [ ! -L \"$1\" ] && [ -f \"$1\" ] && [ \"$(md5f \"$1\")\" = \"$2\" ]; }; " +
  "held() { " +
  "  ino=$(stat -c %i -- \"$1\" 2>/dev/null) || return 1; " +
  "  if grep -qs '^ino:' /proc/$$/fdinfo/0 /proc/$$/fdinfo/1 /proc/$$/fdinfo/2; then " +
  "    set -- \"$1\" $(grep -rlsx -e \"ino:[[:space:]]*$ino\" /proc/[0-9]*/fdinfo); " +
  "  else " +
  "    set -- \"$1\" /proc/[0-9]*/fdinfo/*; " +
  "  fi; " +
  "  f=$1; shift; " +
  "  for info in \"$@\"; do " +
  "    [ \"${info%/fdinfo/*}/fd/${info##*/}\" -ef \"$f\" ] || continue; " +
  "    fl=$(sed -n 's/^flags:[[:space:]]*//p' \"$info\" 2>/dev/null); " +
  "    case $fl in *[123567]) return 0 ;; esac; " +
  "  done; " +
  "  return 1; " +
  "}; " +
  PERM +
  "copy_meta() { " +
  "  cp --attributes-only --preserve=mode -- \"$1\" \"$2\" 2>/dev/null || return 1; " +
  "  og=$(stat -c '%g' -- \"$1\" 2>/dev/null) || return 1; " +
  "  tg=$(stat -c '%g' -- \"$2\" 2>/dev/null) || return 1; " +
  "  if [ \"$og\" != \"$tg\" ]; then chgrp -- \"$og\" \"$2\" 2>/dev/null || return 1; fi; " +
  "  return 0; " +
  "}; " +
  "take() { " +
  "  [ -e \"$1\" ] || [ -L \"$1\" ] || return 2; " +
  "  [ ! -L \"$1\" ] && [ -f \"$1\" ] || return 3; " +
  "  case $1 in */*) td=${1%/*}; [ -n \"$td\" ] || td=/ ;; *) td=. ;; esac; " +
  "  aside=$(mktemp \"$td/.barcraft.XXXXXX\") || return 1; " +
  "  trap '' HUP INT TERM; " +
  "  if ! mv -fT -- \"$1\" \"$aside\" 2>/dev/null; then " +
  "    rm -f -- \"$aside\"; " +
  "    trap - HUP INT TERM; " +
  "    [ -e \"$1\" ] || [ -L \"$1\" ] || return 2; " +
  "    [ ! -L \"$1\" ] && [ -f \"$1\" ] && return 1; " +
  "    return 3; " +
  "  fi; " +
  // Rollback may only remove the inode we linked, even if a different
  // writer saved identical bytes and permissions before the move aside.
  "  if { [ -z \"$rollback_inode\" ] || [ \"$aside\" -ef \"$rollback_inode\" ]; } && ! held \"$aside\" && has \"$aside\" \"$2\" && { [ -z \"$3\" ] || [ \"$(perm \"$aside\")\" = \"$3\" ]; }; then " +
  "    if [ -n \"$4\" ]; then " +
  // Copy verified metadata onto Barcraft's private hard link ($tmp), never
  // $dest ($7) by path, and only while $dest still points to our unmodified,
  // unheld inode. If $dest was replaced or edited concurrently, restore $old
  // and return 7 so the caller leaves $dest alone and reports a conflict (3).
  "      if ! { [ ! -L \"$7\" ] && [ \"$4\" -ef \"$7\" ] && [ ! -L \"$4\" ] && ! held \"$4\" && has \"$4\" \"$5\" && [ \"$(perm \"$4\")\" = \"$6\" ]; }; then " +
  "        ln -P -T -- \"$aside\" \"$1\" 2>/dev/null || { trap - HUP INT TERM; return 5; }; " +
  "        rm -f -- \"$aside\"; trap - HUP INT TERM; return 7; " +
  "      fi; " +
  "      if ! copy_meta \"$aside\" \"$4\"; then " +
  "        ln -P -T -- \"$aside\" \"$1\" 2>/dev/null || { trap - HUP INT TERM; return 5; }; " +
  "        rm -f -- \"$aside\"; trap - HUP INT TERM; return 1; " +
  "      fi; " +
  "      if ! { [ ! -L \"$7\" ] && [ \"$4\" -ef \"$7\" ] && ! held \"$4\" && has \"$4\" \"$5\"; }; then " +
  "        ln -P -T -- \"$aside\" \"$1\" 2>/dev/null || { trap - HUP INT TERM; return 5; }; " +
  "        rm -f -- \"$aside\"; trap - HUP INT TERM; return 7; " +
  "      fi; " +
  "    fi; " +
  "    rm -f -- \"$aside\"; trc=$?; " +
  "    trap - HUP INT TERM; " +
  "    [ \"$trc\" = 0 ] && [ ! -e \"$aside\" ] && [ ! -L \"$aside\" ] || return 1; " +
  "    return 0; " +
  "  fi; " +
  "  ln -P -T -- \"$aside\" \"$1\" 2>/dev/null || { trap - HUP INT TERM; return 5; }; " +
  "  rm -f -- \"$aside\"; " +
  "  trap - HUP INT TERM; " +
  "  return 3; " +
  "}; "

// Exit codes for WRITE_FILE_SCRIPT:
//   0 written (and old removed if requested)
//   1 failed (or rolled back when old could not be removed)
//   2 target already exists (noClobber)
//   3 target or old file changed on disk since it was read (expect or
//     expect_perm mismatch), is open for writing elsewhere, or was replaced
//     again right after Barcraft's write; the other program's version is left
//     in place
//   4 target written, old file could not be removed and rollback failed
//   5 other programs' saves raced Barcraft's swap or removal so that two
//     versions exist, or one could not go back in place; the newest stays at
//     the path and the other is kept beside it as .barcraft.XXXXXX
//   6 atomic exchange unavailable; nothing was written
var WRITE_FILE_SCRIPT =
  "dest=$1; want=$2; noclobber=$3; mkexec=$4; old=$5; expect=$6; expect_old=$7; expect_perm=$8; " +
  FILE_GUARDS +
  "swap() { mv -f --exchange -T -- \"$tmp\" \"$dest\" 2>/dev/null; }; " +
  // Undoes a noClobber write whose old file can't go, removing the new file
  // only while it is still exactly what Barcraft wrote.
  "rollback() { " +
  "  if [ \"$noclobber\" = 1 ]; then " +
  "    rollback_inode=$tmp; take \"$dest\" \"$want\" \"$tmp_perm\"; " +
  "    case $? in 0|2) exit \"$1\" ;; esac; " +
  "  fi; " +
  "  exit 4; " +
  "}; " +
  "[ -n \"$dest\" ] && [ ! -L \"$dest\" ] || exit 1; " +
  "if [ \"$noclobber\" = 1 ] && [ -e \"$dest\" ]; then exit 2; fi; " +
  "if [ -n \"$old\" ] && [ \"$old\" != \"$dest\" ]; then " +
  "  [ -n \"$expect_old\" ] || exit 1; " +
  "  has \"$old\" \"$expect_old\" || exit 3; " +
  "fi; " +
  "if [ -n \"$expect\" ] && [ \"$expect\" != missing ]; then " +
  "  if [ -e \"$dest\" ] || [ -L \"$dest\" ]; then " +
  "    [ ! -L \"$dest\" ] && [ -f \"$dest\" ] && [ -w \"$dest\" ] && [ -O \"$dest\" ] || exit 3; " +
  "  fi; " +
  "fi; " +
  "case $dest in */*) dir=${dest%/*}; [ -n \"$dir\" ] || dir=/ ;; *) dir=. ;; esac; " +
  "mkdir -p -- \"$dir\" || exit 1; " +
  "tmp=$(mktemp \"$dir/.barcraft.XXXXXX\") || exit 1; " +
  "trap 'rm -f -- \"$tmp\"' EXIT; " +
  // Descriptor 5 stays this very file. The name can come to mean a new one that
  // everybody can read, when another program tidies up the folder meanwhile.
  "{ command exec 5<\"$tmp\"; } 2>/dev/null || exit 1; " +
  "orig_perm=; old_perm=; " +
  "if [ ! -L \"$dest\" ] && [ -f \"$dest\" ]; then " +
  "  copy_meta \"$dest\" \"$tmp\" || exit 1; " +
  "  orig_perm=$(perm \"$tmp\") || exit 1; " +
  "elif [ -n \"$old\" ] && [ \"$old\" != \"$dest\" ] && [ ! -L \"$old\" ] && [ -f \"$old\" ]; then " +
  // Keep $tmp private (0600 from mktemp) until $old is taken aside and verified
  // so a concurrent chmod 0600 on $old can never briefly expose $dest with
  // broader permissions; take() applies $aside's verified metadata to $dest.
  "  old_perm=$(perm \"$old\") || exit 1; " +
  "else m=$(umask); chmod \"$(printf '%o' $(( 0666 & ~m )))\" -- \"$tmp\" || exit 1; fi; " +
  "if [ \"$mkexec\" = 1 ] && [ -z \"$orig_perm\" ]; then chmod 0755 -- \"$tmp\" || exit 1; fi; " +
  "tmp_perm=$(perm /proc/self/fd/5) || exit 1; " +
  // The text goes in last, and only if just the right people can read it there,
  // wherever the permissions came from.
  "[ -z \"$expect_perm\" ] || [ \"$tmp_perm\" = \"$expect_perm\" ] || exit 3; " +
  "cat > /proc/self/fd/5 || exit 1; " +
  "[ \"$tmp\" -ef /proc/self/fd/5 ] && [ \"$(md5 <&5)\" = \"$want\" ] || exit 1; " +
  "if [ \"$expect\" = missing ]; then ln -T -- \"$tmp\" \"$dest\" 2>/dev/null || exit 3; " +
  "elif [ \"$noclobber\" = 1 ]; then ln -T -- \"$tmp\" \"$dest\" 2>/dev/null || exit 2; " +
  "elif [ -n \"$expect\" ]; then " +
  "  [ -n \"$orig_perm\" ] && has \"$dest\" \"$expect\" || exit 3; " +
  "  trap '' HUP INT TERM; " +
  "  if ! swap; then " +
  "    trap - HUP INT TERM; " +
  "    [ -e \"$dest\" ] || [ -L \"$dest\" ] || exit 3; " +
  "    exit 6; " +
  "  fi; " +
  // $tmp now holds what $dest held at the instant of the swap, so from here
  // on it is only ever removed on purpose.
  "  trap - EXIT; " +
  "  if held \"$tmp\" || ! has \"$tmp\" \"$expect\" || [ \"$(perm \"$tmp\")\" != \"$orig_perm\" ]; then " +
  "    if swap; then " +
  // $tmp is now the copy that sat at $dest for a moment. It goes only while
  // it is still exactly Barcraft's and nobody is writing into it.
  "      if ! held \"$tmp\" && has \"$tmp\" \"$want\" && [ \"$(perm \"$tmp\")\" = \"$tmp_perm\" ]; then rm -f -- \"$tmp\"; trap - HUP INT TERM; exit 3; fi; " +
  // Something newer reached that copy (a save, or an editor that opened it):
  // it goes back in place, and the save before it is kept beside it.
  "      swap; " +
  "      trap - HUP INT TERM; " +
  "      exit 5; " +
  "    fi; " +
  "    if [ ! -e \"$dest\" ] && [ ! -L \"$dest\" ] && ln -P -T -- \"$tmp\" \"$dest\" 2>/dev/null; then rm -f -- \"$tmp\"; trap - HUP INT TERM; exit 3; fi; " +
  "    trap - HUP INT TERM; " +
  "    exit 5; " +
  "  fi; " +
  "else " +
  "  exit 1; " +
  "fi; " +
  "trap - HUP INT TERM; " +
  "if [ -n \"$old\" ] && [ \"$old\" != \"$dest\" ]; then " +
  // Keep $tmp linked to our inode until take() verifies $old and applies
  // $aside's metadata to $tmp directly; EXIT trap cleans up $tmp on any exit.
  "  [ \"$tmp\" -ef \"$dest\" ] && has \"$dest\" \"$want\" || exit 3; " +
  "  if [ -L \"$old\" ] || { [ -e \"$old\" ] && [ ! -f \"$old\" ]; }; then rollback 1; fi; " +
  "  take \"$old\" \"$expect_old\" \"$old_perm\" \"$tmp\" \"$want\" \"$tmp_perm\" \"$dest\"; " +
  "  case $? in 0) ;; 1) rollback 1 ;; 5) rollback 5 ;; 7) exit 3 ;; *) rollback 3 ;; esac; " +
  "  rm -f -- \"$tmp\"; trap - EXIT; " +
  "else " +
  "  rm -f -- \"$tmp\"; trap - EXIT; " +
  // Another save that replaced ours right after the swap is the newer one.
  "  has \"$dest\" \"$want\" || { [ -n \"$expect\" ] && exit 3; exit 1; }; " +
  "fi"

// Removes skin files given as PATH MD5 pairs, each only while it is still the
// version Barcraft last scanned or wrote (see `take` in FILE_GUARDS). A file
// with no recorded MD5 is one Barcraft never read, so it is kept.
// Exit codes (priority 5, 1, 3, 0): 0 removed or already absent, 1 failed,
//   3 changed since Barcraft read it, unknown, or not a regular file (kept),
//   5 changed while the path was created again; the changed version is kept
//     beside it as .barcraft.XXXXXX
var REMOVE_SKIN_FILES_SCRIPT =
  FILE_GUARDS +
  "[ $(($# % 2)) = 0 ] || exit 1; " +
  "rc=0; " +
  "while [ $# -ge 2 ]; do " +
  "  p=$1; h=$2; shift 2; " +
  "  [ -n \"$p\" ] || continue; " +
  "  if [ -n \"$h\" ]; then take \"$p\" \"$h\"; r=$?; " +
  "  elif [ -e \"$p\" ] || [ -L \"$p\" ]; then r=3; " +
  "  else r=0; fi; " +
  "  [ \"$r\" = 2 ] && r=0; " +
  "  if [ \"$r\" = 5 ]; then rc=5; " +
  "  elif [ \"$r\" = 1 ] && [ \"$rc\" != 5 ]; then rc=1; " +
  "  elif [ \"$r\" = 3 ] && [ \"$rc\" = 0 ]; then rc=3; fi; " +
  "done; " +
  "exit \"$rc\""

// Removes a regular file only while it still has the expected MD5 and no other
// process has it open for writing (see `take` in FILE_GUARDS).
// Exit codes: 0 removed, 3 missing or changed (left in place), 1 failed,
//   5 changed while the path was created again; the changed version is kept
//     beside it as .barcraft.XXXXXX
var REMOVE_IF_UNCHANGED_SCRIPT =
  FILE_GUARDS +
  "take \"$1\" \"$2\"; rc=$?; " +
  "[ \"$rc\" = 2 ] && rc=3; " +
  "exit \"$rc\""

// Fresh uncached read of a regular non-symlink file (capped at 1 MiB so a
// huge shared config file can never exhaust shell memory).
// Exit codes: 0 ok (content on stdout), 3 missing, 4 unreadable/symlink/too large/error.
var MAX_READ_FILE_BYTES = 1048576
var READ_FILE_SCRIPT =
  "p=$1; " +
  "[ -n \"$p\" ] || exit 4; " +
  "if [ ! -e \"$p\" ] && [ ! -L \"$p\" ]; then exit 3; fi; " +
  "[ ! -L \"$p\" ] && [ -f \"$p\" ] && [ -r \"$p\" ] || exit 4; " +
  "size=$(stat -c %s -- \"$p\" 2>/dev/null || echo " + (MAX_READ_FILE_BYTES + 1) + "); " +
  "[ \"$size\" -le " + MAX_READ_FILE_BYTES + " ] || exit 4; " +
  "tmp=$(mktemp \"${TMPDIR:-/tmp}/.barcraft-read.XXXXXX\") || exit 4; " +
  "trap 'rm -f -- \"$tmp\"' EXIT; " +
  "head -c " + (MAX_READ_FILE_BYTES + 1) + " -- \"$p\" > \"$tmp\" || exit 4; " +
  "n=$(wc -c < \"$tmp\" 2>/dev/null || echo " + (MAX_READ_FILE_BYTES + 1) + "); " +
  "[ \"$n\" -le " + MAX_READ_FILE_BYTES + " ] || exit 4; " +
  "cat -- \"$tmp\""

// Fresh uncached raw-byte MD5 of a regular non-symlink file.
// Exit codes: 0 ok (32-char hex MD5 on stdout), 3 missing, 4 unreadable/symlink/error.
var READ_FILE_HASH_SCRIPT =
  "p=$1; " +
  "[ -n \"$p\" ] || exit 4; " +
  "if [ ! -e \"$p\" ] && [ ! -L \"$p\" ]; then exit 3; fi; " +
  "[ ! -L \"$p\" ] && [ -f \"$p\" ] && [ -r \"$p\" ] || exit 4; " +
  "size=$(stat -c %s -- \"$p\" 2>/dev/null || echo " + (MAX_READ_FILE_BYTES + 1) + "); " +
  "[ \"$size\" -le " + MAX_READ_FILE_BYTES + " ] || exit 4; " +
  "if command -v timeout >/dev/null 2>&1; then out=$(timeout -s KILL 5 md5sum -- \"$p\" 2>/dev/null) || exit 4; " +
  "else out=$(md5sum -- \"$p\" 2>/dev/null) || exit 4; fi; " +
  "h=$(printf '%s\\n' \"$out\" | sed 's/^\\\\//; s/ .*//'); " +
  "[ \"${#h}\" -eq 32 ] || exit 4; " +
  "printf '%s\\n' \"$h\""

var MAX_SCANNED_SKINS = 200
var MAX_SKIN_FILE_BYTES = 32768

// Scans up to `limit` regular non-symlink `.toml` files (<= 32 KiB) with safe
// basenames from userdir then legacydir, checking any pinned slugs first so
// active, per-monitor, draft, and recently saved skins are never pushed past
// the limit by a large skin pack or invalid filenames.
var SCAN_SKINS_SCRIPT =
  "LC_ALL=C; export LC_ALL; " +
  "limit=$1; userdir=${2%/}; legacydir=${3%/}; shift 3; " +
  "hard=$((limit + 1000)); " +
  "nl=$(printf '\\n_'); nl=${nl%_}; " +
  "tmp=$(mktemp) || exit 1; trap 'rm -f -- \"$tmp\"' EXIT; " +
  "{ trap 'rm -f -- \"$tmp\"' EXIT; " +
  "  n=0; skipped=0; looked=0; pinning=1; seen=\"$nl\"; " +
  "  emit() { " +
  "    f=$1; " +
  "    [ -e \"$f\" ] || [ -L \"$f\" ] || return 0; " +
  "    case \"$seen\" in *\"$nl$f$nl\"*) return 0 ;; esac; " +
  "    [ \"$pinning\" = 1 ] && seen=\"$seen$f$nl\"; " +
  "    looked=$((looked + 1)); " +
  "    base=${f##*/}; " +
  "    case \"$base\" in [A-Za-z0-9]*.[Tt][Oo][Mm][Ll]) ;; *) return 0 ;; esac; " +
  "    stem=${base%.*}; " +
  "    [ \"${#stem}\" -le 64 ] || return 0; " +
  "    case \"$stem\" in *[!A-Za-z0-9_-]*) return 0 ;; esac; " +
  "    [ ! -L \"$f\" ] && [ -f \"$f\" ] && [ -r \"$f\" ] || return 0; " +
  "    size=$(stat -c %s -- \"$f\" 2>/dev/null || echo 999999); " +
  "    [ \"$size\" -le " + MAX_SKIN_FILE_BYTES + " ] || return 0; " +
  "    if [ \"$n\" -ge \"$limit\" ]; then " +
  "      skipped=$((skipped + 1)); " +
  "      return 0; " +
  "    fi; " +
  "    head -c " + (MAX_SKIN_FILE_BYTES + 1) + " -- \"$f\" > \"$tmp\" 2>/dev/null || return 0; " +
  "    h=$(md5sum < \"$tmp\") || exit 1; h=${h%% *}; " +
  "    case $h in *[!0-9a-f]*) exit 1 ;; esac; [ \"${#h}\" = 32 ] || exit 1; " +
  "    row=$(jq -Rsc --arg path \"$f\" --arg hash \"$h\" 'if utf8bytelength <= " + MAX_SKIN_FILE_BYTES + " then {path: $path, hash: $hash, text: .} else empty end' < \"$tmp\") || exit 1; " +
  "    [ -n \"$row\" ] || return 0; " +
  "    printf '%s\\n' \"$row\"; " +
  "    n=$((n + 1)); " +
  "  }; " +
  "  emit_pin() { " +
  "    pd=$1; ps=$2; " +
  "    case $ps in [!A-Za-z0-9]*|*[!A-Za-z0-9_-]*) return 0 ;; esac; " +
  "    [ \"${#ps}\" -le 64 ] || return 0; " +
  "    [ -n \"$pd\" ] && [ -d \"$pd\" ] && [ -n \"$ps\" ] || return 0; " +
  "    if [ -e \"$pd/$ps.toml\" ] || [ -L \"$pd/$ps.toml\" ]; then emit \"$pd/$ps.toml\"; return 0; fi; " +
  "    for pf in \"$pd/$ps\".[Tt][Oo][Mm][Ll]; do " +
  "      [ -e \"$pf\" ] || [ -L \"$pf\" ] || continue; " +
  "      emit \"$pf\"; " +
  "    done; " +
  "  }; " +
  "  for d in \"$userdir\" \"$legacydir\"; do " +
  "    [ -n \"$d\" ] && [ -d \"$d\" ] || continue; " +
  "    for slug in \"$@\"; do emit_pin \"$d\" \"$slug\"; done; " +
  "  done; " +
  "  pinning=0; " +
  "  for d in \"$userdir\" \"$legacydir\"; do " +
  "    [ -n \"$d\" ] && [ -d \"$d\" ] || continue; " +
  "    for f in \"$d\"/*.[Tt][Oo][Mm][Ll]; do " +
  "      [ -e \"$f\" ] || [ -L \"$f\" ] || continue; " +
  "      if [ \"$looked\" -ge \"$hard\" ]; then " +
  "        skipped=1000; break 2; " +
  "      fi; " +
  "      emit \"$f\"; " +
  "    done; " +
  "  done; " +
  "  printf '{\"__meta\":true,\"truncated\":%d}\\n' \"$skipped\"; " +
  // Without pipefail, a failed producer would otherwise publish a partial library.
  "} | jq -es 'if .[-1].__meta == true then {rows: .[:-1], truncated: .[-1].truncated} else error(\"incomplete skin scan\") end'"

// ---------------------------------------------------------------------------
// Post-update hook ownership & digest verification

var HOOK_OWNED_MARKER = "# Added by Barcraft (thepixelgardener.barcraft)."
var HOOK_DIGEST_PREFIX = "# barcraft-digest: "
var HOOK_HEAD = "#!/bin/bash\n" + HOOK_OWNED_MARKER + "\n" + HOOK_DIGEST_PREFIX

var LEGACY_HOOK_MESSAGES = [
  "Omarchy updated its bar. Run scripts/sync-upstream.sh in the Barcraft folder to carry the update over.",
  "Omarchy hat seine Leiste aktualisiert. Führe scripts/sync-upstream.sh im Barcraft-Ordner aus, um das Update zu übernehmen."
]
var LEGACY_HOOK_HEADERS = [
  ["#!/bin/bash",
   "# Added by Barcraft (thepixelgardener.barcraft). Turn \"Check after Omarchy",
   "# updates\" off in Barcraft Studio to remove this file."],
  ["#!/bin/bash",
   HOOK_OWNED_MARKER,
   "# Turn \"Check after Omarchy updates\" off in Barcraft Studio to remove this file."]
]

function shellQuoteSingle(text) {
  return "'" + String(text).replace(/\0/g, "").replace(/'/g, "'\\''") + "'"
}

function legacyUpdateHookCommands(pluginDir, message) {
  return [
    "plugin=" + shellQuoteSingle(pluginDir),
    "[[ -f $plugin/scripts/sync-upstream.sh ]] || exit 0",
    "if ! bash \"$plugin/scripts/sync-upstream.sh\" --check >/dev/null 2>&1; then",
    "  omarchy-notification-send -g " + shellQuoteSingle("󰍜") + " Barcraft " + shellQuoteSingle(message),
    "fi",
    ""
  ]
}

// Self-contained read-only comparison: reads plugin upstream/*.orig files as
// data only and never executes scripts from the mutable plugin checkout while
// Omarchy's update hook runs under cached sudo authorization.
function updateHookCommands(pluginDir, message) {
  return [
    "plugin=" + shellQuoteSingle(pluginDir),
    "upstream=\"${OMARCHY_PATH:-/usr/share/omarchy}/shell/plugins/bar\"",
    "[[ -d $plugin/upstream && -d $upstream ]] || exit 0",
    "changed=0",
    "for f in Bar.qml BarModel.js; do",
    "  base=\"$plugin/upstream/$f.orig\"",
    "  cur=\"$upstream/$f\"",
    "  [[ ! -L $base && -f $base && -r $base && ! -L $cur && -f $cur && -r $cur ]] || continue",
    "  cmp -s -- \"$base\" \"$cur\"",
    "  rc=$?",
    "  if (( rc == 1 )); then changed=1; break; fi",
    "done",
    "if (( changed )); then",
    "  omarchy-notification-send -g " + shellQuoteSingle("󰍜") + " Barcraft " + shellQuoteSingle(message),
    "fi",
    ""
  ]
}

function updateHookScript(pluginDir, message, md5) {
  var body = ["# Turn \"Check after Omarchy updates\" off in Barcraft Studio to remove this file."]
    .concat(updateHookCommands(pluginDir, message)).join("\n")
  return stampUpdateHook(body, md5)
}

function legacyUpdateHookScripts(pluginDir) {
  var out = []
  for (var m = 0; m < LEGACY_HOOK_MESSAGES.length; m++) {
    var commands = legacyUpdateHookCommands(pluginDir, LEGACY_HOOK_MESSAGES[m])
    for (var h = 0; h < LEGACY_HOOK_HEADERS.length; h++) out.push(LEGACY_HOOK_HEADERS[h].concat(commands).join("\n"))
  }
  return out
}

function stampUpdateHook(body, md5) {
  var rest = String(body === undefined || body === null ? "" : body)
  return HOOK_HEAD + md5(rest) + "\n" + rest
}

function isPristineUpdateHook(text, md5, legacy) {
  var s = String(text === undefined || text === null ? "" : text)
  if (s.indexOf(HOOK_HEAD) === 0) {
    var rest = s.slice(HOOK_HEAD.length)
    var digest = rest.slice(0, 32)
    return /^[0-9a-f]{32}$/.test(digest) && rest.charAt(32) === "\n" && md5(rest.slice(33)) === digest
  }
  return Array.isArray(legacy) && s !== "" && legacy.indexOf(s) !== -1
}

// ---------------------------------------------------------------------------
// [bar] icon tokens in ~/.config/omarchy/shell.toml

var ICON_TOKENS = [
  { key: "icon-slot", base: 27 },
  { key: "icon-canvas", base: 16 },
  { key: "icon-font", base: 13 },
  { key: "icon-size", base: 12 }
]
var OWNED_MARKER = "# barcraft"

function iconTokenValues(scale) {
  var out = {}
  for (var i = 0; i < ICON_TOKENS.length; i++) {
    out[ICON_TOKENS[i].key] = Math.max(1, Math.round(ICON_TOKENS[i].base * scale))
  }
  return out
}

function applyBarIconOverrides(text, scale) {
  var src = String(text || "")
  var lines = src.length ? src.split("\n") : []
  var tokenKeys = ICON_TOKENS.map(function(t) { return t.key })
  var want = scale !== null && scale !== undefined && Math.abs(Number(scale) - 1) > 0.001
  var values = want ? iconTokenValues(Number(scale)) : {}

  function parseSectionHeader(trimmed) {
    if (trimmed.charAt(0) !== "[") return null
    var m = trimmed.match(/^\[\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*\]\s*(?:#.*)?$/)
    if (m) return m[1] || m[2] || m[3]
    // Any other TOML table/array-of-tables header (e.g. [[bar]], [a."b"]) starts
    // a non-matching section so its keys are never treated as belonging to [bar].
    return "__other__"
  }

  function isOwnedBarHeader(trimmed) {
    return /^\[bar\]\s*#\s*barcraft$/.test(trimmed)
  }

  function ownedTokenKey(trimmed) {
    var m = trimmed.match(/^([A-Za-z0-9_-]+)\s*=\s*\d+\s+#\s*barcraft$/)
    return (m && tokenKeys.indexOf(m[1]) !== -1) ? m[1] : ""
  }

  function anyTokenKey(trimmed) {
    var m = trimmed.match(/^(?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+))\s*=/)
    var k = m ? (m[1] || m[2] || m[3] || "") : ""
    return (k && tokenKeys.indexOf(k) !== -1) ? k : ""
  }

  function isRootBarDefinition(trimmed) {
    return /^(?:bar|"bar"|'bar')\s*[.=]/.test(trimmed)
  }

  // Advances TOML multiline string delimiter and bracket/brace nesting state
  // across a line, skipping single-line strings and # comments outside strings.
  function scanTomlState(line, state) {
    var mlDelim = state.ml
    var depth = state.depth
    var j = 0
    var n = line.length
    while (j < n) {
      if (mlDelim) {
        if (mlDelim === "\"\"\"" && line.charAt(j) === "\\") { j += 2; continue }
        if (line.substr(j, 3) === mlDelim) { mlDelim = ""; j += 3; continue }
        j++
        continue
      }
      var ch = line.charAt(j)
      if (ch === "#") break
      if (line.substr(j, 3) === "\"\"\"") { mlDelim = "\"\"\""; j += 3; continue }
      if (line.substr(j, 3) === "'''") { mlDelim = "'''"; j += 3; continue }
      if (ch === "\"") {
        j++
        while (j < n && line.charAt(j) !== "\"") {
          if (line.charAt(j) === "\\") j++
          j++
        }
        j++
        continue
      }
      if (ch === "'") {
        j++
        while (j < n && line.charAt(j) !== "'") j++
        j++
        continue
      }
      if (ch === "[" || ch === "{") depth++
      else if ((ch === "]" || ch === "}") && depth > 0) depth--
      j++
    }
    return { ml: mlDelim, depth: depth }
  }

  function ownedBarSectionHasUserLines(startIdx) {
    for (var j = startIdx + 1; j < lines.length; j++) {
      var t = lines[j].trim()
      if (!t) continue
      if (parseSectionHeader(t) !== null) break
      if (ownedTokenKey(t)) continue
      return true
    }
    return false
  }

  var out = []
  var section = ""
  var barHeaderIndex = -1
  var hasRootBarTable = false
  var sawBar = false
  var userKeys = {}
  var droppedOwnedBar = false
  var tomlState = { ml: "", depth: 0 }
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    if (tomlState.ml || tomlState.depth > 0) {
      out.push(line)
      tomlState = scanTomlState(line, tomlState)
      continue
    }
    var trimmed = line.trim()
    var sec = parseSectionHeader(trimmed)
    if (sec !== null) {
      if (/^\[\[\s*(?:bar|"bar"|'bar')\s*\]\]/.test(trimmed)) return src
      if (sec === "bar") {
        if (sawBar || hasRootBarTable) return src
        sawBar = true
      }
      section = sec
      droppedOwnedBar = false
      if (section === "bar" && isOwnedBarHeader(trimmed)) {
        if (ownedBarSectionHasUserLines(i)) {
          out.push("[bar]")
          if (barHeaderIndex < 0) barHeaderIndex = out.length - 1
        } else {
          droppedOwnedBar = true
        }
        continue
      }
      out.push(line)
      if (section === "bar" && barHeaderIndex < 0) barHeaderIndex = out.length - 1
      continue
    }
    if (section === "" && isRootBarDefinition(trimmed)) {
      hasRootBarTable = true
    }
    if (section === "bar") {
      if (droppedOwnedBar && trimmed === "") continue
      if (ownedTokenKey(trimmed)) continue
      var tk = anyTokenKey(trimmed)
      if (tk) userKeys[tk] = true
    }
    out.push(line)
    tomlState = scanTomlState(line, tomlState)
  }

  if (tomlState.ml || tomlState.depth > 0) return src
  if (want) {
    var add = []
    for (var t = 0; t < tokenKeys.length; t++) {
      var key = tokenKeys[t]
      if (userKeys[key]) continue
      add.push(key + " = " + values[key] + " " + OWNED_MARKER)
    }
    if (add.length > 0) {
      if (barHeaderIndex >= 0) {
        out.splice.apply(out, [barHeaderIndex + 1, 0].concat(add))
      } else if (hasRootBarTable) {
        // Root-level `bar.*` or `bar = { ... }` already defines the `bar`
        // table; appending `[bar]` would produce invalid duplicate-table TOML.
        return src
      } else {
        while (out.length > 0 && out[out.length - 1].trim() === "") out.pop()
        if (out.length > 0) out.push("")
        out.push("[bar] " + OWNED_MARKER)
        out = out.concat(add)
      }
    }
  } else if (barHeaderIndex < 0) {
    while (out.length > 0 && out[out.length - 1].trim() === "") out.pop()
  }

  var result = out.join("\n")
  if (result.length > 0 && result.charAt(result.length - 1) !== "\n") result += "\n"
  if (out.length === 0) result = ""
  return result
}

// ---------------------------------------------------------------------------
// Fenced Barcraft entries in ~/.config/omarchy/extensions/omarchy-menu.jsonc

var MENU_BEGIN = "// barcraft:begin"
var MENU_END = "// barcraft:end"

var MENU_HEADER = MENU_BEGIN + " (added by Barcraft; turn \"Show in Omarchy menu\" off in Barcraft Studio to remove)"

// Scan JSONC without reformatting the user's comments or strings. Only claim
// one complete, top-level block of the single-line entries we generate.
// Reject ambiguous ownership instead of deleting a hand-written menu entry.
function inspectMenu(text) {
  var lines = text.split("\n")
  var kept = []
  var json = []
  var inside = false, seen = false, comment = false
  var depth = 0, offset = 0, prev = -1, last = -1
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    var t = line.trim()
    if (!comment && depth === 1) {
      if (t === MENU_BEGIN || t === MENU_HEADER) {
        if (seen) return null
        seen = inside = true
        continue
      }
      if (t === MENU_END) {
        if (!inside) return null
        inside = false
        continue
      }
      if (t.indexOf(MENU_BEGIN) === 0 || t.indexOf(MENU_END) === 0) return null
    }
    if (inside) {
      if (!/^"appearance\.top-bar\.barcraft(?:\.[a-z0-9_-]+)?": \{.*\},$/.test(t)) return null
      try {
        var row = JSON.parse("{" + t.slice(0, -1) + "}")
        if (Object.keys(row).length !== 1) return null
      } catch (e) { return null }
      continue
    }
    kept.push(line)
    for (var j = 0; j < line.length; j++) {
      var c = line.charAt(j)
      if (comment) {
        if (c === "*" && line.charAt(j + 1) === "/") { comment = false; j++ }
        continue
      }
      if (/\s/.test(c)) continue
      if (c === "/" && line.charAt(j + 1) === "/") break
      if (c === "/" && line.charAt(j + 1) === "*") { comment = true; j++; continue }
      if (c === '"') {
        var start = j
        while (++j < line.length && line.charAt(j) !== '"') {
          if (line.charAt(j) === "\\") j++
        }
        if (j >= line.length) return null
        c = line.slice(start, j + 1)
      } else if (c === "{" || c === "[") {
        if (++depth > 64) return null
      } else if (c === "}" || c === "]") {
        if (--depth < 0) return null
        if (json[json.length - 1] === ",") json.pop()
      } else if (!/[:,]/.test(c)) {
        // Keep adjacent scalar tokens separate across comments and whitespace.
        var scalar = j
        while (/[a-zA-Z0-9.+-]/.test(line.charAt(j + 1))) j++
        c = " " + line.slice(scalar, j + 1) + " "
      }
      json.push(c)
      prev = last
      last = offset + j
    }
    offset += line.length + 1
  }
  if (inside || comment || depth !== 0 || json[0] !== "{") return null
  try {
    var menu = JSON.parse(json.join(""))
    return { body: kept.join("\n"), close: last, prev: prev, menu: menu }
  } catch (e) { return null }
}

function applyMenuBlock(text, entries) {
  var edit = menuEdit(text, entries)
  return edit === null ? String(text || "") : edit
}

// null means a conflict. The caller can distinguish this from a menu that
// already matches the requested state, and surface the conflict in Studio.
function menuEdit(text, entries) {
  var src = String(text || "")
  if (!src.trim() && (!entries || !entries.length)) return src
  var info = inspectMenu(src.trim() ? src : "{\n}\n")
  if (!info) return null
  var body = info.body
  if (!entries || entries.length === 0) return body
  for (var k = 0; k < entries.length; k++) {
    if (Object.prototype.hasOwnProperty.call(info.menu, entries[k][0])) return null
  }
  var close = info.close
  var prev = info.prev
  var head = body.slice(0, close)
  if (prev >= 0 && body.charAt(prev) !== "{" && body.charAt(prev) !== ",") {
    head = body.slice(0, prev + 1) + "," + body.slice(prev + 1, close)
  }
  var endIdx = head.length
  while (endIdx > 0 && (head.charCodeAt(endIdx - 1) === 32 || head.charCodeAt(endIdx - 1) === 9)) endIdx--
  head = head.slice(0, endIdx)
  if (head.charAt(head.length - 1) !== "\n") head += "\n"
  var block = ["  " + MENU_HEADER]
  for (var e = 0; e < entries.length; e++) {
    block.push("  " + JSON.stringify(String(entries[e][0])) + ": " + JSON.stringify(entries[e][1]) + ",")
  }
  block.push("  " + MENU_END)
  return head + block.join("\n") + "\n" + body.slice(close)
}

// Allow up to 4 UTF-8 bytes per character and room for the name within
// Linux's 128 KiB limit per argument or environment entry.
var MAX_ARGUMENT_TEXT = 32000

// ---------------------------------------------------------------------------
// Changing Omarchy's background

// omarchy-bar reads shell.json, changes it and writes all of it back, and the
// shell saves Barcraft's settings to the same file on a thread of its own. A
// save still on its way would get lost between the two, so this waits until the
// file holds it, for about a second at most.
// $1 shell.json, $2 Barcraft's last save (bar.barcraft), or empty, $3 the
// background.
var BACKGROUND_SCRIPT =
  "tries=0; " +
  "while [ -n \"$2\" ] && [ \"$tries\" -lt 20 ]; do " +
  "  jq -e --argjson saved \"$2\" '.bar.barcraft == $saved' \"$1\" >/dev/null 2>&1 && break; " +
  "  tries=$((tries + 1)); sleep 0.05; " +
  "done; " +
  "exec omarchy-bar background \"$3\""

function backgroundCommand(configPath, saved, background) {
  return ["sh", "-c", BACKGROUND_SCRIPT, "sh", configPath, saved.length > MAX_ARGUMENT_TEXT ? "" : saved, background]
}

// ---------------------------------------------------------------------------
// When the bar goes: putting back Omarchy's look, or shell.json

// The bar a shell.json names, or "" for a text that is empty, cut short or no
// config at all.
function barIn(text) {
  var config = null
  try { config = JSON.parse(text) } catch (e) {}
  if (!config || typeof config !== "object" || Array.isArray(config)) return ""
  var bar = config.bar || {}
  return typeof bar === "object" ? String(bar.id || "omarchy.bar") : ""
}

// Which file an open descriptor is: a path can lead to another one a moment
// later, and a new file can get the number of one that is gone.
var FILE_ID = "file_id() { stat -Lc '%d:%i:%w' \"/proc/self/fd/$1\" 2>/dev/null; }; "

// Reads shell.json for readSettings: which file it is, who may use it, an empty
// line, and its text.
function readCommand(path) {
  return ["sh", "-c", FILE_ID + PERM + "exec 2>/dev/null 3<\"$1\"; file_id 3 && perm /proc/self/fd/3 && echo && cat <&3", "sh", path]
}

// What readCommand printed, as { file, perm, text }, or null when that names
// another bar or none.
function readSettings(output, id) {
  var head = output.split("\n\n", 1)[0]
  var text = output.slice(head.length + 2)
  var end = head.indexOf("\n")
  return barIn(text) === id ? { file: head.slice(0, end), perm: head.slice(end + 1), text: text } : null
}

// What to keep of shell.json when the bar goes, in the form of readSettings.
// `now` is what the file holds at that moment, or null without the file, and
// `last` what readSettings last returned. Nothing when the file names another bar
// or is gone, because then somebody wanted that, and no more than a process can
// be given.
function settingsToKeep(now, last, id) {
  var bar = now === null ? "omarchy.bar" : barIn(now)
  var kept = last && (bar === id || bar === "") && last.text.length <= MAX_ARGUMENT_TEXT
  return kept ? last : { file: "", perm: "", text: "" }
}

// The bar goes for one of three reasons, and shell.json tells within a few
// seconds which one:
//
// - Another bar takes over. Barcraft's changes to Omarchy last as long as
//   Barcraft is the bar: its blur, icon sizes, menu entries and update hook go
//   when it does, and come back with it (SkinEngine's settleTimer).
// - The shell restarts, or a program that saves shell.json in place emptied it
//   for a moment. It names Barcraft, now or soon, and Barcraft comes back.
// - The same, but Omarchy's defaults replace the file. While it is empty, the
//   shell shows its own bar with its defaults, and saves all of them as soon as
//   the world clock there writes down its first cities (omarchy#12990). That
//   takes every setting of the user's along, so shell.json goes back to what it
//   was.
//
// Runs detached, because by then the bar is gone, and so is the plugin folder
// when Barcraft is being removed.
// $1 shell.json, $2 the file that BARCRAFT_KEEP is from, $3 who may use that,
// $4 Barcraft's id, $5 its folder, $6 the background from before Barcraft's blur,
// or empty, $7 WRITE_FILE_SCRIPT, $8 REMOVE_IF_UNCHANGED_SCRIPT. Then for each
// file with lines of Barcraft's: its path, its MD5, the MD5 without those lines
// and the name of the environment entry holding the remaining text. The last
// two are empty when nothing else is left and the file goes.
// Other users can read command lines. Keep file contents in unexported
// shell variables and clear the transport before starting any helpers.
// Unset the local names first in case they were exported by the parent.
var LEAVE_SCRIPT =
  "config=$1; mine=$2; access=$3; id=$4; folder=$5; before=$6; write=$7; remove=$8; shift 8; " +
  "unset keep icons menu text defaults; " +
  "keep=$BARCRAFT_KEEP; icons=$BARCRAFT_ICONS; menu=$BARCRAFT_MENU; " +
  "unset BARCRAFT_KEEP BARCRAFT_ICONS BARCRAFT_MENU; " +
  // When the bar goes again before this is over, the script started then takes
  // over: it knows what shell.json said last. Its stamp stays when it is done, or
  // one that was held up meanwhile would take itself for the newest.
  "stamp=${XDG_RUNTIME_DIR:+$XDG_RUNTIME_DIR/barcraft-leaving}; " +
  "{ [ -n \"$stamp\" ] && echo $$ >\"$stamp\"; } 2>/dev/null || stamp=; " +
  "is_newest() { [ -z \"$stamp\" ] || { read -r pid <\"$stamp\" && [ \"$pid\" = $$ ]; } 2>/dev/null; }; " +
  // The text of an open file, and the bar it names, if any. The dot keeps the
  // line breaks at the end.
  "read_text() { " +
  "  text=$(cat \"/proc/self/fd/$1\"; echo .); text=${text%.}; " +
  "  bar=$(printf %s \"$text\" | jq -r '.bar.id // \"\" | if . == \"\" then \"omarchy.bar\" else . end' 2>/dev/null); " +
  "}; " +
  FILE_ID + PERM +
  // Keeps the text of an open file, as long as it is clear who may use it.
  "remember() { keep=; access=$(perm \"/proc/self/fd/$1\") && keep=$text; }; " +
  // Opens shell.json, wherever it really is, as descriptor 4. One that is gone
  // counts as an empty one.
  "look() { " +
  "  at=$(readlink -f \"$config\"); " +
  "  { [ -f \"$at\" ] && command exec 4<\"$at\"; } 2>/dev/null || exec 4</dev/null; " +
  "  file=$(file_id 4); read_text 4; " +
  "}; " +
  // Whether Omarchy's defaults replaced the settings by accident: in a new file
  // at the same place, with nothing added but the world clock's cities. Without
  // even those they are somebody's reset.
  "accident() { " +
  "  [ -e \"$folder\" ] && [ \"$at\" = \"$ours\" ] && [ ! \"$at\" -ef /proc/self/fd/3 ] && " +
  "  printf %s \"$text\" | jq -e --slurpfile defaults \"$OMARCHY_PATH/config/omarchy/shell.json\" '" +
  "    $defaults[0] as $plain | . != $plain and del(.bar.layout[][] | select(.id? == \"omarchy.elsewhen\") | .cities) == $plain" +
  "  ' >/dev/null 2>&1; " +
  "}; " +
  "md5() { md5sum | cut -d' ' -f1; }; " +
  "put_back() { " +
  "  printf %s \"$keep\" | sh -c \"$write\" sh \"$at\" \"$(printf %s \"$keep\" | md5)\" 0 0 '' \"$(printf %s \"$defaults\" | md5)\" '' \"$access\" || return; " +
  // The settings are in this file now.
  "  { command exec 3<\"$at\"; } 2>/dev/null; mine=$(file_id 3); " +
  "  omarchy-shell shell reloadConfig >/dev/null 2>&1; " +
  "  logger -t barcraft \"Omarchy's defaults had replaced $config while it was being saved. Put it back.\"; " +
  "}; " +
  "tries=0; ours=; " +
  "while :; do " +
  "  look; next=wait; " +
  "  if [ -z \"$bar\" ] || [ \"$bar\" = \"$id\" ]; then " +
  // The settings, or a program on its way to saving them. The ones from before
  // are only for the file they were in: somebody can have deleted that, or
  // pointed a link at another one, in a folder they share.
  "    [ \"$file\" = \"$mine\" ] || keep=; " +
  // Omarchy replaces the file rather than writing into it, and what a program
  // saves after that goes to the old one, which nothing but descriptor 3 reaches.
  "    mine=$file; ours=$at; exec 3<&4; [ -z \"$bar\" ] || remember 4; " +
  "  elif accident; then " +
  "    mine=$file; defaults=$text; read_text 3; " +
  "    if [ -n \"$bar\" ]; then remember 3; next=put_back; " +
  // A program gets three seconds to finish. Then the settings from before go
  // back.
  "    elif [ \"$tries\" -ge 30 ]; then next=put_back; fi; " +
  // Settings can hold passwords. They don't go where more people can read them.
  "    [ $next = wait ] || { [ -n \"$keep\" ] && [ \"$(perm \"$at\")\" = \"$access\" ]; } || next=leave; " +
  "  else next=leave; fi; " +
  "  is_newest || exit 0; " +
  "  case $next in leave) break ;; put_back) put_back ;; esac; " +
  "  tries=$((tries + 1)); [ \"$tries\" -lt 40 ] || exit 0; " +
  "  sleep 0.1; " +
  "done; " +
  // A background that is no longer glassy was changed since, by the user. So was
  // a Glassy that the settings no longer have a background from before for.
  "if [ -n \"$before\" ] && jq -e --arg before \"$before\" '.bar | .background == \"glassy\" and .barcraft.preBlurBackground == $before' \"$config\" >/dev/null 2>&1; then " +
  "  omarchy-bar background \"$before\" >/dev/null 2>&1 && " +
  // Forgotten once used, so it can't undo a Glassy the user picks later.
  "  bash -c '. omarchy-shell-config && commit \"del(.bar.barcraft.preBlurBackground)\"' >/dev/null 2>&1; " +
  "fi; " +
  "while [ $# -ge 4 ]; do " +
  "  if [ -n \"$3\" ]; then " +
  "    case $4 in " +
  "      BARCRAFT_ICONS) printf %s \"$icons\" ;; " +
  "      BARCRAFT_MENU) printf %s \"$menu\" ;; " +
  "    esac | sh -c \"$write\" sh \"$1\" \"$3\" 0 0 '' \"$2\" ''; " +
  "  else sh -c \"$remove\" sh \"$1\" \"$2\"; fi; " +
  "  shift 4; " +
  "done"

// LEAVE_SCRIPT as Quickshell.execDetached takes it. `shellJson` is { path, keep }
// with settingsToKeep's answer, `plugin` { id, folder }. `files` holds the text
// of shell.toml (icons), omarchy-menu.jsonc (menu) and the update hook (hook),
// each as { path, text }. Also started with nothing to keep or to put back, to
// end one that is still running.
// A file too long for an environment entry keeps Barcraft's lines.
function leaveCommand(shellJson, plugin, preBlurBackground, files, md5, legacyHooks) {
  var edits = []
  var environment = { BARCRAFT_KEEP: shellJson.keep.text }
  function leave(file, next, key) {
    if (next === null || next === file.text || next.length > MAX_ARGUMENT_TEXT) return
    var emptied = /^\s*(?:\{\s*\}\s*)?$/.test(next)
    if (!emptied) environment[key] = next
    edits.push(file.path, md5(file.text), emptied ? "" : md5(next), emptied ? "" : key)
  }
  if (files.icons.text.indexOf(OWNED_MARKER) >= 0) leave(files.icons, applyBarIconOverrides(files.icons.text, 1), "BARCRAFT_ICONS")
  if (files.menu.text.indexOf(MENU_BEGIN) >= 0) leave(files.menu, menuEdit(files.menu.text, null), "BARCRAFT_MENU")
  if (isPristineUpdateHook(files.hook.text, md5, legacyHooks)) leave(files.hook, "")
  var before = preBlurBackground === "none" || preBlurBackground === "opaque" ? preBlurBackground : ""
  return {
    command: ["sh", "-c", LEAVE_SCRIPT, "sh", shellJson.path, shellJson.keep.file, shellJson.keep.perm, plugin.id, plugin.folder,
      before, WRITE_FILE_SCRIPT, REMOVE_IF_UNCHANGED_SCRIPT].concat(edits),
    environment: environment
  }
}

// ---------------------------------------------------------------------------
// Strict semver parser and remote manifest version validator for explicit
// user-initiated Barcraft update checks.

function parseSemver(raw) {
  var m = String(raw || "").trim().match(/^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/)
  if (!m) return null
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)]
}

function compareSemver(a, b) {
  var pa = parseSemver(a)
  var pb = parseSemver(b)
  if (!pa || !pb) return null
  for (var i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1
  }
  return 0
}

function parseRemoteManifestVersion(text, expectedId) {
  var raw = typeof text === "string" ? text : String(text || "")
  if (!raw || raw.length > 16384) return ""
  var obj = null
  try { obj = JSON.parse(raw) } catch (e) { return "" }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return ""
  var wantId = expectedId || "thepixelgardener.barcraft"
  if (typeof obj.id !== "string" || obj.id !== wantId) return ""
  if (typeof obj.version !== "string") return ""
  var parsed = parseSemver(obj.version)
  if (!parsed) return ""
  return parsed[0] + "." + parsed[1] + "." + parsed[2]
}

if (typeof module !== "undefined") {
  module.exports = {
    PERM: PERM,
    WRITE_FILE_SCRIPT: WRITE_FILE_SCRIPT,
    REMOVE_SKIN_FILES_SCRIPT: REMOVE_SKIN_FILES_SCRIPT,
    REMOVE_IF_UNCHANGED_SCRIPT: REMOVE_IF_UNCHANGED_SCRIPT,
    READ_FILE_SCRIPT: READ_FILE_SCRIPT,
    READ_FILE_HASH_SCRIPT: READ_FILE_HASH_SCRIPT,
    MAX_READ_FILE_BYTES: MAX_READ_FILE_BYTES,
    MAX_SCANNED_SKINS: MAX_SCANNED_SKINS,
    MAX_SKIN_FILE_BYTES: MAX_SKIN_FILE_BYTES,
    SCAN_SKINS_SCRIPT: SCAN_SKINS_SCRIPT,
    HOOK_OWNED_MARKER: HOOK_OWNED_MARKER,
    shellQuoteSingle: shellQuoteSingle,
    stampUpdateHook: stampUpdateHook,
    isPristineUpdateHook: isPristineUpdateHook,
    updateHookScript: updateHookScript,
    legacyUpdateHookScripts: legacyUpdateHookScripts,
    applyBarIconOverrides: applyBarIconOverrides,
    applyMenuBlock: applyMenuBlock,
    menuEdit: menuEdit,
    backgroundCommand: backgroundCommand,
    barIn: barIn,
    readCommand: readCommand,
    readSettings: readSettings,
    settingsToKeep: settingsToKeep,
    leaveCommand: leaveCommand,
    parseSemver: parseSemver,
    compareSemver: compareSemver,
    parseRemoteManifestVersion: parseRemoteManifestVersion
  }
}
