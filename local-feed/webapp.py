"""Serve the shared reader, offline assets and the local feed API."""

import json
import struct
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from ingest import open_db, read_cards

HERE = Path(__file__).resolve().parent
PROTOTYPE = HERE.parent / "prototype"


def png(size):
    def chunk(t, d):
        return struct.pack("!I", len(d)) + t + d + struct.pack("!I", zlib.crc32(t + d))

    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            a, b = x / size, y / size
            inside = (
                (0.26 < a < 0.38 and 0.23 < b < 0.74)
                or (0.26 < a < 0.73 and 0.23 < b < 0.34)
                or (0.35 < a < 0.63 and 0.44 < b < 0.54)
            )
            dot = (a - 0.69) ** 2 + (b - 0.69) ** 2 < 0.0036
            row.extend((243, 234, 218) if inside or dot else (117, 40, 31))
        rows.append(row)
    return (
        bytes.fromhex("89504e470d0a1a0a")
        + chunk(b"IHDR", struct.pack("!2I5B", size, size, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(b"".join(rows)))
        + chunk(b"IEND", b"")
    )


def make_index():
    template = (PROTOTYPE / "template.html").read_text(encoding="utf8")
    return template.replace(
        "<!--STYLE-->",
        '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png"><meta name="theme-color" content="#f7f3e9"><style>'
        + (PROTOTYPE / "reader.css").read_text(encoding="utf8")
        + "</style>",
    ).replace(
        "<!--SCRIPT-->",
        '<script id="snapshot" type="application/json">{"cards":[],"generated_at":null}</script><script src="/live-bootstrap.js"></script><script>'
        + (PROTOTYPE / "feed-core.cjs").read_text(encoding="utf8")
        + "\n"
        + (PROTOTYPE / "reader.js").read_text(encoding="utf8")
        + '</script><script src="/live-client.js"></script>',
    )


def server(host, port, path):
    path = Path(path)
    with open_db(path):
        pass
    assets = {
        "/": ("text/html; charset=utf-8", make_index().encode()),
        "/manifest.webmanifest": (
            "application/manifest+json",
            (HERE / "manifest.webmanifest").read_bytes(),
        ),
        "/sw.js": ("text/javascript; charset=utf-8", (HERE / "sw.js").read_bytes()),
        "/live-bootstrap.js": (
            "text/javascript; charset=utf-8",
            (HERE / "live-bootstrap.js").read_bytes(),
        ),
        "/live-client.js": (
            "text/javascript; charset=utf-8",
            (HERE / "live-client.js").read_bytes(),
        ),
    }
    for s in (192, 512):
        assets[f"/icon-{s}.png"] = ("image/png", png(s))

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            route = urlsplit(self.path).path
            if route in assets:
                content_type, body = assets[route]
                return self.send(200, content_type, body)
            if route == "/healthz":
                return self.send(200, "application/json", b'{"ok":true}')
            if route == "/api/feed":
                with open_db(path) as db:
                    states = [
                        dict(row)
                        for row in db.execute("SELECT * FROM sync_state ORDER BY key")
                    ]
                    data = {
                        "cards": read_cards(db),
                        "generated_at": max(
                            (s["fetched_at"] for s in states if not s["error"]),
                            default=None,
                        ),
                        "sources": states,
                    }
                return self.send(
                    200,
                    "application/json; charset=utf-8",
                    json.dumps(data, ensure_ascii=False).encode(),
                )
            return self.send(404, "text/plain; charset=utf-8", b"Not found")

        def send(self, status, typ, data):
            self.send_response(status)
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(data)))
            self.send_header(
                "Cache-Control",
                "no-store" if typ.startswith("application/json") else "no-cache",
            )
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

    return ThreadingHTTPServer((host, port), Handler)
