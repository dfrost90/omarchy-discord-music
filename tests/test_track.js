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
assert.strictEqual(T.payload(Object.assign({}, yt, { trackArtUrl: "https://i.scdn.co/image/ab12" }), 0).art, "https://i.scdn.co/image/ab12")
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
// covers: only the public forms of known services, without anything extra
const art = (url) => T.payload(Object.assign({}, ff, { trackArtUrl: url }), 0).art
const covers = ["https://i.scdn.co/image/ab67616d0000b273", "https://image-cdn-ak.spotifycdn.com/image/ab67616d0000b273",
  "https://i.ytimg.com/vi/AeedWEyMYYo/hqdefault.jpg", "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/a1/b2/c3/cover.jpg/600x600bb.jpg",
  "https://i1.sndcdn.com/artworks-000123-abc-t500x500.jpg", "https://e-cdns-images.dzcdn.net/images/cover/ab12cd/500x500-000000-80-0-0.jpg",
  "https://f4.bcbits.com/img/a1234567890_10.jpg", "https://resources.tidal.com/images/ab12cd34/ef56/7890/abcd/ef1234567890/640x640.jpg",
  "https://m.media-amazon.com/images/I/81abcDEF+L._SS500_.jpg", "https://static.qobuz.com/images/covers/ab/cd/abcd1234_600.jpg"]
for (const good of covers) {
  assert.strictEqual(art(good), good)
  for (const extra of ["?token=SECRET", "#SECRET", "/../../private", ";sig=SECRET", "\n"]) assert.strictEqual(art(good + extra), "", good + extra)
  assert.strictEqual(art(good.replace("https://", "https://me:pw@")), "")
  assert.strictEqual(art(good.replace("https://", "https://evil.example/")), "")
  assert.strictEqual(art(good.replace("https://", "http://")), "")
}
for (const bad of ["https://music.example.org/rest/getCoverArt?u=me&t=TOKEN&s=SALT", "https://i.scdn.co.evil.example/image/ab",
  "https://i.scdn.co:8443/image/ab", "https://i.scdn.co/private/ab", "https://lh3.googleusercontent.com/pw/PRIVATE", "file:///x.png"])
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
// the real host decides, not how the address starts
for (const url of ["https://music.youtube.com:x@evil.example/video", "https://music.youtube.com@evil.example/", "https://music.youtube.com:443@evil.example/",
  "https://me:pw@music.youtube.com/", "https://music.youtube.com:8443/", "https://music.youtube.com\\@evil.example/", "https://evil.example\\.music.youtube.com/",
  "https://evil.example/https://music.youtube.com/", "https://evil.example#music.youtube.com", "https://evil.example?music.youtube.com",
  "https://music.youtube.com%2eevil.example/", "https://music.youtube.com\n.evil.example/", "https://evilbandcamp.com/", "https://.bandcamp.com/",
  "https://x.open.spotify.com/", "https:music.youtube.com", "//music.youtube.com/", "https://"])
  assert.strictEqual(T.isMusic(page(url)), false, url)
for (const url of ["https://music.youtube.com", "https://MUSIC.YouTube.com/watch?v=a", "https://music.youtube.com?x=1", "https://listen.tidal.com/album/1",
  "https://www.deezer.com/en/track/1", "https://m.soundcloud.com/a/b", "https://music.yandex.ru/album/1", "https://play.qobuz.com/album/1"])
  assert.strictEqual(T.isMusic(page(url)), true, url)

// cliamp reports a plain path for local files, and its streams stay a question
const cliamp = (url) => ({ identity: "Cliamp", isPlaying: true, metadata: { "xesam:url": url } })
assert.strictEqual(T.isMusic(cliamp("/home/u/Music/song.flac")), true)
assert.strictEqual(T.isMusic(cliamp("/home/u/Videos/clip.mp4")), false)
assert.strictEqual(T.isMusic(cliamp("https://radio.example/song.flac")), false)
assert.strictEqual(T.isMusic(cliamp("https://www.youtube.com/watch?v=AeedWEyMYYo")), false)
assert.strictEqual(T.isMusic({ identity: "Strawberry", metadata: { "xesam:url": "/v/clip.mp4" } }), false)
console.log("ok")
