pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Mpris
import qs.Ui
import qs.Commons
import "Track.js" as Track

// Shares the playing song to Discord as "Listening to …". The song comes from
// the shell's own MPRIS service; a bundled stdlib-only Python helper talks to
// Discord's local socket. Click toggles sharing; the choice is saved.
BarWidget {
  id: root
  moduleName: "io.github.dfrost90.discord-music"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  // The Discord application the activity is shown under ("Listening to <its name>").
  readonly property string defaultApplicationId: "1584202760662949930"
  readonly property string applicationId: String(setting("applicationId", defaultApplicationId))
  readonly property bool sharing: setting("sharing", true) === true
  readonly property var allowedPlayers: setting("players", [])
  readonly property var ignoredPlayers: setting("ignore", [])
  readonly property bool covers: setting("covers", false) === true
  readonly property bool configured: /^[0-9]{5,25}$/.test(applicationId)

  readonly property string helper: String(Qt.resolvedUrl("scripts/discord-presence.py")).replace(/^file:\/\//, "")
  readonly property var player: Track.pickPlayer(Mpris.players ? Mpris.players.values : [], allowedPlayers, ignoredPlayers)
  property bool connected: false
  property var sent: null

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  function push(force) {
    if (!helperProc.running) return
    var next = Track.payload(root.player, Date.now())
    if (!force && !Track.changed(root.sent, next)) return
    root.sent = next
    helperProc.write(JSON.stringify({ track: next }) + "\n")
  }

  function toggle() {
    if (root.bar) root.bar.run("omarchy bar set " + root.moduleName + " sharing " + (root.sharing ? "false" : "true") + " --json")
  }

  onPlayerChanged: push(false)
  Connections {
    target: root.player
    ignoreUnknownSignals: true
    function onPostTrackChanged() { root.push(false) }
    function onTrackArtUrlChanged() { root.push(false) }
    function onIsPlayingChanged() { root.push(false) }
  }

  // MPRIS doesn't announce position as it advances; poll it while playing to catch seeks.
  Timer {
    interval: 5000
    repeat: true
    running: helperProc.running && root.player !== null
    onTriggered: { root.player.positionChanged(); root.push(false) }
  }

  Process {
    id: helperProc
    command: ["python3", "-I", root.helper, root.applicationId].concat(root.covers ? ["--covers"] : [])
    running: root.sharing && root.configured
    stdinEnabled: true
    stdout: SplitParser {
      onRead: function(line) { root.connected = String(line).trim() === "connected" }
    }
    stderr: SplitParser { onRead: function(line) { console.warn("discord-music:", line) } }
    onRunningChanged: {
      root.connected = false
      if (running) { root.sent = null; root.push(true) }
    }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "\u{F066F}"
    dimmed: !(root.sharing && root.connected)
    tooltipText: !root.configured ? strings.t("tooltip.noApp")
      : !root.sharing ? strings.t("tooltip.off")
      : !root.connected ? strings.t("tooltip.waiting")
      : root.sent ? strings.t("tooltip.song").arg(Track.plain(root.sent.artist ? root.sent.artist + " – " + root.sent.title : root.sent.title))
      : strings.t("tooltip.idle")
    onPressed: function(mouseButton) { root.toggle() }
  }
}
