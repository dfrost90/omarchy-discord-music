// Run: node tests/test_track.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const src = fs.readFileSync(path.join(__dirname, "..", "Track.js"), "utf8").replace(".pragma library", "")
const T = new Function(src + "; return { pickPlayer, payload, changed, plain, youtubeThumb, isMusic, skippedPlayer, choice, sources, choose, songLine, whyNothing, shortName, withName, byLatest, started, keepPick, listed, musicLink }")()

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
assert.deepStrictEqual(p, { title: "Song", artist: "Band", album: "LP", art: "", link: "", start: 70000, end: 270000 })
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
// a pick in the panel holds until it stops for longer than between songs
assert.strictEqual(T.keepPick("a", "b", Infinity), "a")
assert.strictEqual(T.keepPick("a", "a", 700), "a")
assert.strictEqual(T.keepPick("a", "a", 9000), "")
assert.strictEqual(T.keepPick("", "a", 700), "")
assert.strictEqual(pick(["a", "b", "a"]), one)                                                 // picked, though b started later
assert.strictEqual(pick(["a", "b", "a"], [Object.assign({}, one, { isPlaying: false }), two]), two) // and it stopped
// a click shares what isn't clearly music too, but not refused players or ads
const click = (p, ignored, windows, only) => T.pickPlayer([one, p], only || [], ignored || [], [], windows || [], p.dbusName)
const video = Object.assign({}, chrome, { dbusName: "org.mpris.MediaPlayer2.chromium.instance7" })
assert.strictEqual(click(video), video)
assert.strictEqual(click(Object.assign({}, video, { isPlaying: false })), one)
assert.strictEqual(click(video, ["Chromium"]), one)
assert.strictEqual(click(video, [], [], [one.identity]), one)
assert.strictEqual(click(video, [], [{ appId: "chrome-music.youtube.com__watch-Default", title: "YouTube Music" }]), one)
assert.strictEqual(T.pickPlayer([video, one], [], [], [], [], ""), one)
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

// YouTube Music as a Chromium web app: recognized by its window, whose title names the song only while it plays
const app = (extra) => Object.assign({ identity: "Chromium", dbusName: "org.mpris.MediaPlayer2.chromium.instance42", isPlaying: true, trackTitle: "Lose Control", metadata: {} }, extra || {})
const win = (title, appId) => [{ appId: appId || "chrome-music.youtube.com__watch-Default", title: title }]
const song = win("Lose Control | YouTube Music")
assert.strictEqual(T.isMusic(app(), song), true)
assert.strictEqual(T.isMusic(app({ trackTitle: "Lose  Control " }), song), true)
assert.strictEqual(T.isMusic(app(), win("YouTube Music")), false)                                   // ad, or paused
assert.strictEqual(T.isMusic(app({ trackTitle: "" }), win(" | YouTube Music")), false)
assert.strictEqual(T.isMusic(app({ trackTitle: "Me at the zoo" }), song), false)                    // another tab plays
assert.strictEqual(T.isMusic(app(), win("Lose Control | YouTube Music", "chromium")), false)        // any page can have that title
for (const id of ["chrome-www.youtube.com__watch-Default", "chrome-music.youtube.com.evil.example__-Default", "chrome-evil.example__music.youtube.com__-Default", "x-chrome-music.youtube.com__-Default"])
  assert.strictEqual(T.isMusic(app(), win("Lose Control | YouTube Music", id)), false, id)
const brave = app({ identity: "Brave", dbusName: "org.mpris.MediaPlayer2.brave.instance7" })
assert.strictEqual(T.isMusic(brave, song), false)                                                   // the other browser's window
assert.strictEqual(T.isMusic(brave, win("Lose Control | YouTube Music", "brave-music.youtube.com__-Default")), true)
assert.strictEqual(T.isMusic(app({ dbusName: "org.mpris.MediaPlayer2.mpv" }), song), false)
assert.strictEqual(T.isMusic(app({ metadata: { "xesam:url": "https://www.youtube.com/watch?v=a" } }), song), false) // a page address wins
assert.strictEqual(T.pickPlayer([app()], [], [], [], song).identity, "Chromium")
assert.strictEqual(T.pickPlayer([app()], [], ["Chromium"], [], song), null)                         // ignore still wins
assert.strictEqual(T.skippedPlayer([app()], [], [], [], win("YouTube Music")), null)                // no question during ads
assert.strictEqual(T.skippedPlayer([app()], [], [], [], win("Clip", "chromium")).identity, "Chromium")
// panel: what was chosen, one row per player name, and what a choice saves
assert.strictEqual(T.choice(chrome, [], [], []), "music")
assert.strictEqual(T.choice(chrome, [], [], ["chromium"]), "all")
assert.strictEqual(T.choice(chrome, [], ["Chromium"], ["Chromium"]), "never")
assert.strictEqual(T.choice(chrome, ["Chromium"], [], []), "all")
assert.strictEqual(T.choice(chrome, ["Spotify"], [], []), "never")
const rows = T.sources([paused, chrome, null, ff, { identity: "" }], [], ["VLC", "chromium"], "mpv", [])
assert.deepStrictEqual(rows.map((r) => [r.name, r.playing, r.music, r.choice]), [
  ["Mozilla firefox", true, true, "music"], ["Chromium", true, false, "never"]]) // closed players aren't listed
assert.deepStrictEqual([rows[0].title, rows[0].artist], ["Song", "Band"])
// listed: what plays, or has played since the panel opened, unless the header says it all
const listed = (list, seen, allow, only, windows) =>
  T.listed(T.sources(list, only || [], [], allow || [], windows || []), seen || [], only || []).map((r) => r.name)
assert.deepStrictEqual(listed([paused, chrome]), ["Chromium"])                 // not music: something to choose
assert.deepStrictEqual(listed([paused, chrome], [paused.identity]), ["Mozilla firefox", "Chromium"])
assert.deepStrictEqual(listed([ff]), [])                                       // the only one, and shared
assert.deepStrictEqual(listed([ff, chrome]), ["Mozilla firefox", "Chromium"])
assert.deepStrictEqual(listed([paused], [paused.identity]), [])
assert.deepStrictEqual(listed([chrome], [], ["Chromium"]), ["Chromium"])       // set to "all": can be undone
assert.deepStrictEqual(listed([chrome], [], [], ["Chromium"]), [])             // from `players`: nothing to undo
assert.deepStrictEqual(listed([app()], [], [], [], win("YouTube Music")), [])  // an ad
assert.deepStrictEqual(listed([], ["Chromium"]), [])
// what can be shared now, and which of several players with one name stands for them
const ready = (list, allow) => T.sources(list, [], [], allow || [], []).map((r) => [r.bus, r.ready])
const named = (bus, over) => Object.assign({}, chrome, { dbusName: bus }, over)
assert.deepStrictEqual(ready([named("a")]), [["a", false]])                                    // plays, but isn't allowed
assert.deepStrictEqual(ready([named("a", { isPlaying: false }), named("b")], ["Chromium"]), [["b", true]])
assert.deepStrictEqual(ready([named("a"), named("b", { metadata: { "xesam:url": "https://music.youtube.com/" } }), named("c")]), [["b", true]])
assert.strictEqual(pick(T.started(["a", "b"], "b", Infinity)), two)                            // picked: counts as started last
assert.deepStrictEqual(T.sources(null, null, null, null), [])
assert.strictEqual(T.sources(Array.from({ length: 50 }, (_, i) => ({ identity: "p" + i })), [], [], []).length, 20)
assert.deepStrictEqual(T.choose("Chromium", "all", ["chromium", "mpv"], []), { allow: ["Chromium"], ignore: ["mpv"] })
assert.deepStrictEqual(T.choose("Chromium", "never", [], ["Chromium"]), { allow: [], ignore: ["Chromium"] })
assert.deepStrictEqual(T.choose("Chromium", "music", ["Chromium"], ["Chromium"]), { allow: [], ignore: [] })
assert.strictEqual(T.songLine("Song", ""), "Song")
// why nothing is shared
const why = (list, ignored, windows) => { const w = T.whyNothing(T.sources(list, [], ignored || [], [], windows || [])); return w.key + ":" + w.name }
assert.strictEqual(why([]), "idle:")
assert.strictEqual(why([paused]), "idle:")
assert.strictEqual(why([paused, chrome]), "skipped:Chromium")
assert.strictEqual(why([chrome], ["Chromium"]), "blocked:Chromium")
assert.strictEqual(why([app()], [], win("YouTube Music")), "waiting:Chromium")
assert.strictEqual(why([app()], ["Chromium"], win("YouTube Music")), "blocked:Chromium")
assert.strictEqual(T.sources([app()], [], [], [], song)[0].waiting, false)
assert.strictEqual(T.shortName("Mozilla firefox"), "Firefox")
assert.strictEqual(T.shortName("Brave"), "Brave")
// button link: YouTube Music songs only, nothing but the video ID
const link = "https://music.youtube.com/watch?v=AeedWEyMYYo"
assert.strictEqual(T.musicLink(link + "&list=PRIVATE&si=TRACK"), link)
assert.strictEqual(T.musicLink("https://music.youtube.com/watch?list=PRIVATE&v=AeedWEyMYYo"), link)
for (const url of ["https://www.youtube.com/watch?v=AeedWEyMYYo", "https://music.youtube.com/playlist?list=PL1", "https://music.youtube.com@evil.example/watch?v=AeedWEyMYYo", link + "X", undefined])
  assert.strictEqual(T.musicLink(url), "", url)
assert.strictEqual(T.payload(yt, 0).link, link)
// translations: only known texts, with the same placeholders as English
const qml = fs.readFileSync(path.join(__dirname, "..", "BarWidget.qml"), "utf8")
const i18n = path.join(__dirname, "..", "i18n"), read = (f) => JSON.parse(fs.readFileSync(path.join(i18n, f), "utf8")), en = read("en.json")
for (const file of fs.readdirSync(i18n)) for (const [key, text] of Object.entries(read(file))) {
  assert.ok(key in en && text, file + " " + key)
  assert.strictEqual(text.split("%1").length, en[key].split("%1").length, file + " " + key)
}
for (const [, key] of qml.matchAll(/strings\.t\("([^"]+)"/g)) assert.ok(key in en, key)
console.log("ok")
