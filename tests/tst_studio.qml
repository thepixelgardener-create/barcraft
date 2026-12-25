import QtQuick
import QtTest
import Quickshell.Io
import qs.Commons as Commons
import ".."
import "../SkinParser.js" as SkinParser

// The real engine and the real Studio on a pretend computer (stand-ins/), so
// QML itself checks every line that runs. Anything it complains about fails.
Item {
  id: desk
  width: 480
  height: 800

  readonly property string skins: engine.userSkinsDir + "/"
  property var config: ({ bar: { background: "none", layout: { right: [{ id: "thepixelgardener.barcraft" }] } } })
  function changeConfig(change) {
    const next = JSON.parse(JSON.stringify(config))
    change(next)
    config = next
    return true
  }

  SkinEngine {
    id: engine
    manifest: ({ version: pluginVersion })
    barConfig: desk.config.bar
    onBarConfigChanged: applyConfigBlock()
    shellApi: QtObject { function mutateShellConfig(change) { return desk.changeConfig(change) } }
  }

  Connections {
    target: Computer
    function onBackgroundAsked(background) { tests.setBackground(background) }
  }

  Commons.Translations {
    id: words
    directory: Qt.resolvedUrl("../i18n")
  }

  StudioContent {
    id: studio
    width: 450
    engine: engine
    strings: words
    hostScreenName: "DP-1"
    maxHeight: 460
  }

  TestCase {
    id: tests
    name: "Studio"
    when: windowShown

    function init() {
      failOnWarning(/.?/)
      tryCompare(engine, "settled", true, 5000)
    }

    // The part of Studio that scrolls.
    readonly property var list: Array.from(studio.children).find(child => typeof child.ensureVisible === "function")
    function builtin(id) { return engine.findSkinById(id) }
    function edited(id, changes) { return Object.assign(SkinParser.copySkin(builtin(id)), changes) }
    function controls() { return studio.visibleNav().map(entry => entry.item) }
    function control(key) { return controls().find(item => item.navKey === key) }

    // Studio as if just opened on <tab>, with these settings.
    function open(tab, settings, screen, artworkOnly) {
      setBackground("none")
      engine.applyState(Object.assign(SkinParser.stateFromJson({ skin: "floating", followTheme: false }, builtin), settings))
      studio.renamingId = ""
      studio.artworkOnly = !!artworkOnly
      studio.colorTarget = "surface"
      studio.selectScreenTarget(screen || "")
      studio.setTab(tab)
      wait(0)
    }

    // Calls <use> with every control Studio has, each in Studio as just opened.
    // Together the scenes show them all.
    function eachControl(use) {
      Computer.files = { [desk.skins + "mine.toml"]: '[bar-skin]\nname = "Mine"\npreset = "islands"\n' }
      Computer.clipboard = '[bar-skin]\nname = "Pasted"\npreset = "crystal"\n'
      Commons.Color.loadShell('[bar-skin]\nname = "The theme\'s"\npreset = "liquid"\n')
      engine.rescanUserSkins()
      tryVerify(() => engine.userSkins.length === 1)
      const scenes = {
        "a plain skin": [{ activeSkinId: "islands", draft: edited("islands", { shadow: true, bezel: "raised" }) }],
        "a signature that hides": [{ activeSkinId: "matrix", draft: edited("matrix", { visibility: "autohide" }) }],
        "one display's own skin": [{ monitors: { "DP-1": "frosted" }, draft: edited("floating", { height: 40 }) }, "DP-1"],
        "one display's own edits": [{ monitorDrafts: { "DP-2": edited("islands", { height: 40 }) } }, "DP-2"],
        "displays with skins of their own": [{ monitors: { "DP-1": "capsule", "DP-2": "matrix" } }],
        "Omarchy standard over a skin that hides": [{ standard: true, activeSkinId: "frosted", draft: edited("frosted", { visibility: "autohide" }) }],
        "artwork only": [{ activeSkinId: "lumon" }, "", true]
      }
      const listed = ["Content", "ColorsTab", "GeometryTab", "SurfaceTab", "BehaviorTab"].map(name => read("../Studio" + name + ".qml"))
        .join("").match(/navKey: "[^"]+"/g).map(line => line.slice(9, -1))
      const shown = {}
      for (const scene in scenes) for (const tab of studio.tabs) {
        const [settings, screen, artworkOnly] = scenes[scene]
        open(tab, settings, screen, artworkOnly)
        for (const key of controls().map(item => item.navKey)) {
          open(tab, settings, screen, artworkOnly)
          use(control(key), scene + ", " + tab + ", " + key)
          shown[key] = true
        }
      }
      compare(listed.filter(key => !shown[key]), [], "controls that never showed")
    }

    function test_every_control_works_by_keyboard() {
      eachControl((item, at) => {
        const first = look(), files = saved().length
        studio.keyboardMode = true
        studio.setCurrent(item)
        // Buttons and tiles leave left and right to the cursor.
        if (!item.navGrid && !item.triggered) verify(works(item, () => item.adjust(1), at) || works(item, () => item.adjust(-1), at), at + ": left and right do nothing")
        // The tile of the skin that is on, and a slider that can't be automatic.
        if (item.chosen !== true && item.autoAvailable !== false) verify(works(item, () => item.activate(), at), at + ": does nothing")
        // Whatever Studio can make, someone else can paste.
        const back = SkinParser.inspectToml(engine.exportToml(studio.screenTarget), "back", "user", builtin)
        compare(back.errors.concat(back.adjustments), [], at)
        while (engine.undo()) wait(0)
        if (saved().length === files) compare(look(), first, at + ": undone")
      })
    }

    function test_every_control_works_by_mouse() {
      eachControl((item, at) => {
        if (item.chosen === true) return
        studio.keyboardMode = false
        waitForRendering(studio)
        const click = (x, y) => {
          if (!item.inHeader && !item.inFooter) list.ensureVisible(item)
          mouseClick(item, x, y)
        }
        let hit = false
        for (const y of [0.5, 0.2, 0.8])
          for (let x = item.width - 6; x > 0 && !hit; x -= 12) hit = works(item, () => click(x, item.height * y), at, 0)
        verify(hit, at + ": no click does anything")
      })
    }

    function test_buttons_do_what_they_say() {
      const press = (key, screen) => {
        open("behavior", { monitors: { "DP-1": "frosted" }, draft: edited("floating", { height: 40 }),
          monitorDrafts: { "DP-1": edited("frosted", { height: 44 }) } }, screen)
        control(key).activate()
        wait(0)
        // What the main skin, DP-1 and DP-2 look like then.
        return ["", "DP-1", "DP-2"].map(name => { const skin = engine.committedSkinFor(name); return skin.id + " " + skin.height })
      }
      compare(press("reset", ""), ["floating auto", "frosted 44", "floating auto"])
      compare(press("reset", "DP-1"), ["floating 40", "frosted auto", "floating 40"])
      compare(press("useMain", "DP-1"), ["floating 40", "floating 40", "floating 40"])
      compare(press("resetMainDraft", "DP-2"), ["floating auto", "frosted 44", "floating auto"])
      press("editMainDraft", "DP-2")
      compare(studio.screenTarget, "")
      for (const [key, page] of [["openGithub", ""], ["openIssues", "/issues"], ["shareSkins", "/issues/4"]]) {
        press(key, "")
        tryVerify(() => String(Computer.commands[Computer.commands.length - 1]) === "xdg-open," + engine.repositoryUrl + page, 1000, key)
      }
    }

    function test_every_color_can_be_picked() {
      const fields = { surface: "customBackground", foreground: "customForeground", accent: "customAccent", gradient: "gradientTo" }
      for (const target in fields) {
        open("colors", { draft: edited("islands", { fill: "gradient" }) })
        studio.colorTarget = target
        control("color").adjust(1)
        const { [fields[target]]: color } = engine.customSkin
        verify(/^theme\.\w+$|^#[0-9a-f]{6}$/.test(color), target + ": " + color)
      }
    }

    function setBackground(background) { desk.changeConfig(config => { config.bar.background = background }) }

    function test_the_blur_switch_turns_off_what_it_shows() {
      open("surface")
      const blur = control("blur")
      for (const [picked, after] of [["none", "none"], ["opaque", "opaque"], ["glassy", "none"]]) {
        setBackground(picked)
        if (!blur.checked) blur.activate()
        tryCompare(blur, "checked", true)
        blur.activate()
        tryVerify(() => desk.config.bar.background === after && !engine.changingBackground, 1000, picked)
        compare([blur.checked, engine.preBlurBackground], [false, ""])
      }
    }

    // A skin that leaves its opacity to Omarchy follows the Glassy picked there,
    // not the one turned on for a blurred skin. Every value on the way counts.
    function test_a_blurred_skin_leaves_the_others_as_they_are() {
      open("presets")
      const seen = []
      engine.look.effectiveAlphaChanged.connect(() => seen.push(engine.look.effectiveAlpha))
      const shows = (change, background, alphas) => {
        seen.length = 0
        change()
        tryVerify(() => desk.config.bar.background === background && !engine.changingBackground)
        compare(seen, alphas)
      }
      shows(() => engine.selectForScreen("DP-2", "frosted"), "glassy", [])
      shows(() => engine.selectForScreen("DP-2", ""), "none", [])
      shows(() => engine.selectSkin("frosted"), "glassy", [0.76])
      shows(() => engine.selectSkin("floating"), "none", [1])
      shows(() => setBackground("glassy"), "glassy", [0.35])
      shows(() => engine.setBlur(false), "none", [1])
    }

    function type(text) {
      for (const letter of text) keyClick(letter)
      keyClick(Qt.Key_Return)
    }
    function saved() { return Object.keys(Computer.files).filter(file => file.startsWith(desk.skins)).map(file => file.slice(desk.skins.length)) }

    function test_a_skin_is_pasted_saved_renamed_and_deleted() {
      Computer.files = {}
      engine.rescanUserSkins()
      open("presets")
      tryVerify(() => engine.userSkins.length === 0)
      Computer.clipboard = '[bar-skin]\nname = "From a friend"\npreset = "crystal"\nheight = 41\n'
      control("pasteHero").activate()
      tryCompare(engine, "hasCustomDraft", true)
      control("skinName").activate()
      type("mine")
      tryCompare(engine, "activeSkinId", "mine")
      compare([engine.hasCustomDraft, saved(), engine.committedSkinFor("").height], [false, ["mine.toml"], 41])

      control("card:mine").textKey("r")
      type("ours")
      tryCompare(engine, "activeSkinId", "ours")
      compare(saved(), ["ours.toml"])
      tryVerify(() => studio.navCurrent && studio.navCurrent.navKey === "card:ours")

      // Another skin under the same name asks before it replaces the first.
      engine.selectSkin("islands")
      engine.updateField("height", 33)
      const height = () => SkinParser.parseToml(Computer.files[desk.skins + "ours.toml"], "ours", "user").height
      control("skinName").activate()
      type("ours")
      tryVerify(() => studio.confirmOverwriteName === "ours")
      compare([height(), studio.statusError], [41, true])
      control("save").activate()
      tryCompare(engine, "activeSkinId", "ours")
      compare(height(), 33)

      // One that changed in the meantime asks once more, and keeps the name.
      engine.selectSkin("islands")
      engine.updateField("height", 35)
      control("skinName").activate()
      type("ours")
      tryVerify(() => studio.confirmOverwriteName === "ours")
      const elsewhere = '[bar-skin]\nname = "ours"\npreset = "matrix"\nheight = 50\n'
      Computer.files[desk.skins + "ours.toml"] = elsewhere
      control("save").activate()
      tryVerify(() => studio.confirmOverwriteHash === Qt.md5(elsewhere))
      compare([height(), studio.statusError], [50, true])
      control("save").activate()
      tryCompare(engine, "activeSkinId", "ours")
      compare([height(), saved()], [35, ["ours.toml"]])

      control("card:ours").remove()
      wait(50)
      compare(saved(), ["ours.toml"])
      control("card:ours").remove()
      tryVerify(() => saved().length === 0)
      compare([engine.hasCustomDraft, engine.committedSkinFor("").height], [true, 35])
    }

    // The gallery is all pictures. A name shows on the tile that is previewed.
    function test_a_tile_says_its_name_when_pointed_at() {
      Computer.files = { [desk.skins + "mine.toml"]: '[bar-skin]\nname = "Mine"\npreset = "islands"\n' }
      engine.rescanUserSkins()
      tryVerify(() => engine.userSkins.length === 1)
      open("presets")
      const tiles = controls().filter(item => item.navGrid && item.title)
      verify(tiles.length > engine.builtinSkins.length)
      const says = (item, name) => item.visible && (item.text === name || Array.from(item.children).some(child => says(child, name)))
      const named = () => tiles.filter(tile => says(tile, tile.title)).map(tile => tile.title)
      studio.keyboardMode = false
      mouseMove(studio, 1, 1)
      tryVerify(() => named().length === 0, 1000, "at rest: " + named())
      for (const tile of tiles) {
        list.ensureVisible(tile)
        mouseMove(tile, tile.width / 2, tile.height / 2)
        tryVerify(() => String(named()) === tile.title, 1000, tile.title + " under the pointer: " + named())
      }
      mouseMove(studio, 1, 1)
      studio.keyboardMode = true
      for (const tile of tiles) {
        studio.setCurrent(tile)
        compare(named(), [tile.title])
      }
      // Its own name stays there while it is typed anew.
      const mine = control("card:mine")
      studio.setCurrent(mine)
      mine.textKey("r")
      studio.keyboardMode = false
      verify(says(mine, "Mine"))
      keyClick(Qt.Key_Escape)
      tryVerify(() => named().length === 0)
    }

    // A message, the key hints under it and a bar of another height all take
    // room from the list, also after the cursor has moved.
    function test_the_cursor_stays_in_view() {
      open("presets")
      engine.updateField("height", 40)
      engine.undo()
      const seen = item => {
        const top = item.mapToItem(list, 0, 0).y
        return top >= 0 && top + item.height <= list.height
      }
      studio.showStatus("Saved", false)
      let last = null
      for (studio.navMove(0, 1); studio.navCurrent !== last; studio.navMove(0, 1)) {
        last = studio.navCurrent
        wait(0)
        verify(last.inHeader || seen(last), last.navKey)
      }
      waitForRendering(studio)
      verify(seen(last), "at first")
      studio.statusMessage = ""
      tryVerify(() => studio.implicitHeight > 0 && seen(last), 1000, "once the message is gone")
      wait(50)
      verify(seen(last), "and after a moment")
      studio.maxHeight -= 40
      tryVerify(() => seen(last), 1000, "with less room")
      studio.maxHeight += 40
      // Whoever scrolls with the mouse is left alone.
      studio.keyboardMode = false
      list.flickable.contentY = 0
      studio.maxHeight -= 40
      wait(50)
      compare(list.flickable.contentY, 0)
      studio.maxHeight += 40
    }

    // What the bars wear.
    function look() {
      const { skin, standard, followTheme, draft, monitors, monitorDrafts } = JSON.parse(engine.stateJson())
      return { skin, standard, followTheme, draft, monitors, monitorDrafts }
    }
    // Whether using <item> changes anything. A switch then has to be the other way.
    function works(item, use, at, frames) {
      const on = item.checked
      if (!changes(use, frames)) return false
      if (on !== undefined) tryCompare(item, "checked", !on, 1000, at)
      return true
    }
    // Whether a click changes anything at all.
    function changes(click, frames = 5) {
      const world = () => JSON.stringify([engine.stateJson(), engine.updateState, studio.activeTab, studio.screenTarget, studio.artworkOnly,
        studio.colorTarget, studio.textEditing, studio.statusMessage, list.flickable.contentHeight,
        // Those with "sh" read and write files, which goes on by itself too.
        Computer.commands.filter(command => command[0] !== "sh")])
      tryVerify(() => !engine.changingBackground)
      const before = world()
      click()
      wait(0)
      // Some of it takes a frame or two.
      for (let i = 0; i < frames && world() === before; i++) wait(20)
      return world() !== before
    }

    function read(file) {
      const request = new XMLHttpRequest()
      request.open("GET", Qt.resolvedUrl(file), false)
      request.send()
      return request.responseText
    }
  }
}
