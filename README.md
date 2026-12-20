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

1. **Click the Discord icon** in the bar to start sharing. Nothing is shared
   until you do.
2. In Discord, **User Settings → Activity Privacy → Share my activity** must be on.

## Use

- **Click the icon** to start or stop sharing. The choice is remembered as this
  widget's `sharing` option in `~/.config/omarchy/shell.json` (the same thing
  `omarchy bar set` writes). The plugin changes no other configuration.
- **Bright icon**: your song is being shared. **Dimmed**: sharing is off, or
  Discord isn't running. Hover for details.
- The status shows only while something is playing and clears when you pause or
  stop sharing.

## What gets shared

By default only music, so videos you watch aren't announced:

- **Browsers** (Firefox, Chromium, Chrome, Brave and others, including Omarchy
  web apps): only music sites, such as YouTube Music, Spotify, SoundCloud,
  Apple Music, Tidal, Deezer and Bandcamp. Regular YouTube and other tabs are
  not shared. When a browser doesn't report the page address, media counts as
  music only if it has an album, which music sites set and video pages don't.
- **Video players** (mpv, VLC, Celluloid, Videos, Haruna and similar): never.
- **Other apps** (Spotify desktop, Omaview, Rhythmbox, Strawberry, Elisa and so
  on): shared, except local video files (`.mp4`, `.mkv`, `.webm` and similar).

The `players` and `ignore` settings override this.

## Settings

Set with `omarchy bar set io.github.dfrost90.discord-music <key> <value> --json`:

| Key | Default | Meaning |
|-----|---------|---------|
| `sharing` | `false` | Same as clicking the icon. |
| `players` | `[]` | Share exactly these players instead of the music rule above, e.g. `'["Mozilla firefox", "mpv"]'`. Names are the players' MPRIS identities. |
| `ignore` | `[]` | Never share these players, e.g. `'["Spotify"]'`. Wins over `players`. |
| `applicationId` | built in | Use your own Discord application instead. |

### Spotify

If you also connected Spotify in Discord (Settings → Connections), Discord
shows its own Spotify card, so ignore Spotify here to avoid a second one:

```bash
omarchy bar set io.github.dfrost90.discord-music ignore '["Spotify"]' --json
```

## Privacy

- Nothing is shared until you click the icon, and by default only music (see
  above).
- The song's title, artist, album, cover address and position go only to the
  Discord app on your computer, which shows them on your profile.
- The helper connects only to Discord's socket in your private runtime
  directory (`$XDG_RUNTIME_DIR`), and only after checking that the socket and
  the program behind it belong to your own account.
- Covers: when a player gives an online cover, or the song is on YouTube Music,
  Discord loads the image itself (for YouTube, the thumbnail at `i.ytimg.com`).
  The plugin makes no request of its own. Songs without one show the "Music"
  app icon.

## Dependencies

- Discord desktop (official client, Flatpak or Snap) running on the same
  machine, as the same user.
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
