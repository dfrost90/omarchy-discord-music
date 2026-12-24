// Run: node tests/test_track.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const src = fs.readFileSync(path.join(__dirname, "..", "Track.js"), "utf8").replace(".pragma library", "")
const T = new Function(src + "; return { pickPlayer, payload, changed, plain, youtubeThumb, isMusic, skippedPlayer, anyPlaying, withName, byLatest, started }")()

const ff = { identity: "Mozilla firefox", isPlaying: true, trackTitle: "Song", trackArtist: "Band",
  trackAlbum: "LP", trackArtUrl: "file:///x.png", position: 30, length: 200, lengthSupported: true,
  metadata: { "xesam:url": "https://music.youtube.com/playlist?list=PL1" } }
const vlc = { identity: "VLC media player", isPlaying: true, trackTitle: "Movie" }
const paused = Object.assign({}, ff, { isPlaying: false })

assert.strictEqual(T.pickPlayer([paused, vlc], []), null)              // video player not shared by default
assert.strictEqual(T.pickPlayer([paused, vlc], ["VLC media player"]), vlc) // unless listed
assert.strictEqual(T.pickPlayer([vlc, ff], ["mozilla FIREFOX"]), ff)
assert.strictEqual(T.pickPlayer([vlc, paused], ["Mozilla firefox"]), null)
assert.strictEqual(T.pickPlayer(null, null), null)
const spotify = { identity: "Spotify", isPlaying: true, trackTitle: "Track" }
assert.strictEqual(T.pickPlayer([spotify, ff], [], ["spotify"]), ff)
assert.strictEqual(T.pickPlayer([Object.assign({}, ff, { metadata: {} })], []), null) // browser, no page address: skipped by default
assert.strictEqual(T.pickPlayer([spotify], [], ["Spotify"]), null)
assert.strictEqual(T.pickPlayer([spotify, ff], ["Spotify", "Mozilla firefox"], ["Spotify"]), ff) // ignore wins
assert.strictEqual(T.pickPlayer([spotify], [], undefined), spotify)

const p = T.payload(ff, 100000)
assert.deepStrictEqual(p, { title: "Song", artist: "Band", album: "LP", art: "", start: 70000, end: 270000 })
assert.strictEqual(T.payload(Object.assign({}, ff, { lengthSupported: false }), 100000).end, 0)
assert.strictEqual(T.payload(Object.assign({}, ff, { trackTitle: "" }), 0), null)
assert.strictEqual(T.payload(null, 0), null)

assert.strictEqual(T.changed(p, Object.assign({}, p, { start: p.start + 2000 })), false) // drift, not a seek
assert.strictEqual(T.changed(p, Object.assign({}, p, { start: p.start + 9000 })), true)  // seek
assert.strictEqual(T.changed(p, Object.assign({}, p, { title: "Other" })), true)
assert.strictEqual(T.changed(p, null), true)
assert.strictEqual(T.changed(null, null), false)

assert.strictEqual(T.plain("<b>x</b> & y"), " b x /b    y")
assert.strictEqual(T.plain("a".repeat(200)).length, 121)
const thumb = "https://i.ytimg.com/vi/AeedWEyMYYo/hqdefault.jpg"
assert.strictEqual(T.youtubeThumb("https://music.youtube.com/watch?v=AeedWEyMYYo&list=RDAMPL"), thumb)
assert.strictEqual(T.youtubeThumb("https://www.youtube.com/watch?feature=x&v=AeedWEyMYYo"), thumb)
assert.strictEqual(T.youtubeThumb("https://youtu.be/AeedWEyMYYo"), thumb)
assert.strictEqual(T.youtubeThumb("https://evil.example/watch?v=AeedWEyMYYo"), "")
assert.strictEqual(T.youtubeThumb("https://music.youtube.com/watch?v=AeedWEyMYYoX"), "")
assert.strictEqual(T.youtubeThumb(undefined), "")
const yt = Object.assign({}, ff, { metadata: { "xesam:url": "https://music.youtube.com/watch?v=AeedWEyMYYo" } })
assert.strictEqual(T.payload(yt, 0).art, thumb)
assert.strictEqual(T.payload(Object.assign({}, yt, { trackArtUrl: "https://lh3.googleusercontent.com/c.jpg" }), 0).art, "https://lh3.googleusercontent.com/c.jpg")
// default music rule: only what is clearly music
const page = (url, extra) => Object.assign({ identity: "Mozilla firefox", isPlaying: true, trackTitle: "X", trackAlbum: "" }, extra || {}, { metadata: { "xesam:url": url } })
assert.strictEqual(T.isMusic(page("https://music.youtube.com/watch?v=AeedWEyMYYo")), true)
assert.strictEqual(T.isMusic(page("https://music.youtube.com/playlist?list=PL1")), true)
assert.strictEqual(T.isMusic(page("https://open.spotify.com/track/1")), true)
assert.strictEqual(T.isMusic(page("https://artist.bandcamp.com/album/x")), true)
assert.strictEqual(T.isMusic(page("https://www.youtube.com/watch?v=AeedWEyMYYo", { trackAlbum: "Fake" })), false)
assert.strictEqual(T.isMusic(page("https://music.youtube.com.evil.example/x")), false)
assert.strictEqual(T.isMusic(page("https://evilmusic.youtube.com/x")), false)
assert.strictEqual(T.isMusic(page("http://music.youtube.com/watch?v=AeedWEyMYYo")), false) // https only
// ambiguous: skipped
assert.strictEqual(T.isMusic({ identity: "Chromium", trackAlbum: "Afterglow" }), false) // no page address, album alone isn't proof
assert.strictEqual(T.isMusic({ identity: "Some New Player", trackAlbum: "LP" }), false) // unknown app
assert.strictEqual(T.isMusic({ identity: "mpv" }), false)
assert.strictEqual(T.isMusic({ identity: "VLC media player" }), false)
assert.strictEqual(T.isMusic({ identity: "Web app", desktopEntry: "brave-browser" }), false)
// known music apps and audio files
assert.strictEqual(T.isMusic({ identity: "Spotify" }), true)
assert.strictEqual(T.isMusic({ identity: "Rhythmbox" }), true)
assert.strictEqual(T.isMusic({ identity: "Music Player Daemon" }), true)
assert.strictEqual(T.isMusic({ identity: "Strawberry", metadata: { "xesam:url": "file:///v/clip.mp4" } }), false)
const omaview = (url) => ({ identity: "Omaview", metadata: { "xesam:url": url } })
assert.strictEqual(T.isMusic(omaview("file:///home/u/Music/song.flac")), true)
assert.strictEqual(T.isMusic(omaview("file:///home/u/Videos/clip.MKV")), false)
assert.strictEqual(T.isMusic({ identity: "mpv", metadata: { "xesam:url": "file:///m/a.opus" } }), true)
assert.strictEqual(T.isMusic(omaview("")), false)
// covers: only public music hosts, never a private server's link
const art = (url) => T.payload(Object.assign({}, ff, { trackArtUrl: url }), 0).art
assert.strictEqual(art("https://i.scdn.co/image/abc"), "https://i.scdn.co/image/abc")
assert.strictEqual(art("https://is1-ssl.mzstatic.com/image/a.jpg"), "https://is1-ssl.mzstatic.com/image/a.jpg")
for (const bad of ["https://music.example.org/rest/getCoverArt?u=me&t=TOKEN&s=SALT", "https://i.scdn.co.evil.example/a",
  "https://me:pw@i.scdn.co/a", "https://i.scdn.co:8443/a", "https://evili.scdn.co.uk/a", "http://i.scdn.co/a", "file:///x.png"])
  assert.strictEqual(art(bad), "", bad)

// players the rule skips can be allowed on top of it
const chrome = { identity: "Chromium", isPlaying: true, trackTitle: "Clip" }
assert.strictEqual(T.pickPlayer([chrome], [], [], ["chromium"]), chrome)
assert.strictEqual(T.pickPlayer([chrome, spotify], [], [], ["Other"]), spotify)       // the rule still applies
assert.strictEqual(T.pickPlayer([spotify], [], [], ["Chromium"]), spotify)
assert.strictEqual(T.pickPlayer([chrome], ["Spotify"], [], ["Chromium"]), chrome)     // also on top of `players`
assert.strictEqual(T.pickPlayer([chrome], [], ["Chromium"], ["Chromium"]), null)      // ignore wins
assert.strictEqual(T.skippedPlayer([chrome], [], [], []), chrome)
assert.strictEqual(T.skippedPlayer([chrome], [], [], ["Chromium"]), null)
assert.strictEqual(T.skippedPlayer([chrome], [], ["Chromium"], []), null)             // ignored on purpose: no offer
assert.strictEqual(T.skippedPlayer([Object.assign({}, chrome, { isPlaying: false })], [], [], []), null)
assert.strictEqual(T.anyPlaying([paused, chrome]), chrome)
assert.strictEqual(T.anyPlaying([paused]), null)
assert.deepStrictEqual(T.withName([], "Chromium", true), ["Chromium"])
assert.deepStrictEqual(T.withName(["mpv", "chromium"], "Chromium", true), ["mpv", "Chromium"]) // no duplicates
assert.deepStrictEqual(T.withName(["mpv", "chromium"], "Chromium", false), ["mpv"])
// look-alike of a site with many country domains
assert.strictEqual(T.isMusic(page("https://music.amazon.co.uk/albums/1")), true)
assert.strictEqual(T.isMusic(page("https://music.amazon.com.br/albums/1")), true)
assert.strictEqual(T.isMusic(page("https://music.amazon.evil.example/x")), false)
// settings typed by hand as a bare name, or as nonsense, don't break the rule
assert.strictEqual(T.pickPlayer([spotify], [], "Spotify", []), null)
assert.strictEqual(T.pickPlayer([chrome, spotify], "Spotify", 5, { a: 1 }), spotify)
assert.deepStrictEqual(T.withName("mpv", "Chromium", true), ["mpv", "Chromium"])
// the player started last comes first
const one = Object.assign({}, ff, { dbusName: "a" }), two = Object.assign({}, spotify, { dbusName: "b" })
const pick = (latest, players) => T.pickPlayer(T.byLatest(players || [one, two], latest), [], [], [])
assert.strictEqual(pick([]), one)                                   // nothing known: list order
assert.strictEqual(pick(["b", "a"]), two)
assert.strictEqual(pick(["b", "a"], [one, Object.assign({}, two, { isPlaying: false })]), one) // latest paused
assert.strictEqual(pick(["c", "b", "a"], [one, two, Object.assign({}, chrome, { dbusName: "c" })]), two) // latest not allowed
assert.deepStrictEqual(T.byLatest(null, []), [])
assert.deepStrictEqual(T.started(["b"], "a", Infinity), ["a", "b"])
assert.deepStrictEqual(T.started(["b", "a"], "a", 700), ["b", "a"])  // next song, not a new start
assert.deepStrictEqual(T.started(["b", "a"], "a", 9000), ["a", "b"])
console.log("ok")
