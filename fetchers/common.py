"""Shared helpers: HTTP, HTML cleaning, video-link extraction."""
import gzip
import html
import json
import os
import re
import ssl
import urllib.error
import urllib.request
from email.utils import parsedate_to_datetime
from datetime import datetime, timezone

UA = "AI-Pulse/1.0 (personal news reader; +https://github.com)"
TIMEOUT = 20


class SkipFetcher(Exception):
    """Raised when a fetcher is not configured (e.g. missing API key). Not an error."""


def _ssl_context():
    ctx = ssl.create_default_context()
    bundle = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
    if bundle and os.path.exists(bundle):
        ctx.load_verify_locations(bundle)
    return ctx


def http_get(url, headers=None, as_json=False, timeout=TIMEOUT):
    h = {"User-Agent": UA, "Accept-Encoding": "gzip", "Accept": "*/*"}
    h.update(headers or {})
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
        data = resp.read()
        if resp.headers.get("Content-Encoding") == "gzip":
            data = gzip.decompress(data)
    text = data.decode("utf-8", errors="replace")
    return json.loads(text) if as_json else text


TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def clean_text(s, limit=420):
    if not s:
        return ""
    s = TAG_RE.sub(" ", s)
    s = html.unescape(html.unescape(s))
    s = WS_RE.sub(" ", s).strip()
    if len(s) > limit:
        s = s[:limit].rsplit(" ", 1)[0] + "…"
    return s


VIDEO_RE = re.compile(
    r"https?://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?v=|shorts/|embed/)[\w-]{6,}|youtu\.be/[\w-]{6,}"
    r"|vimeo\.com/\d+|player\.vimeo\.com/video/\d+|video\.twimg\.com/[^\s\"'<>]+\.mp4[^\s\"'<>]*"
    r"|(?:www\.)?instagram\.com/reel/[\w-]+|(?:www\.)?loom\.com/share/\w+)",
    re.I)


def find_videos(*texts):
    found = []
    for t in texts:
        for m in VIDEO_RE.findall(t or ""):
            m = html.unescape(m)
            if m not in found:
                found.append(m)
    return found[:5]


def iso(dt_str):
    """Best-effort conversion of RSS/Atom/API dates to ISO UTC."""
    if not dt_str:
        return ""
    s = dt_str.strip()
    try:
        return parsedate_to_datetime(s).astimezone(timezone.utc).replace(microsecond=0).isoformat()
    except (TypeError, ValueError, IndexError):
        pass
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc).replace(microsecond=0).isoformat()
    except ValueError:
        return ""


def env(name):
    v = os.environ.get(name, "").strip()
    return v or None
