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
  if (looks.length > 0 && same(looks[looks.length - 1], look)) return looks
  return looks.concat([look]).slice(-MAX_LOOKS)
}

// The newest look that differs from the present one, and the ones before it.
function previous(looks, now) {
  for (var i = looks.length - 1; i >= 0; i--) {
    if (!same(looks[i], now)) return { look: looks[i], rest: looks.slice(0, i) }
  }
  return null
}

// The one display that differs between two looks, or "" when it's the main
// skin or more than one.
function changedDisplay(a, b) {
  if (a.standard !== b.standard || a.followTheme !== b.followTheme) return ""
  var changed = Object.keys(Object.assign({}, a.targets, b.targets)).filter(function(name) {
    return !sameTarget(a.targets[name], b.targets[name])
  })
  return changed.length === 1 ? changed[0] : ""
}

// Passes every target that is on saved skin `id` through `change`.
function updateSkin(looks, id, change) {
  return looks.map(function(look) {
    var targets = {}
    for (var name in look.targets) {
      var target = look.targets[name]
      targets[name] = target.id === id ? change(target) : target
    }
    return { standard: look.standard, followTheme: look.followTheme, targets: targets }
  })
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MAX_LOOKS: MAX_LOOKS,
    push: push,
    previous: previous,
    changedDisplay: changedDisplay,
    updateSkin: updateSkin
  }
}
