// QML checks what a property is given and stops the function when it doesn't
// fit; node takes anything. This gives `context`, in which a test runs a QML
// file's functions, the properties that file declares: with their first value,
// and each taking nothing but its own type.
"use strict"
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const FITS = {
  bool: value => typeof value === "boolean",
  int: Number.isInteger,
  double: Number.isFinite,
  real: Number.isFinite,
  string: value => typeof value === "string"
}

module.exports = function qmlTypes(context, file) {
  const qml = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  for (const [, type, name, first] of qml.matchAll(/^  property (bool|int|double|real|string) (\w+)(?:: (true|false|-?[\d.]+|"[^"\\]*")$)?/gm)) {
    let value
    const set = next => {
      assert.ok(FITS[type](next), `${file}: "${name}" is ${type} and was given ${JSON.stringify(next)}`)
      value = next
    }
    if (name in context) set(context[name])
    else if (first) set(JSON.parse(first))
    else continue
    Object.defineProperty(context, name, { get: () => value, set, enumerable: true, configurable: true })
  }
  return context
}
