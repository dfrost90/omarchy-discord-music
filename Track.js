.pragma library

var BROWSER = /\b(firefox|chromium|chrome|brave|edge|vivaldi|opera|helium|librewolf|floorp|waterfox|zen|epiphany|qutebrowser|falkon|thorium)\b|browser/
var VIDEO_PLAYER = /\b(mpv|vlc|celluloid|totem|videos|haruna|smplayer|mplayer|kodi|plex|jellyfin|clapper|showtime|dragon)\b/
var VIDEO_FILE = /^file:\/\/.*\.(?:mp4|m4v|mkv|webm|avi|mov|wmv|flv|mpe?g|ts|m2ts|3gp|ogv)$/i
var MUSIC_SITE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:music\.youtube\.com|open\.spotify\.com|soundcloud\.com|music\.apple\.com|tidal\.com|deezer\.com|bandcamp\.com|music\.amazon\.[a-z.]+|pandora\.com|music\.yandex\.[a-z]+|qobuz\.com)(?:[/?#:]|$)/

function pageUrl(player) {
  var meta = player.metadata || {}
  return String(meta["xesam:url"] || "")
}

// Default rule for what counts as music, so videos aren't shared unasked:
// browsers only on music sites (or, when the browser gives no page address,
// media that has an album, as music sites set and video pages don't); known
// video players and local video files never (Omaview plays both kinds);
// other apps are treated as music players.
function isMusic(player) {
  var name = (String(player.identity || "") + " " + String(player.desktopEntry || "")).toLowerCase()
  if (BROWSER.test(name)) {
    var url = pageUrl(player)
    return url ? MUSIC_SITE.test(url) : String(player.trackAlbum || "") !== ""
  }
  return !VIDEO_PLAYER.test(name) && !VIDEO_FILE.test(pageUrl(player))
}

// Player whose song we share: the first playing one that isn't in `ignored`.
// When `allowed` lists players, exactly those count; otherwise isMusic decides.
// Names compare case-insensitively.
function pickPlayer(players, allowed, ignored) {
  function lower(list) { return (list || []).map(function(n) { return String(n).toLowerCase() }) }
  var names = lower(allowed), skip = lower(ignored)
  for (var i = 0; i < (players || []).length; i++) {
    var p = players[i]
    if (!p || !p.isPlaying) continue
    var id = String(p.identity || "").toLowerCase()
    if (skip.indexOf(id) >= 0) continue
    if (names.length ? names.indexOf(id) < 0 : !isMusic(p)) continue
    return p
  }
  return null
}

// Thumbnail for a YouTube / YouTube Music page, or "". Its address is fixed per
// video, so no lookup is needed; Discord fetches it.
function youtubeThumb(url) {
  var m = /^https:\/\/(?:(?:www|m|music)\.youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(String(url || ""))
  return m ? "https://i.ytimg.com/vi/" + m[1] + "/hqdefault.jpg" : ""
}

// Cover the player gives if Discord can load it, else a YouTube thumbnail.
function coverUrl(player) {
  var art = String(player.trackArtUrl || "")
  if (/^https:\/\//.test(art)) return art
  return youtubeThumb(pageUrl(player)) || art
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
    start: start,
    end: player.lengthSupported && length > 0 ? start + Math.round(length * 1000) : 0
  }
}

// Whether `next` differs enough from what was sent: another song, or a seek.
function changed(sent, next) {
  if (!sent || !next) return sent !== next
  return sent.title !== next.title || sent.artist !== next.artist || sent.album !== next.album
    || sent.art !== next.art || Math.abs(sent.start - next.start) > 3000
}

// Untrusted text for the tooltip: no markup, bounded.
function plain(value) {
  var s = String(value || "").replace(/[<>&]/g, " ")
  return s.length > 120 ? s.slice(0, 120) + "…" : s
}
