"""AI Pulse web server: serves the app, a small JSON API, and runs the daily fetch on schedule.

    python server.py        then open http://localhost:8787
"""
import json
import mimetypes
import socket
import sys
import threading
import time
import traceback
from datetime import datetime, timedelta
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

import collector
import db

ROOT = Path(__file__).parent
STATIC = ROOT / "static"
CFG = None


def lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # no packet is sent; this just picks the Wi-Fi address
            return s.getsockname()[0]
    except OSError:
        return "your-computer-ip"


def next_fetch_time(cfg):
    now = collector.local_now(cfg)
    hh, mm = map(int, cfg["schedule"].get("fetch_time", "09:30").split(":"))
    t = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if t <= now and not collector.due_today(cfg):
        t += timedelta(days=1)
    return t


def scheduler_loop():
    """Checks once a minute. Fetches at fetch_time, and catches up if the app was closed at that time."""
    first = True
    while True:
        try:
            if collector.due_today(CFG) and not collector.is_running():
                print(f"[{datetime.now():%H:%M}] Building today's digest…")
                collector.run("catch-up" if first else "schedule", CFG)
        except Exception:
            traceback.print_exc()
        first = False
        time.sleep(60)


class Handler(BaseHTTPRequestHandler):
    server_version = "AIPulse/1.0"

    def log_message(self, fmt, *args):  # quieter console
        if "/api/" in (args[0] if args else ""):
            return
        super().log_message(fmt, *args)

    # ---------------------------------------------------------------- helpers
    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n))
        except json.JSONDecodeError:
            return {}

    def _static(self, path):
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        f = (STATIC / rel).resolve()
        if not str(f).startswith(str(STATIC.resolve())) or not f.is_file():
            f = STATIC / "index.html"
        data = f.read_bytes()
        self.send_response(200)
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",):
            ctype += "; charset=utf-8"
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ---------------------------------------------------------------- routes
    def do_GET(self):
        u = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/items":
                return self._json(db.query_items(
                    category=q.get("category"), digest_date=q.get("date"), q=q.get("q"),
                    bookmarked=q.get("bookmarked") == "1", limit=min(int(q.get("limit", 60)), 200),
                    offset=int(q.get("offset", 0))))
            if u.path == "/api/digest":
                d = q.get("date") or collector.local_now(CFG).date().isoformat()
                return self._json({"date": d, "sections": db.digest(d, int(q.get("per", 8))), "counts": db.counts(d)})
            if u.path == "/api/dates":
                return self._json(db.digest_dates())
            if u.path == "/api/status":
                today = collector.local_now(CFG).date().isoformat()
                last = db.last_run()
                return self._json({
                    "today": today, "running": collector.is_running(), "last_run": last,
                    "today_ready": db.last_run(today) is not None,
                    "next_fetch": next_fetch_time(CFG).isoformat(),
                    "ready_by": CFG["schedule"].get("ready_by", "10:00"),
                    "timezone": CFG["schedule"].get("timezone"),
                    "counts": db.counts(), "counts_today": db.counts(today)})
            return self._static(u.path)
        except Exception as e:
            traceback.print_exc()
            return self._json({"error": str(e)}, 500)

    def do_POST(self):
        u = urlsplit(self.path)
        try:
            if u.path == "/api/refresh":
                if collector.is_running():
                    return self._json({"status": "already_running"})
                threading.Thread(target=collector.run, args=("manual", CFG), daemon=True).start()
                return self._json({"status": "started"})
            if u.path.startswith("/api/bookmarks/"):
                item_id = int(u.path.rsplit("/", 1)[1])
                b = self._body()
                on = db.set_bookmark(item_id, bool(b.get("on", True)), b.get("note", ""))
                return self._json({"id": item_id, "bookmarked": on})
            return self._json({"error": "not found"}, 404)
        except Exception as e:
            traceback.print_exc()
            return self._json({"error": str(e)}, 500)


def main():
    global CFG
    collector.load_env()
    CFG = collector.load_config()
    db.init()
    threading.Thread(target=scheduler_loop, daemon=True).start()
    port = int(CFG.get("port", 8787))
    lan = "--lan" in sys.argv  # also serve phones and tablets on the same Wi-Fi
    srv = ThreadingHTTPServer(("0.0.0.0" if lan else "127.0.0.1", port), Handler)
    print(f"AI Pulse is running at http://localhost:{port}  (daily fetch at "
          f"{CFG['schedule']['fetch_time']} {CFG['schedule']['timezone']}). Ctrl+C to stop.")
    if lan:
        print(f"On your phone (same Wi-Fi), open http://{lan_ip()}:{port}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
