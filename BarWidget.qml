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
  // Playing but neither shared nor refused.
  readonly property var skipped: player ? null : Track.skippedPlayer(root.players, onlyPlayers, ignoredPlayers, extraPlayers, root.windows)
  // Asked once per player: opening the panel settles it.
  readonly property var askedPlayers: setting("asked", [])
  readonly property var unasked: player ? null : Track.skippedPlayer(root.players, onlyPlayers,
    Track.names(ignoredPlayers).concat(Track.names(askedPlayers)), extraPlayers, root.windows)
  readonly property bool asking: sharing && connected && unasked !== null
  property bool popupOpen: false
  // Only worked out while the panel shows it.
  readonly property var sources: popupOpen || popup.visible
    ? Track.sources(Mpris.players ? Mpris.players.values : [], onlyPlayers, ignoredPlayers, extraPlayers, root.windows) : []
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

  // Saves this widget's settings in one write. Applied here first, so the panel
  // answers at once; the same values then come back from shell.json.
  function save(changes) {
    var entry = { id: root.moduleName }
    for (var key in root.settings) if (key !== "id") entry[key] = root.settings[key]
    for (var changed in changes) entry[changed] = changes[changed]
    root.settings = entry
    if (root.bar && root.bar.shell) root.bar.shell.updateEntryInline(root.moduleName, entry)
  }

  function toggle() { save({ sharing: !root.sharing }) }

  // Counts as started last, so it's shared until another player starts or it stops.
  function prefer(bus) { root.latest = Track.started(root.latest, bus, Infinity) }

  // On every screen's bar, since only one of them talks to Discord.
  function shareNow(bus) {
    var copies = root.bar ? root.bar.moduleWidgets(root.moduleName) : []
    for (var i = 0; i < copies.length; i++) if (copies[i] && copies[i] !== root && copies[i].prefer) copies[i].prefer(bus)
    root.prefer(bus)
  }

  function close() { popupOpen = false }

  function openPanel() {
    if (root.asking) save({ asked: Track.withName(root.askedPlayers, String(root.unasked.identity), true) })
    popupOpen = true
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
      if (mouseButton === Qt.RightButton) root.toggle()
      else if (root.popupOpen) root.close()
      else root.openPanel()
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(340))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Flickable {
      anchors.fill: parent
      contentHeight: column.implicitHeight
      interactive: contentHeight > height
      clip: interactive
      boundsBehavior: Flickable.StopAtBounds

      Column {
        id: column
        width: parent.width
        spacing: Style.space(12)

        Item {
          width: parent.width
          implicitHeight: Math.max(heading.implicitHeight, power.implicitHeight)
          PanelText {
            id: heading
            anchors { left: parent.left; right: power.left; verticalCenter: parent.verticalCenter }
            text: strings.t("tooltip.idle")
            font.pixelSize: Style.font.subtitle
            font.bold: true
          }
          ToggleSwitch {
            id: power
            anchors { right: parent.right; verticalCenter: parent.verticalCenter }
            checked: root.sharing
            onToggled: root.toggle()
          }
        }

        Column {
          width: parent.width
          spacing: Style.space(2)
          PanelSectionHeader { foreground: Commons.Color.popups.text; text: strings.t("panel.now") }
          PanelText {
            width: parent.width
            wrapMode: Text.Wrap
            maximumLineCount: 2
            text: !root.configured ? strings.t("tooltip.noApp")
              : !root.sharing ? strings.t("tooltip.off")
              : !root.connected ? strings.t("tooltip.waiting")
              : root.sent ? Track.songLine(root.sent.title, root.sent.artist)
              : strings.t("panel.nothing")
          }
        }

        PanelSeparator { foreground: Commons.Color.popups.text }

        PanelSectionHeader { foreground: Commons.Color.popups.text; text: strings.t("panel.sources") }

        PanelText {
          visible: root.sources.length === 0
          width: parent.width
          wrapMode: Text.Wrap
          text: strings.t("panel.noSources")
        }

        // Counted, not handed the rows: a new song then updates a row in place
        // instead of rebuilding it under the pointer.
        Repeater {
          model: root.sources.length
          delegate: Column {
            id: row
            required property int index
            readonly property var source: root.sources[index] || ({ name: "", title: "", choice: "", bus: "", ready: false })
            readonly property bool current: root.connected && root.sent !== null && root.player !== null
              && String(root.player.identity) === source.name
            width: column.width
            spacing: Style.space(4)

            // Name and song: click to share this one instead of the current one.
            Item {
              id: pick
              readonly property bool offered: root.sharing && root.connected && row.source.ready && !row.current
              readonly property bool hot: offered && (pickArea.containsMouse || activeFocus)
              function share() { if (offered) root.shareNow(row.source.bus) }
              width: parent.width
              implicitHeight: nameText.implicitHeight + (titleText.visible ? titleText.implicitHeight + Style.space(4) : 0)
              activeFocusOnTab: offered
              Keys.onReturnPressed: share()
              Keys.onEnterPressed: share()
              Keys.onSpacePressed: share()
              MouseArea {
                id: pickArea
                anchors.fill: parent
                enabled: pick.offered
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: pick.share()
              }
              PanelText {
                id: nameText
                anchors { left: parent.left; right: stateText.left; rightMargin: Style.space(8) }
                text: row.source.name
                font.bold: true
              }
              PanelText {
                id: stateText
                anchors { right: parent.right; baseline: nameText.baseline }
                font.pixelSize: Style.font.caption
                font.underline: pick.hot
                color: row.current || pick.hot ? Commons.Color.accent : Commons.Color.popups.text
                text: row.current ? strings.t("panel.sharing")
                  : pick.offered ? strings.t("panel.share")
                  : !row.source.running ? strings.t("panel.notRunning")
                  : row.source.playing && row.source.choice === "music" && !row.source.music ? strings.t("panel.notMusic")
                  : ""
              }
              PanelText {
                id: titleText
                visible: text !== ""
                anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
                font.pixelSize: Style.font.caption
                text: row.source.title || ""
              }
            }
            ButtonGroup {
              foreground: Commons.Color.popups.text
              fontSize: Style.font.caption
              spacing: Style.space(6)
              value: row.source.choice
              // A `players` setting replaces the music rule, so there's no "music only" then.
              options: (Track.names(root.onlyPlayers).length ? [] : [{ value: "music", label: strings.t("panel.music") }])
                .concat([{ value: "all", label: strings.t("panel.all") }, { value: "never", label: strings.t("panel.never") }])
              onChanged: function(value) { root.save(Track.choose(row.source.name, value, root.ignoredPlayers, root.extraPlayers)) }
            }
          }
        }

        PanelText {
          visible: root.sources.length > 0
          width: parent.width
          wrapMode: Text.Wrap
          font.pixelSize: Style.font.caption
          text: strings.t("panel.note")
        }
      }
    }
  }

  // Song and player names come from other programs, so never as markup.
  component PanelText: Text {
    textFormat: Text.PlainText
    elide: Text.ElideRight
    color: Commons.Color.popups.text
    font.family: Style.font.family
    font.pixelSize: Style.font.body
  }
}
