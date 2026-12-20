// Run: node tests/test_track.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const src = fs.readFileSync(path.join(__dirname, "..", "Track.js"), "utf8").replace(".pragma library", "")
const T = new Function(src + "; return { pickPlayer, payload, changed, plain, youtubeThumb }")()

const ff = { identity: "Mozilla firefox", isPlaying: true, trackTitle: "Song", trackArtist: "Band",
  trackAlbum: "LP", trackArtUrl: "file:///x.png", position: 30, length: 200, lengthSupported: true }
const vlc = { identity: "VLC media player", isPlaying: true, trackTitle: "Movie" }
const paused = Object.assign({}, ff, { isPlaying: false })

assert.strictEqual(T.pickPlayer([paused, vlc], []), vlc)
assert.strictEqual(T.pickPlayer([vlc, ff], ["mozilla FIREFOX"]), ff)
assert.strictEqual(T.pickPlayer([vlc, paused], ["Mozilla firefox"]), null)
assert.strictEqual(T.pickPlayer(null, null), null)
const spotify = { identity: "Spotify", isPlaying: true, trackTitle: "Track" }
assert.strictEqual(T.pickPlayer([spotify, ff], [], ["spotify"]), ff)
assert.strictEqual(T.pickPlayer([spotify], [], ["Spotify"]), null)
assert.strictEqual(T.pickPlayer([spotify, ff], ["Spotify", "Mozilla firefox"], ["Spotify"]), ff) // ignore wins
assert.strictEqual(T.pickPlayer([spotify], [], undefined), spotify)

const p = T.payload(ff, 100000)
assert.deepStrictEqual(p, { title: "Song", artist: "Band", album: "LP", art: "file:///x.png", start: 70000, end: 270000 })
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
assert.strictEqual(T.payload(Object.assign({}, yt, { trackArtUrl: "https://lh3.example/c.jpg" }), 0).art, "https://lh3.example/c.jpg")
console.log("ok")
