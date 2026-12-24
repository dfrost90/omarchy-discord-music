#!/usr/bin/env python3
"""Sends the playing song to the local Discord client as a "Listening to" activity.

Reads one JSON object per line on stdin, from the bar widget:
  {"track": {"title", "artist", "album", "art", "link", "start", "end"}}   (ms epoch times)
  {"track": null}                                                   (clear)
Writes one status word per line on stdout: "connected", "closed"
when Discord isn't running, "waiting" when it is but hasn't answered yet, or
"standby" when another copy (the same widget on another screen's bar) is the
one talking to Discord; a standby copy takes over if that one stops.
Exits when stdin closes; Discord drops the activity with the connection.

Standard library only, so it runs on any Omarchy install without setup.
Makes no network requests: it only talks to Discord's socket in the user's
private runtime directory, after checking the socket and its peer belong to
the same user.
"""
import fcntl
import json
import os
import re
import select
import socket
import stat
import struct
import sys
import time
import uuid

OP_HANDSHAKE, OP_FRAME, OP_CLOSE, OP_PING, OP_PONG = 0, 1, 2, 3, 4
RETRY_SECONDS = 5
IO_TIMEOUT = 2.0         # any single read or write to Discord
HANDSHAKE_TIMEOUT = 5.0  # waiting for Discord's READY
MIN_SEND_GAP = 4.1       # Discord allows 5 activity updates per 20 s
MAX_FRAME = 64 * 1024
FIELD_MAX = 128
MUSIC_LINK = re.compile(r"https://music\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}")


def frame(op, payload):
    data = json.dumps(payload, separators=(",", ":")).encode()
    return struct.pack("<II", op, len(data)) + data


def socket_paths(env=os.environ):
    """Discord's IPC sockets, only under the user's private runtime directory."""
    runtime = env.get("XDG_RUNTIME_DIR")
    if not runtime:
        return
    for base in (runtime,
                 os.path.join(runtime, "app", "com.discordapp.Discord"),
                 os.path.join(runtime, "snap.discord")):
        for i in range(10):
            yield os.path.join(base, "discord-ipc-%d" % i)


def take_lock(env=os.environ):
    """Open file descriptor holding the single-sender lock, or None if another copy has it."""
    runtime = env.get("XDG_RUNTIME_DIR")
    if not runtime:
        return None
    try:
        fd = os.open(os.path.join(runtime, "omarchy-discord-music.lock"),
                     os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
    except OSError:
        return None
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return fd
    except OSError:
        os.close(fd)
        return None


def owned_socket(path, uid):
    """The path is a socket (not a link) owned by `uid`."""
    try:
        st = os.lstat(path)
    except OSError:
        return False
    return stat.S_ISSOCK(st.st_mode) and st.st_uid == uid


def peer_uid(sock):
    creds = sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
    return struct.unpack("3i", creds)[1]


def field(value):
    text = " ".join(str(value or "").split())
    if len(text) > FIELD_MAX:
        text = text[: FIELD_MAX - 1] + "…"
    # Discord rejects fields shorter than 2 characters.
    return text + "​" if len(text) == 1 else text


def build_activity(track):
    if not track or not field(track.get("title")):
        return None
    activity = {"type": 2, "status_display_type": 1, "details": field(track["title"])}
    if field(track.get("artist")):
        activity["state"] = field(track["artist"])
    art = str(track.get("art") or "")
    if art.startswith("https://") and len(art) <= 256:
        activity["assets"] = {"large_image": art}
        if field(track.get("album")):
            activity["assets"]["large_text"] = field(track["album"])
    link = str(track.get("link") or "")
    if MUSIC_LINK.fullmatch(link):
        activity["buttons"] = [{"label": "Listen on YouTube Music", "url": link}]
    start, end = track.get("start"), track.get("end")
    if isinstance(start, (int, float)) and start > 0:
        stamps = {"start": int(start)}
        if isinstance(end, (int, float)) and end > start:
            stamps["end"] = int(end)
        activity["timestamps"] = stamps
    return activity


class Frames:
    """Collects bytes until whole frames are available. Bounded."""

    def __init__(self):
        self.buffer = b""

    def feed(self, data):
        self.buffer += data
        out = []
        while len(self.buffer) >= 8:
            op, length = struct.unpack("<II", self.buffer[:8])
            if length > MAX_FRAME:
                raise OSError("frame too large")
            if len(self.buffer) < 8 + length:
                break
            out.append((op, self.buffer[8:8 + length]))
            self.buffer = self.buffer[8 + length:]
        return out


class Discord:
    def __init__(self, client_id, env=os.environ, uid=None):
        self.client_id = client_id
        self.env = env
        self.uid = os.getuid() if uid is None else uid
        self.sock = None
        self.frames = Frames()
        self.running = False  # something listened on a socket at the last try

    def connect(self):
        self.running = False
        for path in socket_paths(self.env):
            if not owned_socket(path, self.uid):
                continue
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            try:
                sock.settimeout(IO_TIMEOUT)
                sock.connect(path)
                if peer_uid(sock) != self.uid:
                    raise OSError("socket belongs to another user")
                self.running = True
                sock.sendall(frame(OP_HANDSHAKE, {"v": 1, "client_id": self.client_id}))
                frames = self._await_ready(sock)
                if frames:
                    self.sock, self.frames = sock, frames  # keeps bytes that came after READY
                    return True
            except OSError:
                pass
            sock.close()
        return False

    def _await_ready(self, sock):
        """The frame reader, positioned after Discord's READY; None if it didn't come."""
        frames, deadline = Frames(), time.monotonic() + HANDSHAKE_TIMEOUT
        while time.monotonic() < deadline:
            ready, _, _ = select.select([sock], [], [], max(0, deadline - time.monotonic()))
            if not ready:
                return None
            data = sock.recv(4096)
            if not data:
                return None
            # Feed only the first frame's worth, so whatever follows stays buffered.
            frames.buffer += data
            if len(frames.buffer) >= 8:
                op, length = struct.unpack("<II", frames.buffer[:8])
                if length > MAX_FRAME:
                    return None
                if len(frames.buffer) >= 8 + length:
                    frames.buffer = frames.buffer[8 + length:]
                    return frames if op == OP_FRAME else None
        return None

    def drain(self):
        """Handle what Discord sent (pings, replies). False when the link is gone."""
        try:
            data = self.sock.recv(65536)
            if not data:
                raise OSError("closed")
            for op, payload in self.frames.feed(data):
                if op == OP_PING:
                    self.sock.sendall(struct.pack("<II", OP_PONG, len(payload)) + payload)
                elif op == OP_CLOSE:
                    raise OSError("closed by Discord")
                elif b'"evt":"ERROR"' in payload:
                    print("discord: " + payload[:300].decode(errors="replace"), file=sys.stderr, flush=True)
            return True
        except OSError:
            self.close()
            return False

    def set_activity(self, activity):
        payload = {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": activity},
                   "nonce": str(uuid.uuid4())}
        try:
            self.sock.sendall(frame(OP_FRAME, payload))  # bounded by IO_TIMEOUT
            return True
        except OSError:
            self.close()
            return False

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass
        self.sock = None


def say(status):
    print(status, flush=True)


def main(argv):
    if len(argv) != 2 or not argv[1].isdigit():
        print("usage: discord-presence.py <discord-application-id>", file=sys.stderr)
        return 2
    discord = Discord(argv[1])
    lock = None
    wanted, sent, dirty = None, None, False
    last_send, next_try, status = 0.0, 0.0, ""
    stdin_fd = sys.stdin.fileno()
    pending = b""

    while True:
        now = time.monotonic()
        if lock is None:
            lock = take_lock()
        if lock is None:
            new_status = "standby"
        elif not discord.sock and now >= next_try:
            if discord.connect():
                sent, dirty = None, True
            # Also after success, so a Discord that keeps hanging up isn't retried in a loop.
            next_try = time.monotonic() + RETRY_SECONDS
        if lock is not None:
            new_status = "connected" if discord.sock else "waiting" if discord.running else "closed"
        if new_status != status:
            status = new_status
            say(status)

        if discord.sock and dirty and now - last_send >= MIN_SEND_GAP:
            if wanted != sent and discord.set_activity(wanted):
                sent, last_send = wanted, now
            dirty = discord.sock is not None and wanted != sent

        timeout = RETRY_SECONDS
        if dirty and discord.sock:
            timeout = max(0.1, MIN_SEND_GAP - (now - last_send))
        readers = [stdin_fd] + ([discord.sock] if discord.sock else [])
        ready, _, _ = select.select(readers, [], [], timeout)

        if discord.sock and discord.sock in ready and not discord.drain():
            continue
        if stdin_fd in ready:
            chunk = os.read(stdin_fd, 65536)
            if not chunk:
                discord.close()
                return 0
            pending += chunk
            if len(pending) > 1 << 20:
                pending = b""
            *lines, pending = pending.split(b"\n")
            for line in lines:
                try:
                    track = json.loads(line).get("track")
                except (ValueError, AttributeError):
                    continue
                wanted = build_activity(track if isinstance(track, dict) else None)
                dirty = wanted != sent


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except KeyboardInterrupt:
        sys.exit(130)
