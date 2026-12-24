"""Run: python3 -I tests/test_presence.py"""
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "..", "scripts", "discord-presence.py")
spec = importlib.util.spec_from_file_location("presence", SCRIPT)
presence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(presence)


class Activity(unittest.TestCase):
    def test_full_track(self):
        a = presence.build_activity({"title": "The Hell Song", "artist": "Sum 41", "album": "Does This Look Infected?",
                                     "art": "https://i.ytimg.com/vi/x/hqdefault.jpg", "start": 1000, "end": 2000})
        self.assertEqual(a["type"], 2)
        self.assertEqual(a["details"], "The Hell Song")
        self.assertEqual(a["state"], "Sum 41")
        self.assertEqual(a["assets"], {"large_image": "https://i.ytimg.com/vi/x/hqdefault.jpg",
                                       "large_text": "Does This Look Infected?"})
        self.assertEqual(a["timestamps"], {"start": 1000, "end": 2000})

    def test_local_art_and_bad_times_dropped(self):
        a = presence.build_activity({"title": "T2", "art": "file:///tmp/cover.png", "start": 5, "end": 1})
        self.assertNotIn("assets", a)
        self.assertNotIn("state", a)
        self.assertEqual(a["timestamps"], {"start": 5})

    def test_clear_and_limits(self):
        self.assertIsNone(presence.build_activity(None))
        self.assertIsNone(presence.build_activity({"title": "   "}))
        self.assertEqual(len(presence.build_activity({"title": "x" * 500})["details"]), 128)
        self.assertEqual(presence.build_activity({"title": "X"})["details"], "X​")
        self.assertNotIn("assets", presence.build_activity({"title": "T", "art": "https://" + "a" * 300}))


    def test_button_only_for_a_plain_youtube_music_link(self):
        link = "https://music.youtube.com/watch?v=AeedWEyMYYo"
        self.assertEqual(presence.build_activity({"title": "T2", "link": link})["buttons"],
                         [{"label": "Listen on YouTube Music", "url": link}])
        for bad in (None, "", link + "&list=x", link + "\n", "https://evil.example/", "http" + link[5:]):
            self.assertNotIn("buttons", presence.build_activity({"title": "T2", "link": bad}))


class SocketTrust(unittest.TestCase):
    def test_only_private_runtime_dir(self):
        paths = list(presence.socket_paths({"XDG_RUNTIME_DIR": "/run/user/1000", "TMPDIR": "/tmp"}))
        self.assertTrue(paths)
        self.assertTrue(all(p.startswith("/run/user/1000/") for p in paths))
        self.assertEqual(list(presence.socket_paths({"TMPDIR": "/tmp"})), [])

    def test_owned_socket(self):
        tmp = tempfile.mkdtemp()
        path = os.path.join(tmp, "discord-ipc-0")
        s = socket.socket(socket.AF_UNIX)
        s.bind(path)
        self.assertTrue(presence.owned_socket(path, os.getuid()))
        self.assertFalse(presence.owned_socket(path, os.getuid() + 1))
        link = os.path.join(tmp, "discord-ipc-1")
        os.symlink(path, link)
        self.assertFalse(presence.owned_socket(link, os.getuid()))  # links are refused
        regular = os.path.join(tmp, "discord-ipc-2")
        open(regular, "w").close()
        self.assertFalse(presence.owned_socket(regular, os.getuid()))
        s.close()

    def test_peer_uid_is_ours(self):
        a, b = socket.socketpair(socket.AF_UNIX)
        self.assertEqual(presence.peer_uid(a), os.getuid())
        a.close(); b.close()

    def test_other_users_socket_not_used(self):
        tmp = tempfile.mkdtemp()
        server = socket.socket(socket.AF_UNIX)
        server.bind(os.path.join(tmp, "discord-ipc-0"))
        server.listen(1)
        d = presence.Discord("123", env={"XDG_RUNTIME_DIR": tmp}, uid=os.getuid() + 1)
        self.assertFalse(d.connect())
        server.close()


class Handshake(unittest.TestCase):
    def test_bytes_after_ready_are_kept(self):
        a, b = socket.socketpair(socket.AF_UNIX)
        ping = presence.frame(3, {"x": 1})
        b.sendall(presence.frame(1, {"evt": "READY"}) + ping)
        frames = presence.Discord("1")._await_ready(a)
        self.assertEqual(frames.buffer, ping)
        a.close(); b.close()

    def test_close_instead_of_ready(self):
        a, b = socket.socketpair(socket.AF_UNIX)
        b.sendall(presence.frame(2, {"code": 4000}))
        self.assertIsNone(presence.Discord("1")._await_ready(a))
        a.close(); b.close()


class Frames(unittest.TestCase):
    def test_partial_and_multiple(self):
        f = presence.Frames()
        data = presence.frame(1, {"a": 1}) + presence.frame(3, {"b": 2})
        self.assertEqual(f.feed(data[:5]), [])
        self.assertEqual(f.feed(data[5:12]), [])
        out = f.feed(data[12:])
        self.assertEqual([op for op, _ in out], [1, 3])
        self.assertEqual(f.buffer, b"")

    def test_oversized_frame_refused(self):
        with self.assertRaises(OSError):
            presence.Frames().feed(struct.pack("<II", 1, presence.MAX_FRAME + 1))


def fake_discord(tmp, behaviour):
    server = socket.socket(socket.AF_UNIX)
    server.bind(os.path.join(tmp, "discord-ipc-0"))
    server.listen(1)
    got = []

    def read(conn):
        op, n = struct.unpack("<II", conn.recv(8, socket.MSG_WAITALL))
        return op, json.loads(conn.recv(n, socket.MSG_WAITALL))

    def serve():
        conn, _ = server.accept()
        got.append(read(conn))
        behaviour(conn, read, got)

    t = threading.Thread(target=serve, daemon=True)
    t.start()
    return server, got, t


def run_helper(tmp):
    env = dict(os.environ, XDG_RUNTIME_DIR=tmp)
    return subprocess.Popen([sys.executable, "-I", SCRIPT, "123"], stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, env=env, text=True)


def wait_for(cond, seconds=8):
    end = time.monotonic() + seconds
    while time.monotonic() < end and not cond():
        time.sleep(0.05)
    return cond()


class EndToEnd(unittest.TestCase):
    def test_handshake_in_pieces_then_activity(self):
        tmp = tempfile.mkdtemp()

        def behaviour(conn, read, got):
            ready = presence.frame(1, {"evt": "READY"})
            conn.sendall(ready[:3]); time.sleep(0.2); conn.sendall(ready[3:])  # split frame
            got.append(read(conn))
            conn.recv(1)  # until the helper hangs up

        server, got, t = fake_discord(tmp, behaviour)
        proc = run_helper(tmp)
        self.assertEqual(proc.stdout.readline().strip(), "connected")
        proc.stdin.write(json.dumps({"track": {"title": "Song", "artist": "Band"}}) + "\n")
        proc.stdin.flush()
        self.assertTrue(wait_for(lambda: len(got) == 2))
        proc.stdin.close()
        self.assertEqual(proc.wait(10), 0)
        t.join(5); proc.stdout.close(); server.close()
        self.assertEqual(got[0], (0, {"v": 1, "client_id": "123"}))
        op, msg = got[1]
        self.assertEqual((op, msg["cmd"]), (1, "SET_ACTIVITY"))
        self.assertEqual(msg["args"]["activity"]["details"], "Song")

    def test_silent_discord_does_not_hang(self):
        tmp = tempfile.mkdtemp()
        server, got, t = fake_discord(tmp, lambda conn, read, got: time.sleep(30))  # never answers
        proc = run_helper(tmp)
        started = time.monotonic()
        self.assertEqual(proc.stdout.readline().strip(), "waiting")
        self.assertLess(time.monotonic() - started, presence.HANDSHAKE_TIMEOUT + 3)
        proc.stdin.close()  # still responsive: exits promptly
        self.assertEqual(proc.wait(10), 0)
        proc.stdout.close(); server.close()

    def test_second_copy_stands_by_then_takes_over(self):
        tmp = tempfile.mkdtemp()
        first = run_helper(tmp)
        self.assertEqual(first.stdout.readline().strip(), "closed")  # holds the lock, no Discord yet
        second = run_helper(tmp)
        self.assertEqual(second.stdout.readline().strip(), "standby")
        first.stdin.close(); self.assertEqual(first.wait(10), 0); first.stdout.close()
        self.assertEqual(second.stdout.readline().strip(), "closed")  # took over within a retry
        second.stdin.close(); self.assertEqual(second.wait(10), 0); second.stdout.close()

    def test_lock_file_is_private(self):
        tmp = tempfile.mkdtemp()
        fd = presence.take_lock({"XDG_RUNTIME_DIR": tmp})
        self.assertIsNotNone(fd)
        self.assertEqual(os.stat(os.path.join(tmp, "omarchy-discord-music.lock")).st_mode & 0o777, 0o600)
        self.assertIsNone(presence.take_lock({"XDG_RUNTIME_DIR": tmp}))  # held
        os.close(fd)
        self.assertIsNone(presence.take_lock({}))

    def test_dropped_connections_are_not_retried_in_a_loop(self):
        tmp = tempfile.mkdtemp()
        server = socket.socket(socket.AF_UNIX)
        server.bind(os.path.join(tmp, "discord-ipc-0"))
        server.listen(5)
        accepted = []

        def serve():  # accepts, says READY, hangs up
            while True:
                conn, _ = server.accept()
                accepted.append(1)
                conn.recv(4096)
                conn.sendall(presence.frame(1, {"evt": "READY"}))
                conn.close()

        threading.Thread(target=serve, daemon=True).start()
        proc = run_helper(tmp)
        time.sleep(presence.RETRY_SECONDS + 2)
        self.assertEqual(len(accepted), 2)  # once at start, once after the wait
        proc.stdin.close()
        self.assertEqual(proc.wait(10), 0)
        proc.stdout.close()

    def test_waits_without_discord(self):
        tmp = tempfile.mkdtemp()
        proc = run_helper(tmp)
        self.assertEqual(proc.stdout.readline().strip(), "closed")
        proc.stdin.close()
        self.assertEqual(proc.wait(10), 0)
        proc.stdout.close()

    def test_leftover_socket_counts_as_closed(self):
        tmp = tempfile.mkdtemp()
        s = socket.socket(socket.AF_UNIX)
        s.bind(os.path.join(tmp, "discord-ipc-0"))
        s.close()  # nobody listens, as after a crash
        d = presence.Discord("123", env={"XDG_RUNTIME_DIR": tmp})
        self.assertFalse(d.connect())
        self.assertFalse(d.running)

    def test_rejects_bad_arguments(self):
        for args in (["abc"], ["123", "--covers"], []):
            self.assertEqual(subprocess.run([sys.executable, "-I", SCRIPT] + args, capture_output=True).returncode, 2)


if __name__ == "__main__":
    unittest.main()
