.pragma library

var MUSIC_APP = /\b(spotify|spotify[-_]player|ncspot|rhythmbox|strawberry|elisa|lollypop|amberol|tauon|clementine|quod ?libet|quodlibet|audacious|deadbeef|cmus|music player daemon|mpd|musikcube|kew|termusic|cider|tidal-hi-fi|feishin|sonixd|supersonic|sublime music|gapless|g4music|harmonoid|museeks|nuclear|plexamp|euphonica|youtube music|pear desktop)\b/
var AUDIO_FILE = /^file:\/\/.*\.(?:mp3|flac|ogg|oga|opus|m4a|aac|wav|wv|ape|alac|aiff?|dsf|mka)$/i
var VIDEO_FILE = /^file:\/\/.*\.(?:mp4|m4v|mkv|webm|avi|mov|wmv|flv|mpe?g|ts|m2ts|3gp|ogv)$/i
var MUSIC_SITE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:music\.youtube\.com|open\.spotify\.com|soundcloud\.com|music\.apple\.com|tidal\.com|deezer\.com|bandcamp\.com|music\.amazon\.(?:com|com?\.[a-z]{2}|[a-z]{2})|pandora\.com|music\.yandex\.[a-z]+|qobuz\.com)(?:[/?#:]|$)/

// Public cover hosts. A player for a self-hosted server can put a login token in
// its cover link, which Discord would show to others, so no other host is sent.
var COVER_HOST = /^https:\/\/(?:i\.ytimg\.com|(?:yt3|lh3)\.googleusercontent\.com|i\.scdn\.co|(?:[a-z0-9-]+\.)+(?:spotifycdn\.com|mzstatic\.com|sndcdn\.com|dzcdn\.net|bcbits\.com)|resources\.tidal\.com|m\.media-amazon\.com|static\.qobuz\.com)\//

function pageUrl(player) {
  var meta = player.metadata || {}
  return String(meta["xesam:url"] || "")
}

// Default rule: share only playback that is clearly music, so nothing else
// reaches the user's profile unasked. Music is a music site's page, a local
// audio file, or a known music app (unless it reports a video file).
// Everything else (other browser tabs, browsers that give no page address,
// video players, unknown apps) is skipped until the user allows that player.
function isMusic(player) {
  var url = pageUrl(player)
  if (MUSIC_SITE.test(url) || AUDIO_FILE.test(url)) return true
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

function shared(player, only, ignored, allowed) {
  if (has(ignored, player)) return false
  return has(allowed, player) || (names(only).length ? has(only, player) : isMusic(player))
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

// Player whose song we share: the first playing one that qualifies. `ignored`
// always wins; `allowed` adds to the default rule, or to `only`, which replaces
// that rule when it lists players. Names compare case-insensitively.
function pickPlayer(players, only, ignored, allowed) {
  for (var i = 0; i < (players || []).length; i++) {
    var p = players[i]
    if (p && p.isPlaying && shared(p, only, ignored, allowed)) return p
  }
  return null
}

// First playing player the rule skips, to offer allowing it. Ignored ones were
// the user's choice, so they aren't offered.
function skippedPlayer(players, only, ignored, allowed) {
  for (var i = 0; i < (players || []).length; i++) {
    var p = players[i]
    if (p && p.isPlaying && p.identity && !has(ignored, p) && !shared(p, only, ignored, allowed)) return p
  }
  return null
}

// First playing player at all, so an earlier "never share" can be changed.
function anyPlaying(players) {
  return (players || []).find(function(p) { return p && p.isPlaying && p.identity }) || null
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

// Cover the player gives if it's on a public host, else a YouTube thumbnail or "".
function coverUrl(player) {
  var art = String(player.trackArtUrl || "")
  return COVER_HOST.test(art) ? art : youtubeThumb(pageUrl(player))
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
