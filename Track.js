.pragma library

// Player whose song we share: the first playing one, limited to `allowed`
// identities when that list isn't empty, never one in `ignored`
// (both case-insensitive).
function pickPlayer(players, allowed, ignored) {
  function lower(list) { return (list || []).map(function(n) { return String(n).toLowerCase() }) }
  var names = lower(allowed), skip = lower(ignored)
  for (var i = 0; i < (players || []).length; i++) {
    var p = players[i]
    if (!p || !p.isPlaying) continue
    var id = String(p.identity || "").toLowerCase()
    if (names.length && names.indexOf(id) < 0) continue
    if (skip.indexOf(id) >= 0) continue
    return p
  }
  return null
}

// Thumbnail for a YouTube / YouTube Music page, or "". Its address is fixed per
// video, so no lookup is needed; Discord fetches it.
function youtubeThumb(pageUrl) {
  var m = /^https:\/\/(?:(?:www|m|music)\.youtube\.com\/watch\?(?:[^#]*&)?v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(String(pageUrl || ""))
  return m ? "https://i.ytimg.com/vi/" + m[1] + "/hqdefault.jpg" : ""
}

// Cover the player gives if Discord can load it, else a YouTube thumbnail.
function coverUrl(player) {
  var art = String(player.trackArtUrl || "")
  if (/^https:\/\//.test(art)) return art
  var meta = player.metadata || {}
  return youtubeThumb(meta["xesam:url"]) || art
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
