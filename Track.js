.pragma library

var MUSIC_APP = /\b(spotify|spotify[-_]player|ncspot|rhythmbox|strawberry|elisa|lollypop|amberol|tauon|clementine|quod ?libet|quodlibet|audacious|deadbeef|cmus|music player daemon|mpd|musikcube|kew|termusic|cider|tidal-hi-fi|feishin|sonixd|supersonic|sublime music|gapless|g4music|harmonoid|museeks|nuclear|plexamp|euphonica|youtube music|pear desktop)\b/
// A file:// address, or a plain path as cliamp reports.
var AUDIO_FILE = /^(?:file:\/)?\/.*\.(?:mp3|flac|ogg|oga|opus|m4a|aac|wav|wv|ape|alac|aiff?|dsf|mka)$/i
var VIDEO_FILE = /^(?:file:\/)?\/.*\.(?:mp4|m4v|mkv|webm|avi|mov|wmv|flv|mpe?g|ts|m2ts|3gp|ogv)$/i
// Compared with the address's whole host name. Artists have their own bandcamp.com
// subdomain, so isMusic allows one there.
var MUSIC_HOSTS = ["music.youtube.com", "open.spotify.com",
  "soundcloud.com", "www.soundcloud.com", "m.soundcloud.com",
  "music.apple.com", "classical.music.apple.com",
  "tidal.com", "www.tidal.com", "listen.tidal.com", "deezer.com", "www.deezer.com",
  "bandcamp.com", "pandora.com", "www.pandora.com",
  "qobuz.com", "www.qobuz.com", "play.qobuz.com", "open.qobuz.com",
  "music.yandex.ru", "music.yandex.com", "music.yandex.by", "music.yandex.kz", "music.yandex.uz",
  "music.amazon.com", "music.amazon.co.uk", "music.amazon.de", "music.amazon.fr", "music.amazon.it",
  "music.amazon.es", "music.amazon.ca", "music.amazon.co.jp", "music.amazon.in", "music.amazon.com.au",
  "music.amazon.com.br", "music.amazon.com.mx"]

// The complete public form of each service's cover links. A link can carry a login
// or a signature, which Discord would show to others, so anything else, including
// any query or fragment, is not sent.
var COVERS = [
  /^https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/[a-z0-9]+\.jpg$/,
  /^https:\/\/(?:i\.scdn\.co|image-cdn-[a-z]{2}\.spotifycdn\.com)\/image\/[0-9a-f]+$/,
  /^https:\/\/is[0-9](?:-ssl)?\.mzstatic\.com\/image\/thumb(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+\.(?:jpg|png|webp)$/,
  /^https:\/\/i[0-9]\.sndcdn\.com\/artworks-[A-Za-z0-9-]+\.(?:jpg|png)$/,
  /^https:\/\/(?:e-cdns-images|cdns-images|cdn-images)\.dzcdn\.net\/images\/cover\/[0-9a-f]+\/[0-9x-]+\.jpg$/,
  /^https:\/\/f[0-9]\.bcbits\.com\/img\/a[0-9]+_[0-9]+\.(?:jpg|png)$/,
  /^https:\/\/resources\.tidal\.com\/images(?:\/[0-9a-f]+){5}\/[0-9]+x[0-9]+\.jpg$/,
  /^https:\/\/m\.media-amazon\.com\/images\/I\/[A-Za-z0-9+_-]+(?:\._[A-Za-z0-9,_]+_)?\.jpg$/,
  /^https:\/\/static\.qobuz\.com\/images\/covers\/[a-z0-9]{2}\/[a-z0-9]{2}\/[a-z0-9]+_[0-9a-z]+\.jpg$/
]

function pageUrl(player) {
  var meta = player.metadata || {}
  return String(meta["xesam:url"] || "")
}

// Host name of an https address, lowercased, or "" if it has anything but a plain
// name there: a login, a port, or characters that addresses are parsed around.
function hostOf(url) {
  var m = /^https:\/\/([^\/?#]*)/i.exec(url)
  return m && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(m[1]) ? m[1].toLowerCase() : ""
}

function isMusicSite(url) {
  var host = hostOf(url)
  return MUSIC_HOSTS.indexOf(host) >= 0 || /^[a-z0-9-]+\.bandcamp\.com$/.test(host)
}

// YouTube Music web app windows of the player's own browser. Chromium browsers name
// such a window after the site it was opened for; `windows` holds { appId, title }.
function musicWindows(player, windows) {
  var m = /^org\.mpris\.MediaPlayer2\.(chromium|chrome|brave)\.instance[0-9]+$/.exec(String(player.dbusName || ""))
  if (!m) return []
  var prefix = (m[1] === "brave" ? "brave" : "chrome") + "-music.youtube.com__"
  return (windows || []).filter(function(w) { return w && String(w.appId || "").indexOf(prefix) === 0 })
}

function squeeze(text) {
  return String(text || "").replace(/\s+/g, " ").trim()
}

// Whether one of those windows is what's playing. Its title is "Song | YouTube Music"
// only while that song plays, and just "YouTube Music" when paused or during an ad,
// so other tabs and ads don't match.
function isMusicWindow(player, windows) {
  var title = squeeze(player.trackTitle)
  return title !== "" && musicWindows(player, windows).some(function(w) {
    return squeeze(w.title) === title + " | YouTube Music"
  })
}

// Default rule: share only playback that is clearly music, so nothing else
// reaches the user's profile unasked. Music is a music site's page, a local
// audio file, a known music app (unless it reports a video file), or the song a
// YouTube Music web app window names.
// Everything else (other browser tabs, browsers that give no page address,
// video players, unknown apps) is skipped until the user allows that player.
function isMusic(player, windows) {
  var url = pageUrl(player)
  if (isMusicSite(url) || AUDIO_FILE.test(url)) return true
  if (!url && isMusicWindow(player, windows)) return true
  var name = (String(player.identity || "") + " " + String(player.desktopEntry || "")).toLowerCase()
  return MUSIC_APP.test(name) && !VIDEO_FILE.test(url)
}

// A setting as a list of names; it may be a bare name typed by hand.
function names(setting) {
  if (typeof setting === "string") return [setting]
  return setting && setting.filter ? setting : []
}

function has(list, player) {
  var id = String(player.identity || "").toLowerCase()
  return names(list).some(function(n) { return String(n).toLowerCase() === id })
}

function shared(player, only, ignored, allowed, windows) {
  if (has(ignored, player)) return false
  return has(allowed, player) || (names(only).length ? has(only, player) : isMusic(player, windows))
}

// Players with the most recently started first; `latest` holds their D-Bus names
// in that order. The rest keep their place behind them.
function byLatest(players, latest) {
  function rank(p) { var i = latest.indexOf(p ? p.dbusName : ""); return i < 0 ? latest.length : i }
  return Array.from(players || []).sort(function(a, b) { return rank(a) - rank(b) })
}

// `latest` after a player starts. Browsers stop for a moment between songs;
// `stoppedFor` (ms) that short isn't the user pressing play.
function started(latest, name, stoppedFor) {
  if (stoppedFor < 3000 && latest.indexOf(name) >= 0) return latest
  return [name].concat(latest.filter(function(n) { return n !== name })).slice(0, 20)
}

// The player picked in the panel, after player `name` starts. The pick holds, whatever else
// starts, until it has stopped for longer than the moment between two songs.
function keepPick(picked, name, stoppedFor) {
  return picked === name && stoppedFor >= 3000 ? "" : picked
}

// Whether a click may share it: anything playing, even if it isn't clearly music, except
// refused players and YouTube Music's ads.
function canPick(player, only, ignored, allowed, windows) {
  return !!player.isPlaying && choice(player, only, ignored, allowed) !== "never"
    && (shared(player, only, ignored, allowed, windows) || !musicWindows(player, windows).length)
}

// Player whose song we share: the one `picked` in the panel (its D-Bus name), or else
// the first playing one that qualifies. `ignored`
// always wins; `allowed` adds to the default rule, or to `only`, which replaces
// that rule when it lists players. Names compare case-insensitively.
function pickPlayer(players, only, ignored, allowed, windows, picked) {
  var chosen = picked && Array.from(players || []).find(function(p) { return p && p.dbusName === picked })
  if (chosen && canPick(chosen, only, ignored, allowed, windows)) return chosen
  for (var i = 0; i < (players || []).length; i++) {
    var p = players[i]
    if (p && p.isPlaying && shared(p, only, ignored, allowed, windows)) return p
  }
  return null
}

// First playing player the rule skips, to offer allowing it. Ignored ones were
// the user's choice, so they aren't offered. Neither is a browser with a YouTube Music
// window open: its songs are shared already, and its ads shouldn't raise the question.
function skippedPlayer(players, only, ignored, allowed, windows) {
  for (var i = 0; i < (players || []).length; i++) {
    var p = players[i]
    if (p && p.isPlaying && p.identity && !has(ignored, p) && !shared(p, only, ignored, allowed, windows)
        && !musicWindows(p, windows).length) return p
  }
  return null
}

// What the user chose for a player: "never", "all" (everything it plays), or "music",
// the default rule. A `players` setting replaces that rule, so then it's one or the other.
function choice(player, only, ignored, allowed) {
  if (has(ignored, player)) return "never"
  if (has(allowed, player) || has(only, player)) return "all"
  return names(only).length ? "never" : "music"
}

// Rows for the panel: every open player, once by name, since choices are kept by name.
// `ready` means playing and allowed, so it can be shared now. In the players' own
// order, so rows don't move when another one starts.
function sources(players, only, ignored, allowed, windows) {
  var rows = [], seen = []
  function add(player) {
    var id = String(player.identity || "").toLowerCase()
    if (!id) return
    var at = seen.indexOf(id), playing = !!player.isPlaying
    var ready = playing && shared(player, only, ignored, allowed, windows)
    // Of several with one name, show one that can be shared, or else one that plays.
    if (at >= 0 && (rows[at].ready || !(ready || (playing && !rows[at].playing)))) return
    var row = { name: String(player.identity), title: songLine(player.trackTitle, ""), artist: songLine("", player.trackArtist),
      bus: String(player.dbusName || ""), entry: String(player.desktopEntry || ""), playing: playing, ready: ready, pickable: canPick(player, only, ignored, allowed, windows), music: isMusic(player, windows),
      waiting: playing && musicWindows(player, windows).length > 0 && !isMusic(player, windows),
      choice: choice(player, only, ignored, allowed) }
    if (at >= 0) rows[at] = row
    else if (rows.length < 20) { rows.push(row); seen.push(id) }
  }
  Array.from(players || []).forEach(function(p) { if (p) add(p) })
  return rows
}

// The rows worth showing: what plays, and what has played since the panel opened (`seen`
// names), so a row doesn't vanish under the pointer when paused or between two songs.
// A single one is already in the header, so it's left out unless there's something to
// choose (it isn't clearly music) or to undo (an earlier choice).
function listed(rows, seen, only) {
  var list = rows.filter(function(r) { return r.playing || seen.indexOf(r.name) >= 0 })
  if (list.length !== 1) return list
  var r = list[0], chosen = r.choice !== "music" && !names(only).length
  return chosen || (r.playing && !r.ready && !r.waiting) ? list : []
}

// Why nothing is being shared, from the panel's rows: the text's key and the player it's about.
// `waiting` is a YouTube Music window that doesn't name its song (an ad, or its first song).
function whyNothing(rows) {
  function first(test) { return rows.find(function(r) { return r.playing && test(r) }) }
  var row = first(function(r) { return r.ready || (r.choice === "music" && r.waiting) })
  if (row) return { key: "waiting", name: row.name }
  row = first(function(r) { return r.choice === "music" })
  if (row) return { key: "skipped", name: row.name }
  row = first(function() { return true })
  return row ? { key: "blocked", name: row.name } : { key: "idle", name: "" }
}

// A player's name as shown; choices are saved under its full one.
function shortName(name) {
  return String(name || "").replace(/^Mozilla firefox$/i, "Firefox")
}

// The `allow` and `ignore` settings after choosing for a player.
function choose(name, picked, ignored, allowed) {
  return { allow: withName(allowed, name, picked === "all"), ignore: withName(ignored, name, picked === "never") }
}

function songLine(title, artist) {
  return [artist, title].map(squeeze).filter(function(t) { return t !== "" }).join(" – ").slice(0, 200)
}

// `list` with the player's name in it once, or not at all.
function withName(list, identity, included) {
  var rest = names(list).filter(function(n) { return String(n).toLowerCase() !== identity.toLowerCase() })
  return included ? rest.concat([identity]) : rest
}

// Thumbnail for a YouTube / YouTube Music page, or "". Its address is fixed per
// video, so no lookup is needed; Discord fetches it.
function youtubeThumb(url) {
  var m = /^https:\/\/(?:(?:www|m|music)\.youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(String(url || ""))
  return m ? "https://i.ytimg.com/vi/" + m[1] + "/hqdefault.jpg" : ""
}

// Public YouTube Music page of the song, for the button on the status, or "". Built
// from the video ID alone, so nothing else in the address (playlist, account) is sent.
function musicLink(url) {
  var m = /^https:\/\/music\.youtube\.com\/watch\?(?:[^#]*&)?v=([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(String(url || ""))
  return m ? "https://music.youtube.com/watch?v=" + m[1] : ""
}

// Cover the player gives if it's a known public one, else a YouTube thumbnail or "".
function coverUrl(player) {
  var art = String(player.trackArtUrl || "")
  return COVERS.some(function(form) { return form.test(art) }) ? art : youtubeThumb(pageUrl(player))
}

// What the helper sends to Discord, or null to clear. `now` in ms.
function payload(player, now) {
  if (!player || !player.trackTitle) return null
  var start = Math.round(now - Number(player.position || 0) * 1000)
  var length = Number(player.length || 0)
  return {
    title: String(player.trackTitle || ""),
    artist: String(player.trackArtist || ""),
    album: String(player.trackAlbum || ""),
    art: coverUrl(player),
    link: musicLink(pageUrl(player)),
    start: start,
    end: player.lengthSupported && length > 0 ? start + Math.round(length * 1000) : 0
  }
}

// Whether `next` differs enough from what was sent: another song, or a seek.
function changed(sent, next) {
  if (!sent || !next) return sent !== next
  return sent.title !== next.title || sent.artist !== next.artist || sent.album !== next.album
    || sent.art !== next.art || sent.link !== next.link || Math.abs(sent.start - next.start) > 3000
}

// Untrusted text for the tooltip: no markup, bounded.
function plain(value) {
  var s = String(value || "").replace(/[<>&]/g, " ")
  return s.length > 120 ? s.slice(0, 120) + "…" : s
}
