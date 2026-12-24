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
  property string selected: "" // the player whose choices show without pointing at it
  // Only worked out while the panel shows it.
  readonly property var openPlayers: popupOpen || popup.visible
    ? Track.sources(Mpris.players ? Mpris.players.values : [], onlyPlayers, ignoredPlayers, extraPlayers, root.windows) : []
  property var seen: [] // names of those that have played since the panel opened
  readonly property var sources: Track.listed(openPlayers, seen, onlyPlayers)
  onOpenPlayersChanged: {
    var fresh = openPlayers.filter(function(row) { return row.playing && seen.indexOf(row.name) < 0 })
    if (fresh.length) seen = seen.concat(fresh.map(function(row) { return row.name }))
  }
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

  // A note, a camera, and a crossed circle.
  function choiceIcon(choice) {
    return choice === "all" ? "\u{F0567}" : choice === "never" ? "\u{F073A}" : "\u{F075A}"
  }

  function choiceMeaning(choice) {
    return strings.t(choice === "all" ? "panel.aboutAll" : choice === "never" ? "panel.aboutNever" : "panel.aboutMusic")
  }

  // Said only when it needs explaining: what's paused or an ad is dimmed, and the shared one
  // is marked. With nothing shared, the header already says why.
  function stateOf(source) {
    return source.choice === "never" ? strings.t("panel.never")
      : !source.playing || source.ready || source.waiting || !root.live ? ""
      : strings.t("panel.notMusic")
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
    if (root.sent) return root.sent.title
    var why = Track.whyNothing(root.openPlayers), name = Track.shortName(why.name)
    return why.key === "waiting" ? strings.t("panel.waiting")
      : why.key === "skipped" ? strings.t("panel.skipped").arg(name)
      : why.key === "blocked" ? strings.t("panel.blocked").arg(name)
      : strings.t("panel.idle")
  }

  function openPanel() {
    selected = root.asking ? String(root.unasked.identity) : ""
    if (root.asking) save({ asked: Track.withName(root.askedPlayers, selected, true) })
    usingKeys = false
    seen = []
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
    contentWidth: popup.fittedContentWidth(Style.space(300))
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
        spacing: Style.space(8)

        // Focused when the panel opens, so Space turns sharing on or off right away.
        Item {
          id: power
          width: parent.width
          implicitHeight: Math.max(heading.implicitHeight, powerSwitch.implicitHeight, Style.space(36))
          activeFocusOnTab: true
          Keys.onReturnPressed: root.toggle()
          Keys.onEnterPressed: root.toggle()
          Keys.onSpacePressed: root.toggle()
          Column {
            id: heading
            anchors { left: parent.left; right: powerSwitch.left; rightMargin: Style.space(12); verticalCenter: parent.verticalCenter }
            PanelText {
              width: parent.width
              wrapMode: root.live ? Text.NoWrap : Text.Wrap
              maximumLineCount: root.live ? 1 : 4
              font.pixelSize: root.live ? Style.font.subtitle : Style.font.body
              font.bold: root.live
              text: root.summary()
            }
            PanelText {
              visible: root.live && text !== ""
              width: parent.width
              opacity: 0.6
              font.pixelSize: Style.font.caption
              text: root.sent ? root.sent.artist : ""
            }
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

        PanelSeparator { visible: root.sources.length > 0; foreground: Commons.Color.popups.text }

        Column {
          width: parent.width

          // Counted, not handed the rows: a new song then updates a row in place
          // instead of rebuilding it under the pointer.
          Repeater {
            model: root.sources.length
            delegate: Item {
              id: row
              required property int index
              readonly property var source: root.sources[index] || ({ name: "", title: "", artist: "", choice: "", bus: "", entry: "" })
              readonly property bool current: root.live && root.player !== null && String(root.player.identity) === source.name
              // Playing and allowed, but another one is shared: click to share this one instead.
              readonly property bool offered: root.live && source.ready === true && !current
              property int overChoices: 0 // a button under the pointer may take the hover from the row
              readonly property bool pointed: hover.hovered || overChoices > 0 || activeFocus
              readonly property bool open: pointed || (source.name !== "" && root.selected === source.name)
              property int cursor: -1 // the choice the keyboard is on, or the row itself
              function share() { if (offered) root.shareNow(source.bus) }
              function choose(choice) { root.save(Track.choose(source.name, choice, root.ignoredPlayers, root.extraPlayers)) }
              function enter() { if (cursor >= 0) choose(choices.options[cursor]); else share() }
              function move(by) { cursor = Math.max(-1, Math.min(choices.options.length - 1, cursor + by)) }

              width: parent.width
              height: Style.space(44)
              activeFocusOnTab: true
              onActiveFocusChanged: {
                cursor = -1
                if (activeFocus) root.usingKeys = true // the pointer never focuses a row
              }
              Keys.onReturnPressed: enter()
              Keys.onEnterPressed: enter()
              Keys.onSpacePressed: enter()
              Keys.onLeftPressed: move(LayoutMirroring.enabled ? 1 : -1)
              Keys.onRightPressed: move(LayoutMirroring.enabled ? -1 : 1)

              HoverHandler { id: hover }
              MouseArea {
                anchors.fill: parent
                enabled: row.offered
                cursorShape: Qt.PointingHandCursor
                onClicked: row.share()
              }

              Item {
                id: appIcon
                anchors { left: parent.left; verticalCenter: parent.verticalCenter }
                width: Style.space(20)
                height: width
                opacity: media.opacity
                Image {
                  id: appImage
                  anchors.fill: parent
                  sourceSize: Qt.size(width * 2, height * 2)
                  fillMode: Image.PreserveAspectFit
                  asynchronous: true
                  source: root.iconFor(row.source)
                }
                PanelText { // terminal players have no icon of their own
                  visible: appImage.status !== Image.Ready && appImage.status !== Image.Loading
                  anchors.centerIn: parent
                  text: root.choiceIcon("music")
                }
                HoverHandler { id: iconHover }
                PanelToolTip {
                  visible: iconHover.hovered
                  text: Track.shortName(row.source.name)
                }
              }

              Column { // the app's name is in its icon's tooltip
                id: media
                anchors {
                  left: appIcon.right; leftMargin: Style.space(12)
                  right: row.open ? choices.left : stateText.left; rightMargin: Style.space(8)
                  verticalCenter: parent.verticalCenter
                }
                opacity: (row.source.playing && !(row.source.waiting && !row.source.ready) && row.source.choice !== "never") || row.pointed ? 1 : 0.5
                PanelText {
                  width: parent.width
                  color: row.offered && row.pointed && row.cursor < 0 ? Commons.Color.accent : Commons.Color.popups.text
                  text: row.source.title || Track.shortName(row.source.name)
                }
                PanelText {
                  visible: text !== ""
                  width: parent.width
                  opacity: 0.6
                  font.pixelSize: Style.font.caption
                  text: row.source.artist || ""
                }
              }

              PanelText {
                id: stateText
                visible: !row.open
                anchors { right: parent.right; rightMargin: Style.space(6); verticalCenter: parent.verticalCenter }
                opacity: row.current ? 1 : 0.6
                font.pixelSize: row.current ? Style.font.body : Style.font.caption
                color: row.current ? Commons.Color.accent : Commons.Color.popups.text
                text: row.current ? "\u{F040A}" : root.stateOf(row.source)
              }

              Row {
                id: choices
                // A `players` setting replaces the music rule, so there's no "music" then.
                readonly property var options: Track.names(root.onlyPlayers).length ? ["all", "never"] : ["music", "all", "never"]
                // Not `visible`: hiding what's under the pointer would change the hover it depends on.
                opacity: row.open ? 1 : 0
                enabled: row.open
                anchors { right: parent.right; verticalCenter: parent.verticalCenter }
                spacing: Style.space(4)
                Repeater {
                  model: choices.options
                  delegate: PanelActionButton {
                    required property string modelData
                    required property int index
                    fontSize: Style.font.body
                    foreground: Commons.Color.popups.text
                    opacity: row.source.choice === modelData || row.cursor === index ? 1 : 0.4
                    hasCursor: row.cursor === index
                    iconText: root.choiceIcon(modelData)
                    tooltipText: root.choiceMeaning(modelData)
                    onHovered: function(over) { row.overChoices += over ? 1 : -1 }
                    onClicked: row.choose(modelData)
                  }
                }
              }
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
