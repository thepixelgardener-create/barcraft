import QtQuick
import QtQuick.Layouts
import "kit/Theme"
import "kit/Theme" as Kit

// BEHAVIOR tab: auto-hide, Omarchy integration toggles, and About/Updates.
Column {
  id: tab

  required property var studio
  required property var look
  readonly property bool restartNeeded: !!studio.engine && studio.engine.restartNeeded

  width: parent ? parent.width : 0
  spacing: Style.spacing.xxs

  StudioStandardHint { studio: tab.studio }

  StudioSection {
    studio: tab.studio
    title: tab.studio.tr("section.visibility", "Visibility")

    StudioToggleRow {
      studio: tab.studio
      navKey: "autoHide"
      label: tab.studio.tr("label.autoHide", "Auto-hide")
      hint: tab.studio.tr("label.autoHideHint", "")
      checked: tab.look.autoHide
      onToggled: tab.studio.engine.toggleAutoHide(tab.studio.screenTarget)
    }

    StudioChoiceRow {
      studio: tab.studio
      navKey: "autohideWhen"
      visible: tab.look.autoHide
      label: tab.studio.sharedLabel(tab.studio.tr("label.autohideWhen", "Hide"))
      value: tab.studio.engine ? tab.studio.engine.prefs.autohideWhen : "always"
      options: [
        { value: "always", label: tab.studio.tr("autohideWhen.always", "Always") },
        { value: "windows", label: tab.studio.tr("autohideWhen.windows", "Only with windows") }
      ]
      onPicked: function(v) { tab.studio.engine.setPref("autohideWhen", v) }
    }

    StudioSliderRow {
      studio: tab.studio
      navKey: "autohideDelay"
      visible: tab.look.autoHide
      label: tab.studio.sharedLabel(tab.studio.tr("label.autohideDelay", "Hide after"))
      valueText: tab.studio.num(tab.studio.engine ? tab.studio.engine.prefs.autohideDelay : 320) + " ms"
      minimum: 100
      maximum: 3000
      step: 50
      value: tab.studio.engine ? tab.studio.engine.prefs.autohideDelay : 320
      onChangedValue: function(v) { tab.studio.engine.setPref("autohideDelay", Math.round(v)) }
    }

    StudioToggleRow {
      studio: tab.studio
      navKey: "revealOnWorkspace"
      visible: tab.look.autoHide
      label: tab.studio.sharedLabel(tab.studio.tr("label.revealOnWorkspace", "Peek on workspace switch"))
      hint: tab.studio.tr("label.revealOnWorkspaceHint", "")
      checked: tab.studio.engine ? tab.studio.engine.prefs.revealOnWorkspace : false
      onToggled: tab.studio.engine.setPref("revealOnWorkspace", !tab.studio.engine.prefs.revealOnWorkspace)
    }
  }

  StudioSection {
    studio: tab.studio
    title: tab.studio.tr("section.omarchy", "Omarchy")

    StudioToggleRow {
      studio: tab.studio
      navKey: "omarchyMenu"
      label: tab.studio.tr("label.omarchyMenu", "Show in Omarchy menu")
      hint: tab.studio.tr("label.omarchyMenuHint", "")
      checked: tab.studio.engine ? tab.studio.engine.prefs.omarchyMenu : false
      onToggled: tab.studio.engine.setPref("omarchyMenu", !tab.studio.engine.prefs.omarchyMenu)
    }

    StudioToggleRow {
      studio: tab.studio
      navKey: "updateCheck"
      label: tab.studio.tr("label.updateCheck", "Check after Omarchy updates")
      hint: tab.studio.tr("label.updateCheckHint", "")
      checked: tab.studio.engine ? tab.studio.engine.prefs.updateCheck : false
      onToggled: tab.studio.engine.setPref("updateCheck", !tab.studio.engine.prefs.updateCheck)
    }
  }

  StudioSection {
    studio: tab.studio
    title: tab.studio.tr("section.about", "About")

    RowLayout {
      width: parent.width - Style.spacing.rowPaddingX * 2
      x: Style.spacing.rowPaddingX
      spacing: Style.spacing.sm

      Text {
        Layout.fillWidth: true
        textFormat: Text.PlainText
        text: tab.studio.tr("about.meta", "Barcraft %1 · %2 · %3")
          .arg(tab.studio.engine && tab.studio.engine.pluginVersion ? tab.studio.engine.pluginVersion : "")
          .arg(tab.studio.engine ? tab.studio.engine.pluginLicense : "MIT")
          .arg(tab.studio.engine ? tab.studio.engine.pluginAuthor : "frueh")
        color: tab.studio.dimFg
        font.family: Style.font.family
        font.pixelSize: Style.font.caption
        elide: Text.ElideRight
      }

      Text {
        visible: tab.restartNeeded || (!!tab.studio.engine && tab.studio.engine.updateState !== "idle")
        textFormat: Text.PlainText
        text: {
          if (!tab.studio.engine) return ""
          if (tab.restartNeeded) return tab.studio.formatNotice(tab.studio.tr("about.installed", "v%1 installed"), tab.studio.engine.installedVersion)
          var st = tab.studio.engine.updateState
          if (st === "checking") return tab.studio.tr("about.checking", "Checking…")
          if (st === "uptodate") return tab.studio.tr("about.upToDate", "Up to date")
          if (st === "available") return tab.studio.formatNotice(tab.studio.tr("about.updateAvailable", "v%1 available"), tab.studio.engine.remoteVersion)
          if (st === "ahead") return tab.studio.formatNotice(tab.studio.tr("about.ahead", "Ahead of main (%1)"), tab.studio.engine.remoteVersion)
          if (st === "error") return tab.studio.tr("about.checkFailed", "Check failed")
          return ""
        }
        color: tab.restartNeeded || (tab.studio.engine && tab.studio.engine.updateState === "available") ? Kit.Color.accent
          : (tab.studio.engine && tab.studio.engine.updateState === "error" ? Kit.Color.urgent : tab.studio.dimFg)
        font.family: Style.font.family
        font.pixelSize: Style.font.caption
        font.bold: tab.restartNeeded || (!!tab.studio.engine && tab.studio.engine.updateState === "available")
      }
    }

    Flow {
      width: parent.width - Style.spacing.rowPaddingX * 2
      x: Style.spacing.rowPaddingX
      topPadding: Style.spacing.xs
      spacing: Style.spacing.sm

      StudioActionButton {
        studio: tab.studio
        navKey: "updateAction"
        navGrid: true
        readonly property bool updateReady: !!tab.studio.engine && tab.studio.engine.updateState === "available"
        text: tab.restartNeeded ? tab.studio.tr("action.restartShell", "Restart shell") : updateReady
          ? tab.studio.tr("action.updateNow", "Update")
          : (tab.studio.engine && tab.studio.engine.updateState === "checking"
            ? tab.studio.tr("about.checking", "Checking…")
            : tab.studio.tr("action.checkUpdates", "Check updates"))
        iconText: tab.restartNeeded ? "󰜉" : updateReady ? "󰇚" : "󰚰"
        selected: tab.restartNeeded || updateReady
        onTriggered: {
          if (!tab.studio.engine) return
          if (tab.restartNeeded) tab.studio.engine.restartShell()
          else if (updateReady) tab.studio.engine.requestPluginUpdate()
          else tab.studio.engine.checkForUpdates()
        }
      }

      StudioActionButton {
        studio: tab.studio
        navKey: "shareSkins"
        navGrid: true
        text: tab.studio.tr("action.shareSkins", "Share skins")
        iconText: "󰌹"
        onTriggered: if (tab.studio.engine) tab.studio.engine.openShareSkins()
      }

      StudioActionButton {
        studio: tab.studio
        navKey: "openGithub"
        navGrid: true
        text: tab.studio.tr("action.github", "GitHub")
        iconText: "󰊤"
        onTriggered: if (tab.studio.engine) tab.studio.engine.openRepository()
      }

      StudioActionButton {
        studio: tab.studio
        navKey: "openIssues"
        navGrid: true
        text: tab.studio.tr("action.issues", "Issues")
        iconText: "󰗖"
        onTriggered: if (tab.studio.engine) tab.studio.engine.openIssues()
      }
    }
  }
}
