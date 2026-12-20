#!/usr/bin/env python3
"""Sends the playing song to the local Discord client as a "Listening to" activity.

Reads one JSON object per line on stdin, from the bar widget:
  {"track": {"title", "artist", "album", "art", "start", "end"}}   (ms epoch times)
  {"track": null}                                                   (clear)
Writes one status word per line on stdout: "connected" or "waiting".
Exits when stdin closes; Discord drops the activity with the connection.

Standard library only, so it runs on any Omarchy install without setup.
"""
import json
import os
import select
import socket
import struct
import sys
import time
import urllib.parse
import urllib.request
import uuid

OP_HANDSHAKE, OP_FRAME, OP_CLOSE, OP_PING, OP_PONG = 0, 1, 2, 3, 4
RETRY_SECONDS = 5
MIN_SEND_GAP = 4.1  # Discord allows 5 activity updates per 20 s
FIELD_MAX = 128
COVER_HOSTS = ("mzstatic.com",)


def frame(op, payload):
    data = json.dumps(payload, separators=(",", ":")).encode()
    return struct.pack("<II", op, len(data)) + data


def socket_paths(env=os.environ):
    bases = []
    runtime = env.get("XDG_RUNTIME_DIR")
    if runtime:
        bases += [runtime, os.path.join(runtime, "app", "com.discordapp.Discord"),
                  os.path.join(runtime, "snap.discord")]
    bases += [env.get("TMPDIR", "/tmp"), "/tmp"]
    for base in bases:
        for i in range(10):
            yield os.path.join(base, "discord-ipc-%d" % i)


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
    assets = {}
    art = str(track.get("art") or "")
    if art.startswith("https://") and len(art) <= 256:
        assets["large_image"] = art
        if field(track.get("album")):
            assets["large_text"] = field(track["album"])
    if assets:
        activity["assets"] = assets
    start, end = track.get("start"), track.get("end")
    if isinstance(start, (int, float)) and start > 0:
        stamps = {"start": int(start)}
        if isinstance(end, (int, float)) and end > start:
            stamps["end"] = int(end)
        activity["timestamps"] = stamps
    return activity


def lookup_cover(artist, title, cache, opener=urllib.request.urlopen):
    """Album art from the iTunes Search API. Only called when the user opted in."""
    key = (artist, title)
    if key in cache:
        return cache[key]
    url = ""
    try:
        query = urllib.parse.urlencode({"term": "%s %s" % (artist, title), "entity": "song", "limit": 1})
        with opener("https://itunes.apple.com/search?" + query, timeout=5) as resp:
            body = resp.read(256 * 1024)
        results = json.loads(body).get("results") or []
        art = str(results[0].get("artworkUrl100") or "") if results else ""
        host = urllib.parse.urlparse(art).hostname or ""
        if art.startswith("https://") and host.endswith(COVER_HOSTS):
            url = art.replace("100x100bb", "512x512bb")
    except Exception:
        url = ""
    if len(cache) > 500:
        cache.clear()
    cache[key] = url
    return url


class Discord:
    def __init__(self, client_id, env=os.environ):
        self.client_id = client_id
        self.env = env
        self.sock = None
        self.buffer = b""

    def connect(self):
        for path in socket_paths(self.env):
            try:
                sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                sock.settimeout(5)
                sock.connect(path)
                sock.sendall(frame(OP_HANDSHAKE, {"v": 1, "client_id": self.client_id}))
                op, _ = self._read_frame(sock)
                if op != OP_FRAME:
                    sock.close()
                    continue
                sock.settimeout(None)
                self.sock = sock
                return True
            except OSError:
                continue
        return False

    @staticmethod
    def _read_frame(sock):
        header = b""
        while len(header) < 8:
            chunk = sock.recv(8 - len(header))
            if not chunk:
                raise OSError("closed")
            header += chunk
        op, length = struct.unpack("<II", header)
        if length > 1 << 20:
            raise OSError("frame too large")
        data = b""
        while len(data) < length:
            chunk = sock.recv(length - len(data))
            if not chunk:
                raise OSError("closed")
            data += chunk
        return op, data

    def drain(self):
        """Handle what Discord sent us (pings, replies). False when it hung up."""
        try:
            op, data = self._read_frame(self.sock)
        except OSError:
            self.close()
            return False
        if op == OP_PING:
            self.sock.sendall(struct.pack("<II", OP_PONG, len(data)) + data)
        elif op == OP_CLOSE:
            self.close()
            return False
        elif b'"evt":"ERROR"' in data:
            print("discord: " + data[:300].decode(errors="replace"), file=sys.stderr, flush=True)
        return True

    def set_activity(self, activity):
        payload = {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": activity},
                   "nonce": str(uuid.uuid4())}
        try:
            self.sock.sendall(frame(OP_FRAME, payload))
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
    if len(argv) < 2 or not argv[1].isdigit():
        print("usage: discord-presence.py <discord-application-id> [--covers]", file=sys.stderr)
        return 2
    covers = "--covers" in argv[2:]
    discord = Discord(argv[1])
    cache = {}
    wanted, sent, dirty = None, None, False
    last_send, next_try, status = 0.0, 0.0, ""
    stdin = sys.stdin.buffer
    pending = b""

    while True:
        now = time.monotonic()
        if not discord.sock and now >= next_try:
            if discord.connect():
                sent, dirty = None, True
            else:
                next_try = now + RETRY_SECONDS
        new_status = "connected" if discord.sock else "waiting"
        if new_status != status:
            status = new_status
            say(status)

        if discord.sock and dirty and now - last_send >= MIN_SEND_GAP:
            if wanted != sent and discord.set_activity(wanted):
                sent, last_send = wanted, now
            dirty = discord.sock is not None and wanted != sent

        timeout = RETRY_SECONDS
        if dirty:
            timeout = max(0.1, MIN_SEND_GAP - (now - last_send))
        readers = [stdin] + ([discord.sock] if discord.sock else [])
        ready, _, _ = select.select(readers, [], [], timeout)

        if discord.sock in ready and not discord.drain():
            continue
        if stdin in ready:
            chunk = os.read(stdin.fileno(), 65536)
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
                if covers and isinstance(track, dict) and not str(track.get("art") or "").startswith("https://"):
                    track["art"] = lookup_cover(str(track.get("artist") or ""), str(track.get("title") or ""), cache)
                wanted = build_activity(track if isinstance(track, dict) else None)
                dirty = wanted != sent


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except KeyboardInterrupt:
        sys.exit(130)
