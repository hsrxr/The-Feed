"""Serve the shared reader, offline assets and the local feed API."""

import hmac
import json
import os
import secrets
import threading
import time
from http.cookies import SimpleCookie, CookieError
from urllib.parse import parse_qs
import struct
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from ingest import open_db
from personal import Refresh, archive_page, mutate, payload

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
        '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png"><style>'
        + (PROTOTYPE / "reader.css").read_text(encoding="utf8")
        + "</style>",
    ).replace(
        "<!--SCRIPT-->",
        '<script id="snapshot" type="application/json">{"cards":[],"generated_at":null}</script><script src="/live-bootstrap.js"></script><script>'
        + "\n".join((PROTOTYPE / name).read_text(encoding="utf8")
                    for name in ("feed-core.cjs", "mesh.js", "stream.js", "reader.js"))
        + '</script><script src="/live-client.js"></script>',
    )


def static_assets():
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

    return assets


LOGIN = """<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>登录 · The Feed</title>
<style>body{background:#0a0b0d;color:#f5f6f7;margin:16vh auto;padding:0 24px;max-width:380px}
input,button{font:inherit;font-size:17px;border-radius:8px;border:1px solid #4d4e51;
padding:14px;width:100%;box-sizing:border-box;margin-top:12px}
button{background: #d0fb63;color:#0a0b0d}</style>
<h1>The Feed</h1><form method="post" action="/login">
<label>私人阅读台密码<input required type="password" name="password" autocomplete="current-password"></label>
<button>进入阅读台</button></form></html>""".encode()


def server(host, port, path, keys=None):
    path = Path(path)
    password = os.environ.get("FEED_PASSWORD", "")
    local = {"localhost", "127.0.0.1", "::1"}
    if (password and len(password) < 18) or (host not in local and not password):
        raise ValueError("非本机访问需设置至少 18 位的 FEED_PASSWORD 并使用 HTTPS 代理")
    with open_db(path):
        pass
    assets = static_assets()
    refresh = Refresh(path, keys)
    sessions, attempts = {}, []
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_request(self, code="-", size="-"):
            # Keep personal query strings and identity out of request logs.
            pass

        def session(self):
            try:
                cookie = SimpleCookie(self.headers.get("Cookie", "")).get("__Host-feed")
                return cookie.value if cookie else ""
            except CookieError:
                return ""

        def valid(self):
            if not password:
                return True
            with lock:
                return sessions.get(self.session(), 0) > time.monotonic()

        def permitted(self):
            try:
                host = self.headers["Host"]
                if not host or (not password and urlsplit("//" + host).hostname not in local):
                    return False
                origin = self.headers.get("Origin")
                return not origin or origin == ("https://" if password else "http://") + host
            except ValueError:
                return False

        def do_GET(self):
            route = urlsplit(self.path).path
            if route == "/healthz":
                return self.json(200, {"ok": True})
            if not self.permitted():
                return self.json(403, {"error": "主机不匹配"})
            if route == "/login":
                return self.send(200, "text/html; charset=utf-8", LOGIN) if password else self.redirect("/")
            if route in ("/api/feed", "/api/archive"):
                if not self.valid():
                    return self.json(401, {"error": "请先登录"})
                if route == "/api/archive":
                    params = parse_qs(urlsplit(self.path).query)
                    page = archive_page(path, {k: v[0] for k, v in params.items()})
                    if page is None:
                        return self.json(404, {"error": "未找到已启用的博客"})
                    return self.json(200, page)
                return self.render()
            if route == "/" and not self.valid():
                return self.redirect("/login")
            if route in assets:
                return self.send(200, *assets[route])
            self.json(404, {"error": "未找到"})

        def do_POST(self):
            route = urlsplit(self.path).path
            if not self.permitted() or (password and self.headers.get("X-Forwarded-Proto") != "https"):
                return self.json(403, {"error": "请使用本站的安全连接"})
            if route not in ("/login", "/logout", "/api/action"):
                return self.json(404, {"error": "未找到"})
            if route != "/login" and (self.headers.get("X-Feed") != "1" or
                                      self.headers.get_content_type() != "application/json"):
                return self.json(403, {"error": "请求无效"})
            if route != "/login" and not self.valid():
                return self.json(401, {"error": "请先登录"})
            try:
                length = int(self.headers.get("Content-Length", "-1"))
                if length < 0 or length > 8192:
                    return self.json(413, {"error": "请求过大"})
                body = self.rfile.read(length).decode()
                if route == "/login":
                    return self.login(body)
                if route == "/logout":
                    with lock:
                        sessions.pop(self.session(), None)
                    return self.json(200, {"ok": True}, cookie="__Host-feed=; Max-Age=0")
                obj = json.loads(body)
                json.dumps(obj, ensure_ascii=False).encode()
                refresh.request(mutate(path, obj))
            except (ValueError, RecursionError) as exc:
                return self.json(400, {"error": str(exc)[:140]})
            self.render()

        def login(self, body):
            if not password or self.headers.get_content_type() != "application/x-www-form-urlencoded":
                return self.json(403, {"error": "请从登录页面提交"})
            guess = parse_qs(body, max_num_fields=4).get("password", [""])[0]
            now = time.monotonic()
            with lock:
                attempts[:] = [stamp for stamp in attempts if now - stamp < 60]
                if len(attempts) >= 10:
                    return self.json(429, {"error": "请稍后再试"})
                if not hmac.compare_digest(guess.encode(), password.encode()):
                    attempts.append(now)
                    return self.send(401, "text/html; charset=utf-8", LOGIN.replace(
                        b"<form", "密码不正确，请重试。<form".encode()))
                for key in list(sessions):
                    if sessions[key] <= now:
                        del sessions[key]
                if len(sessions) >= 64:
                    del sessions[min(sessions, key=sessions.get)]
                token = secrets.token_urlsafe(32)
                sessions[token] = now + 604800
            return self.redirect("/", f"__Host-feed={token}; Max-Age=604800")

        def redirect(self, location, cookie=None):
            self.send(303, "text/plain", b"", cookie, location)

        def render(self):
            data = payload(path)
            data.update(refreshing=refresh.running, authenticated=bool(password))
            self.json(200, data)

        def json(self, status, obj, cookie=None):
            self.send(status, "application/json; charset=utf-8",
                      json.dumps(obj, ensure_ascii=False).encode(), cookie)

        def send(self, status, typ, data, cookie=None, location=None):
            self.send_response(status)
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(data)))
            if location:
                self.send_header("Location", location)
            if cookie:
                self.send_header("Set-Cookie", cookie + "; Path=/; SameSite=Lax; Secure; HttpOnly")
            if password:
                self.send_header("X-Feed-Private", "1")
            self.send_header("Cache-Control", "no-store" if password or "json" in typ else "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; "
                             "style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; object-src 'none'")
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

    http = ThreadingHTTPServer((host, port), Handler)
    http.refresh = refresh
    return http
