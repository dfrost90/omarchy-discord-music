"""Run: python3 -I tests/test_presence.py"""
import io
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import threading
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
                                     "art": "https://x.mzstatic.com/a.jpg", "start": 1000, "end": 2000})
        self.assertEqual(a["type"], 2)
        self.assertEqual(a["details"], "The Hell Song")
        self.assertEqual(a["state"], "Sum 41")
        self.assertEqual(a["assets"], {"large_image": "https://x.mzstatic.com/a.jpg", "large_text": "Does This Look Infected?"})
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


class Covers(unittest.TestCase):
    def opener(self, payload):
        return lambda url, timeout: io.BytesIO(json.dumps(payload).encode())

    def test_accepts_itunes_art(self):
        url = presence.lookup_cover("a", "b", {}, self.opener(
            {"results": [{"artworkUrl100": "https://is1-ssl.mzstatic.com/x/100x100bb.jpg"}]}))
        self.assertEqual(url, "https://is1-ssl.mzstatic.com/x/512x512bb.jpg")

    def test_rejects_other_hosts_and_errors(self):
        self.assertEqual(presence.lookup_cover("a", "b", {}, self.opener(
            {"results": [{"artworkUrl100": "https://evil.example/x.jpg"}]})), "")

        def boom(url, timeout):
            raise OSError("offline")
        self.assertEqual(presence.lookup_cover("a", "c", {}, boom), "")


class EndToEnd(unittest.TestCase):
    def test_handshake_set_and_exit(self):
        tmp = tempfile.mkdtemp()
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
            conn.sendall(presence.frame(1, {"evt": "READY"}))
            got.append(read(conn))
            conn.recv(1)  # wait for the helper to hang up

        t = threading.Thread(target=serve, daemon=True)
        t.start()
        env = dict(os.environ, XDG_RUNTIME_DIR=tmp, TMPDIR=tmp)
        proc = subprocess.Popen([sys.executable, "-I", SCRIPT, "123"], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, env=env, text=True)
        self.assertEqual(proc.stdout.readline().strip(), "connected")
        proc.stdin.write(json.dumps({"track": {"title": "Song", "artist": "Band"}}) + "\n")
        proc.stdin.flush()
        for _ in range(100):
            if len(got) == 2:
                break
            threading.Event().wait(0.05)
        proc.stdin.close()
        self.assertEqual(proc.wait(10), 0)
        t.join(5)
        proc.stdout.close()
        server.close()
        self.assertEqual(got[0], (0, {"v": 1, "client_id": "123"}))
        op, msg = got[1]
        self.assertEqual((op, msg["cmd"]), (1, "SET_ACTIVITY"))
        self.assertEqual(msg["args"]["activity"]["details"], "Song")
        self.assertEqual(msg["args"]["activity"]["state"], "Band")

    def test_waits_without_discord(self):
        tmp = tempfile.mkdtemp()
        env = dict(os.environ, XDG_RUNTIME_DIR=tmp, TMPDIR=tmp)
        proc = subprocess.Popen([sys.executable, "-I", SCRIPT, "123"], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, env=env, text=True)
        self.assertEqual(proc.stdout.readline().strip(), "waiting")
        proc.stdin.close()
        self.assertEqual(proc.wait(10), 0)
        proc.stdout.close()

    def test_rejects_bad_id(self):
        self.assertEqual(subprocess.run([sys.executable, "-I", SCRIPT, "abc"], capture_output=True).returncode, 2)


if __name__ == "__main__":
    unittest.main()
