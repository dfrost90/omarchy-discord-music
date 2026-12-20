# Discord Music

![Discord Music: the bar icon and the "Listening to Music" status it creates (example song)](preview.png)

An Omarchy bar widget that shows the song you're playing as your Discord status
("Listening to …", with title, artist and a progress bar). Works with any
player that shows up in Omarchy's media controls: YouTube Music or Spotify in a
browser, Spotify desktop, VLC, mpv (with the `mpv-mpris` add-on) and so on.

No extra software: it uses the shell's built-in media data and a small helper
written against Python's standard library, which every Omarchy install has.
It installs no packages and runs no system service. No sudo or pkexec is required.

## Install

```bash
omarchy plugin add https://github.com/dfrost90/omarchy-discord-music.git --enable
```

Then, in Discord: **User Settings → Activity Privacy → Share my activity** must be on.

## Use

- **Click the icon** to stop or resume sharing. The choice is remembered as
  this widget's `sharing` option in `~/.config/omarchy/shell.json` (the same
  thing `omarchy bar set` writes). The plugin changes no other configuration.
- **Bright icon**: your song is being shared. **Dimmed**: sharing is off, or
  Discord isn't running. Hover for details.
- The status shows only while something is playing and clears when you pause.

## Settings

Set with `omarchy bar set io.github.dfrost90.discord-music <key> <value> --json`:

| Key | Default | Meaning |
|-----|---------|---------|
| `players` | `[]` (any) | Only share these players, e.g. `'["Mozilla firefox"]'`. Names are the players' MPRIS identities, such as `Mozilla firefox`, `Spotify` or `mpv`. |
| `ignore` | `[]` | Never share these players, e.g. `'["Spotify"]'`. Wins over `players`. |
| `covers` | `false` | Look up album covers online (see Privacy). |
| `sharing` | `true` | Same as clicking the icon. |
| `applicationId` | built in | Use your own Discord application instead. |

Example, share only Firefox:

```bash
omarchy bar set io.github.dfrost90.discord-music players '["Mozilla firefox"]' --json
```

### Spotify

Spotify works like any other player. If you also connected Spotify in Discord
(Settings → Connections), Discord shows its own Spotify card, so ignore Spotify
here to avoid a second one:

```bash
omarchy bar set io.github.dfrost90.discord-music ignore '["Spotify"]' --json
```

## Privacy

- By default **any** player that is playing is shared, including videos in a
  browser tab. Use `players` to limit it.
- Data goes only to the Discord app running on your computer, over its local
  socket, and from there to Discord as your status.
- Covers: when a player gives an online cover, or the song is playing on
  YouTube or YouTube Music, Discord loads that image itself (for YouTube, the
  video thumbnail at `i.ytimg.com`). The plugin makes no request of its own.
- With `covers` on, the artist and title of songs without a cover are sent to
  Apple's iTunes Search API (`itunes.apple.com`) to find one. Off by default.

## Dependencies

- Discord desktop (official client, Flatpak or Snap) running on the same machine.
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
