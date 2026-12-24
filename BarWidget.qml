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
  property string picked: "" // the one chosen in the panel, ahead of those
  readonly property var players: Track.byLatest(Mpris.players ? Mpris.players.values : [], picked ? [picked].concat(latest) : latest)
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
  property bool usingKeys: false // moved around by keyboard since the panel opened
  property string expanded: "" // the player whose choices are unfolded
  // Only worked out while the panel shows it.
  readonly property var sources: popupOpen || popup.visible
    ? Track.sources(Mpris.players ? Mpris.players.values : [], onlyPlayers, ignoredPlayers, extraPlayers, root.windows) : []
  property bool connected: false
  property bool discordClosed: false
  readonly property bool live: sharing && connected && sent !== null
  // The desktop app to offer when it's closed, or "". Not Omarchy's own "Discord"
  // launcher: that's the web version, which no other program can send a status to.
  readonly property string discordApp: ["discord", "com.discordapp.Discord", "discord_discord", "discord-ptb", "discord-canary",
    "vesktop", "dev.vencord.Vesktop"].find(function(id) {
      var app = DesktopEntries.applications.values.length ? DesktopEntries.byId(id) : null
      return app && String(app.execString).indexOf("webapp") < 0
    }) || ""
  property var sent: null

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  function push(force) {
    if (!helperProc.running) return
    var next = root.sharing ? Track.payload(root.player, Date.now()) : null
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

  // Shared until it stops, whatever else starts meanwhile.
  function prefer(bus) {
    root.latest = Track.started(root.latest, bus, Infinity)
    root.picked = bus
  }

  // On every screen's bar, since only one of them talks to Discord.
  function shareNow(bus) {
    var copies = root.bar ? root.bar.moduleWidgets(root.moduleName) : []
    for (var i = 0; i < copies.length; i++) if (copies[i] && copies[i] !== root && copies[i].prefer) copies[i].prefer(bus)
    root.prefer(bus)
  }

  function close() { popupOpen = false }

  function choiceName(choice) {
    return choice === "all" ? strings.t("panel.all") : choice === "never" ? strings.t("panel.never") : strings.t("panel.music")
  }

  // A row's one word: what clicking it does, or else why it isn't shared.
  function stateOf(source, current, offered) {
    return current ? strings.t("panel.sharing") : offered ? strings.t("panel.share")
      : source.choice === "never" || !source.running ? choiceName(source.choice)
      : !source.playing ? strings.t("panel.paused")
      : source.choice !== "music" || source.music ? ""
      : strings.t(source.waiting ? "panel.noTitle" : "panel.notMusic")
  }

  // The player's own app icon, or "". Looked up by name first: a browser started from
  // another app can report that app's desktop entry as its own.
  function iconFor(source) {
    if (!source.name || !DesktopEntries.applications.values.length) return ""
    var name = Track.shortName(source.name)
    var app = DesktopEntries.heuristicLookup(name) || DesktopEntries.heuristicLookup(name.toLowerCase().replace(/ /g, "-")) || (source.entry ? DesktopEntries.byId(source.entry) : null)
    var icon = app ? String(app.icon || "") : ""
    return icon.charAt(0) === "/" ? "file://" + icon : icon ? Quickshell.iconPath(icon, true) : ""
  }

  // The panel's main line: the song sent to Discord, or why there is none.
  function summary() {
    if (!root.configured) return strings.t("tooltip.noApp")
    if (!root.sharing) return strings.t(root.chosen ? "tooltip.off" : "panel.welcome")
    if (root.discordClosed) return strings.t(root.discordApp ? "tooltip.closed" : "panel.needsApp")
    if (!root.connected) return strings.t("tooltip.waiting")
    if (root.sent) return Track.songLine(root.sent.title, root.sent.artist)
    var why = Track.whyNothing(root.sources), name = Track.shortName(why.name)
    return why.key === "waiting" ? strings.t("panel.waiting")
      : why.key === "skipped" ? strings.t("panel.skipped").arg(name)
      : why.key === "blocked" ? strings.t("panel.blocked").arg(name)
      : strings.t("panel.idle")
  }

  function openPanel() {
    expanded = root.asking ? String(root.unasked.identity) : ""
    if (root.asking) save({ asked: Track.withName(root.askedPlayers, expanded, true) })
    usingKeys = false
    popupOpen = true
  }

  Instantiator {
    model: Mpris.players
    delegate: QtObject {
      required property var modelData
      readonly property string name: String(modelData.dbusName)
      readonly property bool playing: modelData.isPlaying
      function note() {
        if (!playing) { root.stoppedAt[name] = Date.now(); return }
        var stoppedFor = Date.now() - (root.stoppedAt[name] || 0)
        root.latest = Track.started(root.latest, name, stoppedFor)
        root.picked = Track.keepPick(root.picked, name, stoppedFor)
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
    running: (root.sharing || linger.running) && root.configured && !restart.running
    stdinEnabled: true
    stdout: SplitParser {
      // "standby": this screen's copy defers to another bar's copy, which is sharing.
      onRead: function(line) {
        var word = String(line).trim()
        root.connected = word === "connected" || word === "standby"
        root.discordClosed = word === "closed"
      }
    }
    stderr: SplitParser { onRead: function(line) { console.warn("discord-music:", line) } }
    onRunningChanged: {
      root.connected = false
      root.discordClosed = false
      if (!running && root.sharing && root.configured) restart.start() // it died
      if (running) { root.sent = null; root.push(true) }
    }
  }

  Timer { id: restart; interval: 5000 }

  // Turning sharing off clears the song but keeps the connection for a minute:
  // Discord ignores a new one for some 20 s after the last, so turning it back on would stall.
  Timer { id: linger; interval: 60000 }
  onSharingChanged: {
    if (root.sharing) linger.stop()
    else if (helperProc.running) linger.start()
    root.push(true)
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "\u{F066F}"
    dimmed: !root.live && !root.asking // bright only while a song is on the profile
    active: root.asking
    tooltipText: !root.configured ? strings.t("tooltip.noApp")
      : !root.sharing ? strings.t(root.chosen ? "tooltip.off" : "tooltip.firstRun")
      : root.discordClosed ? strings.t("tooltip.closed")
      : !root.connected ? strings.t("tooltip.waiting")
      : root.sent ? strings.t("tooltip.song").arg(Track.plain(root.sent.artist ? root.sent.artist + " – " + root.sent.title : root.sent.title))
      : root.skipped ? strings.t("tooltip.skipped").arg(Track.plain(Track.shortName(root.skipped.identity)))
      : strings.t("tooltip.idle")
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) root.toggle()
      else if (root.popupOpen) root.close()
      else root.openPanel()
    }
  }

  // Not a PopupCard: those don't get the keyboard.
  KeyboardPanel {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    focusTarget: power
    contentWidth: popup.fittedContentWidth(Style.space(360))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Flickable {
      anchors.fill: parent
      contentHeight: column.implicitHeight
      interactive: contentHeight > height
      clip: interactive
      boundsBehavior: Flickable.StopAtBounds
      Keys.onEscapePressed: root.close()
      Keys.onUpPressed: step(false)
      Keys.onDownPressed: step(true)
      function step(forward) {
        var item = column.Window.activeFocusItem
        var next = item ? item.nextItemInFocusChain(forward) : null
        if (next) next.forceActiveFocus(Qt.TabFocusReason)
      }

      Column {
        id: column
        width: parent.width
        spacing: Style.space(12)

        // Focused when the panel opens, so Space turns sharing on or off right away.
        Item {
          id: power
          width: parent.width
          implicitHeight: Math.max(heading.implicitHeight, powerSwitch.implicitHeight)
          activeFocusOnTab: true
          onActiveFocusChanged: if (!activeFocus && root.popupOpen) root.usingKeys = true
          Keys.onReturnPressed: root.toggle()
          Keys.onEnterPressed: root.toggle()
          Keys.onSpacePressed: root.toggle()
          PanelText {
            id: heading
            anchors { left: parent.left; right: powerSwitch.left; rightMargin: Style.space(12); verticalCenter: parent.verticalCenter }
            wrapMode: Text.Wrap
            maximumLineCount: 4
            font.bold: root.live
            text: root.summary()
          }
          ToggleSwitch {
            id: powerSwitch
            anchors { right: parent.right; verticalCenter: parent.verticalCenter }
            foreground: Commons.Color.popups.text
            checked: root.sharing
            hasCursor: power.activeFocus && root.usingKeys
            onToggled: root.toggle()
          }
        }

        Button {
          visible: root.sharing && root.discordClosed && root.discordApp !== ""
          focusable: true
          bordered: true
          foreground: Commons.Color.popups.text
          text: strings.t("panel.open")
          onClicked: Quickshell.execDetached(["env", "-u", "MALLOC_CONF", "gtk-launch", root.discordApp])
        }

        // Counted, not handed the rows: a new song then updates a row in place
        // instead of rebuilding it under the pointer.
        Repeater {
          model: root.sources.length
          delegate: Column {
            id: row
            required property int index
            readonly property var source: root.sources[index] || ({ name: "", title: "", choice: "", bus: "", entry: "" })
            readonly property bool current: root.connected && root.sent !== null && root.player !== null
              && String(root.player.identity) === source.name
            // Playing and allowed, but another one is shared: click to share this one instead.
            readonly property bool offered: root.sharing && root.connected && source.ready === true && !current
            readonly property bool unfolded: source.name !== "" && root.expanded === source.name
            width: column.width
            spacing: Style.space(6)

            Item {
              id: line
              readonly property bool hot: row.offered && (area.containsMouse || activeFocus)
              function share() { if (row.offered) root.shareNow(row.source.bus) }
              width: parent.width
              implicitHeight: Math.max(labels.implicitHeight, more.implicitHeight)
              activeFocusOnTab: row.offered
              Keys.onReturnPressed: share()
              Keys.onEnterPressed: share()
              Keys.onSpacePressed: share()

              MouseArea {
                id: area
                anchors { fill: parent; rightMargin: more.width }
                enabled: row.offered
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: line.share()
              }
              Item {
                id: appIcon
                anchors { left: parent.left; verticalCenter: parent.verticalCenter }
                width: Style.space(32)
                height: Style.space(20)
                opacity: labels.opacity
                Image {
                  id: appImage
                  width: parent.height
                  height: parent.height
                  sourceSize: Qt.size(width * 2, height * 2)
                  fillMode: Image.PreserveAspectFit
                  asynchronous: true
                  source: root.iconFor(row.source)
                }
                PanelText { // terminal players have no icon of their own
                  visible: appImage.status !== Image.Ready && appImage.status !== Image.Loading
                  width: parent.height
                  anchors.verticalCenter: parent.verticalCenter
                  horizontalAlignment: Text.AlignHCenter
                  font.pixelSize: Style.font.icon
                  text: "\u{F075A}"
                }
              }
              Column {
                id: labels
                anchors { left: appIcon.right; right: stateText.left; rightMargin: Style.space(8); verticalCenter: parent.verticalCenter }
                opacity: row.source.playing ? 1 : 0.6
                PanelText {
                  width: parent.width
                  text: Track.shortName(row.source.name)
                }
                // Only for songs to pick from: the shared one is in the header.
                PanelText {
                  visible: row.source.playing === true && !row.current && text !== ""
                  width: parent.width
                  opacity: 0.7
                  font.pixelSize: Style.font.caption
                  text: row.source.title || ""
                }
              }
              PanelText {
                id: stateText
                anchors { right: more.left; rightMargin: Style.space(4); verticalCenter: parent.verticalCenter }
                opacity: labels.opacity
                font.pixelSize: Style.font.caption
                font.underline: line.hot
                color: row.current || line.hot ? Commons.Color.accent : Commons.Color.popups.text
                text: root.stateOf(row.source, row.current, row.offered)
              }
              PanelActionButton {
                id: more
                anchors { right: parent.right; verticalCenter: parent.verticalCenter }
                focusable: true
                foreground: Commons.Color.popups.text
                iconText: row.unfolded ? "\u{F0143}" : "\u{F0140}"
                onClicked: root.expanded = row.unfolded ? "" : row.source.name
              }
            }

            // Unfolds in the row: a floating list would be cut off at the panel's edge.
            ButtonGroup {
              visible: row.unfolded
              x: appIcon.width
              foreground: Commons.Color.popups.text
              fontSize: Style.font.caption
              spacing: Style.space(6)
              value: row.source.choice
              // A `players` setting replaces the music rule, so there's no "music only" then.
              options: (Track.names(root.onlyPlayers).length ? ["all", "never"] : ["music", "all", "never"])
                .map(function(c) { return { value: c, label: root.choiceName(c) } })
              onChanged: function(value) { root.save(Track.choose(row.source.name, value, root.ignoredPlayers, root.extraPlayers)) }
            }
          }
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
