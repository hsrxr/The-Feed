"""User-provided RSS: resolve, check and connect to the same public address."""
import http.client
import ipaddress
import re
import socket
import ssl
from urllib.parse import urljoin, urlsplit


def validate_url(url):
    if not url.isascii() or re.search(r'[\s\\\x00-\x1f\x7f]', url):
        raise ValueError("请使用编码后的 HTTPS 网址")
    u = urlsplit(url)
    if (u.scheme != "https" or not u.hostname or u.port not in (None, 443)
            or u.username is not None or u.password is not None or u.fragment
            or not re.fullmatch(r"[a-z0-9.-]+", u.hostname)
            or "." not in u.hostname or u.hostname.rstrip(".").endswith((".local", ".internal"))
            or u.hostname.startswith(".") or ".." in u.hostname):
        raise ValueError("仅支持无账号、密码和片段的公网 HTTPS 地址")
    try:
        literal = ipaddress.ip_address(u.hostname)
    except ValueError:
        return u
    if not literal.is_global or literal.is_multicast:
        raise ValueError("仅支持公网 HTTPS 地址")
    return u


def public_xml(url, cap):
    for _ in range(4):
        u = validate_url(url)
        # Resolve IPv4 only to exclude translation / IPv4-mapped IPv6 addresses.
        records = socket.getaddrinfo(u.hostname, 443, socket.AF_INET, socket.SOCK_STREAM)
        ips = [ipaddress.ip_address(r[-1][0]) for r in records]
        if not ips or any(not ip.is_global or ip.is_multicast for ip in ips):
            raise ValueError("拒绝非公网地址")
        ctx = ssl.create_default_context()
        conn = http.client.HTTPSConnection(u.hostname, timeout=12, context=ctx)
        try:
            with socket.create_connection((str(ips[0]), 443), timeout=12) as raw:
                conn.sock = ctx.wrap_socket(raw, server_hostname=u.hostname)
                conn.request("GET", u._replace(scheme="", netloc="", path=u.path or "/").geturl() or "/",
                             headers={"User-Agent": "The-Feed/2.0", "Accept-Encoding": "identity"})
                with conn.getresponse() as res:
                    if res.status in (301, 302, 303, 307, 308) and res.getheader("Location"):
                        url = urljoin(url, res.getheader("Location"))
                        continue
                    if res.status != 200:
                        raise ValueError(f"RSS HTTP {res.status}")
                    data = res.read(cap + 1)
                    if len(data) > cap:
                        raise ValueError("RSS 文件太大")
                    return data
        finally:
            conn.close()
    raise ValueError("重定向次数过多")
