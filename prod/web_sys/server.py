#!/usr/bin/env python3
"""roseWEB (cc.web) local server.

Serves the roseWEB page on 127.0.0.1 only. Python 3.9+ standard library.

    python prod/web_sys/server.py            # http://127.0.0.1:43191/
    python prod/web_sys/server.py --port 0   # any free port (prints the chosen port)

Port order: --port argument, then the PORT environment variable (Rosewood OS passes the
manifest port this way), then ROSEWEB_PORT, then 43191.
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
HOST = "127.0.0.1"
DEFAULT_PORT = 43191
SKU = "cc.web"
TITLE = "roseWEB"

mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")


class Handler(SimpleHTTPRequestHandler):
    server_version = "RosewoodROM/1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def log_message(self, fmt, *args):  # quiet
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if path == "/api/health":
            body = json.dumps({"ok": True, "sku": SKU, "title": TITLE}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path.startswith("/assets/icons/"):
            # Cartridge art lives at the repository root under assets/icons/.
            rel = path[len("/assets/icons/"):]
            root = (HERE.parents[1] / "assets" / "icons").resolve()
            target = (root / rel).resolve()
            if root not in target.parents or not target.is_file():
                self.send_error(404)
                return
            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(str(target))[0] or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_HEAD(self):
        if unquote(urlparse(self.path).path) == "/api/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            return
        super().do_HEAD()


def pick_port(argv):
    ap = argparse.ArgumentParser(description=TITLE + " local server")
    ap.add_argument("--port", type=int, default=None)
    ns, _ = ap.parse_known_args(argv)
    if ns.port is not None:
        return ns.port
    for name in ("PORT", "ROSEWEB_PORT"):
        raw = os.environ.get(name, "").strip()
        if raw.isdigit():
            return int(raw)
    return DEFAULT_PORT


def main() -> int:
    port = pick_port(sys.argv[1:])
    try:
        httpd = ThreadingHTTPServer((HOST, port), Handler)
    except OSError as exc:
        print(f"{TITLE}: cannot bind {HOST}:{port}: {exc}", file=sys.stderr)
        return 1
    actual = httpd.server_address[1]
    print(f"{TITLE} · {SKU} · http://{HOST}:{actual}/", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
