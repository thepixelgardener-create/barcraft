// Undo and redo for skin changes (SkinEngine.undo). A look is everything a
// change to a skin can touch:
//
//   { standard, followTheme, targets: { "": target, "DP-1": target, ... } }
//
// with a target for the main skin ("") and one for each display that has its
// own: { id, draft, base, saved }. `draft` is the skin with unsaved edits or
// null, `base` the hash of the file those started from, and `saved` the saved
// skin it wears, or null. Skins are never changed, only replaced, so looks can
// share them.
//
// A step that also turned a Glassy off which the user had picked in Omarchy has
// `glassy`, whether that was on. Every other step leaves Omarchy's background
// to the user, who may have changed it since.

var MAX_LOOKS = 50

function sameTarget(a, b) {
  return !!a && !!b && a.id === b.id
    && (a.draft === b.draft || JSON.stringify(a.draft) === JSON.stringify(b.draft))
}

function same(a, b) {
  var names = Object.keys(a.targets)
  return a.standard === b.standard && a.followTheme === b.followTheme
    && names.length === Object.keys(b.targets).length
    && names.every(function(name) { return sameTarget(a.targets[name], b.targets[name]) })
}

function push(looks, look) {
  var last = looks[looks.length - 1]
  if (last && same(last, look) && last.glassy === look.glassy) return looks
  return looks.concat([look]).slice(-MAX_LOOKS)
}

// The newest look that differs from the present one, and the ones before it.
function previous(looks, now) {
  for (var i = looks.length - 1; i >= 0; i--) {
    var look = looks[i]
    if (!same(look, now) || (look.glassy !== undefined && look.glassy !== now.glassy)) return { look: look, rest: looks.slice(0, i) }
  }
  return null
}

// What to name after going from one look to the other: the main skin ("") if it
// changed, else the displays that did.
function changedDisplays(a, b) {
  var changed = Object.keys(Object.assign({}, a.targets, b.targets)).filter(function(name) {
    return !sameTarget(a.targets[name], b.targets[name])
  })
  var main = a.standard !== b.standard || a.followTheme !== b.followTheme || changed.indexOf("") >= 0
  return main || !changed.length ? [""] : changed.sort()
}

// Passes every target that is on saved skin `id` through `change`.
function updateSkin(looks, id, change) {
  return looks.map(function(look) {
    var targets = {}
    for (var name in look.targets) {
      var target = look.targets[name]
      targets[name] = target.id === id ? change(target) : target
    }
    return Object.assign({}, look, { targets: targets })
  })
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MAX_LOOKS: MAX_LOOKS,
    push: push,
    previous: previous,
    changedDisplays: changedDisplays,
    updateSkin: updateSkin
  }
}
