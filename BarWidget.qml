pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Mpris
import Quickshell.Wayland
import qs.Ui
import qs.Commons
import qs.Commons as Commons
import "Track.js" as Track

// Shares the playing song to Discord as "Listening to …". The song comes from
// the shell's own MPRIS service; a bundled stdlib-only Python helper talks to
// Discord's local socket. Sharing stays off until the user clicks the icon;
// the choice is saved. By default only music is shared (see Track.isMusic).
BarWidget {
  id: root
  moduleName: "io.github.dfrost90.discord-music"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  // The Discord application the activity is shown under ("Listening to <its name>").
  readonly property string defaultApplicationId: "1584202760662949930"
  readonly property string applicationId: String(setting("applicationId", defaultApplicationId))
  // Off until the user chooses; `chosen` tells a first run from "turned off".
  readonly property bool chosen: setting("sharing", null) !== null
  readonly property bool sharing: setting("sharing", false) === true
  readonly property var onlyPlayers: setting("players", [])
  readonly property var ignoredPlayers: setting("ignore", [])
  readonly property var extraPlayers: setting("allow", [])
  readonly property bool configured: /^[0-9]{5,25}$/.test(applicationId)

  readonly property string helper: decodeURIComponent(String(Qt.resolvedUrl("scripts/discord-presence.py")).replace(/^file:\/\//, ""))
  property var latest: [] // D-Bus names, most recently started first
  property var stoppedAt: ({})
  readonly property var players: Track.byLatest(Mpris.players ? Mpris.players.values : [], latest)
  // Read only to recognize YouTube Music's own web app window; never sent anywhere.
  readonly property var windows: ToplevelManager.toplevels.values.map(function(w) { return { appId: w.appId, title: w.title } })
  readonly property var player: Track.pickPlayer(root.players, onlyPlayers, ignoredPlayers, extraPlayers, root.windows)
  // Playing but neither shared nor refused: the icon changes color to ask about it.
  readonly property var skipped: player ? null : Track.skippedPlayer(root.players, onlyPlayers, ignoredPlayers, extraPlayers, root.windows)
  readonly property bool asking: sharing && connected && skipped !== null
  property bool popupOpen: false
  property string askName: "" // kept while the card is open, even if playback stops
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

  function close() { popupOpen = false }

  // The card about the player that's asking, or else the one playing.
  function ask() {
    var target = root.skipped || root.player || Track.anyPlaying(root.players)
    if (root.popupOpen || !root.sharing || !target) return close()
    root.askName = String(target.identity)
    root.popupOpen = true
  }

  function choose(share) {
    close()
    if (!root.bar) return
    function save(key, list, included) {
      return "omarchy bar set " + root.moduleName + " " + key + " "
        + Util.shellQuote(JSON.stringify(Track.withName(list, root.askName, included))) + " --json"
    }
    var allow = save("allow", root.extraPlayers, share), ignore = save("ignore", root.ignoredPlayers, !share)
    // Add before removing: in between, a player on neither list would be asked about again.
    root.bar.run(share ? allow + " && " + ignore : ignore + " && " + allow)
  }

  Instantiator {
    model: Mpris.players
    delegate: QtObject {
      required property var modelData
      readonly property string name: String(modelData.dbusName)
      readonly property bool playing: modelData.isPlaying
      function note() {
        if (playing) root.latest = Track.started(root.latest, name, Date.now() - (root.stoppedAt[name] || 0))
        else root.stoppedAt[name] = Date.now()
      }
      onPlayingChanged: note()
      Component.onCompleted: if (playing) note()
    }
  }

  // Between songs players briefly stop and fill in details one by one. Wait a
  // moment so Discord gets the new song once, not a blank or half of it first.
  Timer { id: settle; interval: 1000; onTriggered: root.push(false) }

  onPlayerChanged: settle.start()
  Connections {
    target: root.player
    ignoreUnknownSignals: true
    function onPostTrackChanged() { settle.start() }
    function onTrackArtUrlChanged() { settle.start() }
    function onIsPlayingChanged() { settle.start() }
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
    command: ["python3", "-I", root.helper, root.applicationId]
    running: root.sharing && root.configured && !restart.running
    stdinEnabled: true
    stdout: SplitParser {
      // "standby": this screen's copy defers to another bar's copy, which is sharing.
      onRead: function(line) { var w = String(line).trim(); root.connected = w === "connected" || w === "standby" }
    }
    stderr: SplitParser { onRead: function(line) { console.warn("discord-music:", line) } }
    onRunningChanged: {
      root.connected = false
      if (!running && root.sharing && root.configured) restart.start() // it died
      if (running) { root.sent = null; root.push(true) }
    }
  }

  Timer { id: restart; interval: 5000 }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "\u{F066F}"
    dimmed: !(root.sharing && root.connected)
    active: root.asking
    tooltipText: !root.configured ? strings.t("tooltip.noApp")
      : !root.sharing ? strings.t(root.chosen ? "tooltip.off" : "tooltip.firstRun")
      : !root.connected ? strings.t("tooltip.waiting")
      : root.sent ? strings.t("tooltip.song").arg(Track.plain(root.sent.artist ? root.sent.artist + " – " + root.sent.title : root.sent.title))
      : root.skipped ? strings.t("tooltip.skipped").arg(Track.plain(root.skipped.identity))
      : strings.t("tooltip.idle")
    onPressed: function(mouseButton) {
      if (root.popupOpen || root.asking || mouseButton === Qt.RightButton) root.ask()
      else root.toggle()
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(320))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Column {
      id: column
      width: parent.width
      spacing: Style.space(10)

      Text {
        width: parent.width
        textFormat: Text.PlainText
        wrapMode: Text.Wrap
        text: strings.t("card.title").arg(Track.plain(root.askName))
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.subtitle
        font.bold: true
      }
      Text {
        width: parent.width
        textFormat: Text.PlainText
        wrapMode: Text.Wrap
        text: strings.t("card.text")
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }
      Row {
        spacing: Style.space(8)
        Button {
          bordered: true
          focusable: true
          foreground: Commons.Color.popups.text
          selected: Track.has(root.extraPlayers, { identity: root.askName })
          text: strings.t("card.always")
          onClicked: root.choose(true)
        }
        Button {
          bordered: true
          focusable: true
          foreground: Commons.Color.popups.text
          selected: Track.has(root.ignoredPlayers, { identity: root.askName })
          text: strings.t("card.never")
          onClicked: root.choose(false)
        }
      }
    }
  }
}
