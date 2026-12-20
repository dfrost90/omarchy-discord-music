.pragma library

var MUSIC_APP = /\b(spotify|spotify[-_]player|ncspot|rhythmbox|strawberry|elisa|lollypop|amberol|tauon|clementine|quod ?libet|quodlibet|audacious|deadbeef|cmus|music player daemon|mpd|musikcube|kew|termusic|cider|tidal-hi-fi|feishin|sonixd|supersonic|sublime music|gapless|g4music|harmonoid|museeks|nuclear|plexamp|euphonica|youtube music|pear desktop)\b/
var AUDIO_FILE = /^file:\/\/.*\.(?:mp3|flac|ogg|oga|opus|m4a|aac|wav|wv|ape|alac|aiff?|dsf|mka)$/i
var VIDEO_FILE = /^file:\/\/.*\.(?:mp4|m4v|mkv|webm|avi|mov|wmv|flv|mpe?g|ts|m2ts|3gp|ogv)$/i
var MUSIC_SITE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:music\.youtube\.com|open\.spotify\.com|soundcloud\.com|music\.apple\.com|tidal\.com|deezer\.com|bandcamp\.com|music\.amazon\.[a-z.]+|pandora\.com|music\.yandex\.[a-z]+|qobuz\.com)(?:[/?#:]|$)/

function pageUrl(player) {
  var meta = player.metadata || {}
  return String(meta["xesam:url"] || "")
}

// Default rule: share only playback that is clearly music, so nothing else
// reaches the user's profile unasked. Music is a music site's page, a local
// audio file, or a known music app (unless it reports a video file).
// Everything else (other browser tabs, browsers that give no page address,
// video players, unknown apps) is skipped; the `players` setting opts it in.
function isMusic(player) {
  var url = pageUrl(player)
  if (MUSIC_SITE.test(url) || AUDIO_FILE.test(url)) return true
  var name = (String(player.identity || "") + " " + String(player.desktopEntry || "")).toLowerCase()
  return MUSIC_APP.test(name) && !VIDEO_FILE.test(url)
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
