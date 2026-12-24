# Discord Music

![Discord Music: the bar icon and the "Listening to Music" status it creates (example song)](preview.png)

An Omarchy bar widget that shows the song you're playing as your Discord status
("Listening to …", with title, artist, cover and a progress bar). Discord has no
built-in YouTube Music status; this adds one, and works the same for Spotify,
SoundCloud and other music apps and sites.

No extra software: it uses the shell's built-in media data and a small helper
written against Python's standard library, which every Omarchy install has.
It installs no packages, runs no system service and makes no network requests.
No sudo or pkexec is required.

## Install

```bash
omarchy plugin add https://github.com/dfrost90/omarchy-discord-music.git --enable
```

Then:

1. **Click the Discord icon** in the bar and turn on the switch. Nothing is
   shared until you do.
2. In Discord, **User Settings → Activity Privacy → Share my activity** must be on.

## Use

- **Click the icon** to open the panel. It shows the song sent to Discord, or why
  there is none, and, when there are several players, what each one is playing. Click one to
  share it instead. Point at one to choose what it shares:
  - **Music** (the note, and the default) shares what is [clearly music](#what-gets-shared).
  - **All** (the camera) shares everything it plays, including videos.
  - **Never** (the crossed circle) shares nothing from it.
- **Right-click the icon** to turn sharing on or off.
- **Keyboard**: with the panel open, Space turns sharing on or off, Up and Down
  move between players, Left and Right between their choices, Enter picks, and
  Escape closes.
- **Colored icon**: something is playing that isn't clearly music, so it isn't
  shared. Open the panel to choose. You're asked once per player.
- Choices are saved as this widget's own options in `~/.config/omarchy/shell.json`.
  The plugin changes no other configuration.
- **Bright icon**: a song is on your profile now. **Dimmed**: nothing is, because
  nothing plays, sharing is off or Discord isn't running. Hover for details.
- **Several players at once**: the one you started last is shared. To share
  another one that's playing, click it in the panel, even if it isn't clearly music; it stays shared until it
  stops, even if others start.
- Songs from YouTube Music in browsers that report the page address, such as
  Firefox, get a **Listen on YouTube Music** button. Discord shows it to others,
  not on your own profile.
- The status shows only while something is playing and clears when you pause or
  stop sharing.

## What gets shared

By default only playback that is clearly music, so nothing else reaches your
profile unasked:

- **Music sites** in browsers that report the page address, such as Firefox:
  YouTube Music, Spotify, SoundCloud, Apple Music, Tidal, Deezer, Bandcamp,
  Amazon Music, Pandora, Qobuz and Yandex Music. Regular YouTube and other tabs
  are not shared.
- **YouTube Music as a web app** in Chromium, Chrome or Brave (its own window, as
  made with Omarchy's web app installer). Its ads aren't shared.
  If a song you opened from a link doesn't show up, pause it and play it again:
  YouTube Music sometimes leaves the first song out of the window title. The
  panel then says "No song title yet".
- **Local audio files** (`.mp3`, `.flac`, `.opus` and similar) in any player,
  including Omaview, mpv and cliamp. cliamp's radio and other streams are asked
  about first.
- **Music apps**: Spotify, Rhythmbox, Strawberry, Elisa, Lollypop, Amberol,
  Audacious, cmus, MPD, ncspot, Cider, Feishin, Supersonic and similar.

Everything else is skipped: other browser tabs, video players, local video files
and apps not on the list.

**Chromium, Chrome and other Chromium-based browsers** don't report which page is
playing. YouTube Music in its own web app window is recognized by that window's
title; everything else in them is skipped, even on a music site. To share the rest,
click the browser in the panel, which lasts until it stops, or choose **All** for
it, which lasts for good and includes videos.

## Settings

Set with `omarchy bar set io.github.dfrost90.discord-music <key> <value> --json`:

| Key | Default | Meaning |
|-----|---------|---------|
| `sharing` | `false` | The switch in the panel. |
| `allow` | `[]` | Always share these players too, on top of the music rule. **All** adds to this. |
| `players` | `[]` | Share only these players instead of the music rule above (`allow` still adds to it), e.g. `'["Mozilla firefox", "mpv"]'`. Names are the players' MPRIS identities (see below). |
| `ignore` | `[]` | Never share these players, e.g. `'["Spotify"]'`. Wins over `players` and `allow`. **Never** adds to this. |
| `asked` | `[]` | Players the colored icon has already asked about. |
| `applicationId` | built in | Use your own Discord application instead. |

To list the identities of the players running now:

```bash
busctl --user list | grep -o 'org\.mpris\.MediaPlayer2\S*' | xargs -I{} busctl --user get-property {} /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2 Identity
```

### Spotify

If you also connected Spotify in Discord (Settings → Connections), Discord
shows its own Spotify card, so ignore Spotify here to avoid a second one:

```bash
omarchy bar set io.github.dfrost90.discord-music ignore '["Spotify"]' --json
```

## Privacy

- Nothing is shared until you turn it on, and by default only music (see
  above). Anything else is shared only if you click it in the panel, until it
  stops, or choose **All** for its player
  or list it in the settings.
- The song's title, artist, album, cover address, YouTube Music link and position go only to the
  Discord app on your computer, which shows them on your profile.
- The link holds only the song's public video ID, never the playlist or anything
  else in the page's address.
- Window titles are read only to recognize YouTube Music's web app window. They
  are not stored or sent.
- Turning sharing off clears the song within a few seconds. The idle connection to
  Discord closes after a minute.
- The helper connects only to Discord's socket in your private runtime
  directory (`$XDG_RUNTIME_DIR`), and only after checking that the socket and
  the program behind it belong to your own account.
- Covers: when a player gives a cover link in the known public form of a music
  service (Spotify, Apple, Deezer and similar), or reports a YouTube video's
  address, Discord loads the image itself (for YouTube, the thumbnail at
  `i.ytimg.com`). Any other cover link, such as one from your own music server or
  with anything added after the image's address, is never sent, since it can
  contain a login. The plugin makes no request of its own. Songs without one show the "Music"
  app icon.

## Dependencies

- Discord desktop (official client, Flatpak or Snap) running on the same
  machine, as the same user.
  Omarchy's own **Discord** launcher opens the web version, which can't show a
  status from other programs. Install the desktop app with
  `omarchy pkg add discord`.
- `python3`, already part of every Omarchy install.

## Remove

```bash
omarchy plugin remove io.github.dfrost90.discord-music
```

Your Discord status clears as soon as the widget stops.

## Development

```bash
python3 -I tests/test_presence.py
node tests/test_track.js
omarchy plugin validate .
```

## License

MIT
