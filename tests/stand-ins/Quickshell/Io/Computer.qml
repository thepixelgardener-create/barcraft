pragma Singleton
import QtQuick
import "../../../../OmarchyFiles.js" as OmarchyFiles

// The computer Barcraft sees in the Qt tests: files in memory, a clipboard, and
// answers to the few commands Barcraft waits for. Any other command succeeds.
QtObject {
  id: computer

  property var files: ({})
  property string clipboard: ""
  // Every command so far, each a list of its words.
  property var commands: []
  // Omarchy was asked for another bar background.
  signal backgroundAsked(string background)

  function hash(path) { return path in files ? Qt.md5(files[path]) : "missing" }
  function matches(path, expected) { return !expected || expected === hash(path) }

  // { code, text } once the command is through, or null while it goes on.
  function run(command, input) {
    commands = commands.concat([Array.from(command)])
    const script = String(command[2])
    const args = command.slice(4)
    switch (script) {
    case OmarchyFiles.READ_FILE_SCRIPT:
      return args[0] in files ? { code: 0, text: files[args[0]] } : { code: 3 }
    case OmarchyFiles.READ_FILE_HASH_SCRIPT:
      return args[0] in files ? { code: 0, text: hash(args[0]) } : { code: 3 }
    case OmarchyFiles.WRITE_FILE_SCRIPT: {
      const [path, sum, keepExisting, executable, old, expected, expectedOld] = args
      if (keepExisting === "1" && path in files) return { code: 2 }
      if (!matches(path, expected) || old && !matches(old, expectedOld)) return { code: 3 }
      if (Qt.md5(input) !== sum) return { code: 1 }
      if (old) delete files[old]
      files[path] = input
      return { code: 0 }
    }
    case OmarchyFiles.REMOVE_SKIN_FILES_SCRIPT:
    case OmarchyFiles.REMOVE_IF_UNCHANGED_SCRIPT:
      for (let i = 0; i < args.length; i += 2) {
        if (args[i] in files && !matches(args[i], args[i + 1])) return { code: 3 }
        delete files[args[i]]
      }
      return { code: 0 }
    case OmarchyFiles.SCAN_SKINS_SCRIPT: {
      const skins = Object.keys(files).filter(path => args.slice(1, 3).indexOf(path.replace(/\/[^\/]*$/, "")) >= 0)
      return { code: 0, text: JSON.stringify({ truncated: 0, rows: skins.map(path => ({ path, text: files[path], hash: hash(path) })) }) }
    }
    case OmarchyFiles.BACKGROUND_SCRIPT:
      backgroundAsked(args[2])
      return { code: 0 }
    }
    if (command[0] === "wl-copy") clipboard = input
    if (script.indexOf("wl-paste") >= 0) return clipboard ? { code: 0, text: clipboard } : { code: 4 }
    if (script.indexOf("inotifywait") >= 0) return null
    return { code: 0 }
  }
}
