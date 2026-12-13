"""SQLite storage for AI Pulse. One small file (data/pulse.db), no server needed."""
import hashlib
import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

DB_PATH = Path(__file__).parent / "data" / "pulse.db"
_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id           INTEGER PRIMARY KEY,
    uid          TEXT UNIQUE NOT NULL,      -- hash of the normalised URL, for de-duplication
    title        TEXT NOT NULL,
    summary      TEXT DEFAULT '',
    url          TEXT NOT NULL,
    category     TEXT NOT NULL,             -- ai_news | models | repos | tech | research | videos | social
    source_type  TEXT NOT NULL,             -- web | github | huggingface | hackernews | reddit | youtube | x | instagram
    source_name  TEXT DEFAULT '',
    author       TEXT DEFAULT '',
    image        TEXT DEFAULT '',
    score        REAL DEFAULT 0,            -- stars, likes, points... whatever the source ranks by
    sources      TEXT DEFAULT '[]',         -- JSON list of {label, url}
    videos       TEXT DEFAULT '[]',         -- JSON list of video URLs
    extra        TEXT DEFAULT '{}',         -- JSON, source specific (language, downloads, tags...)
    published_at TEXT DEFAULT '',
    first_seen   TEXT NOT NULL,             -- UTC ISO time first fetched
    digest_date  TEXT NOT NULL,             -- local date (YYYY-MM-DD) of the digest it first appeared in
    last_seen    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_digest ON items(digest_date, category);
CREATE INDEX IF NOT EXISTS idx_items_cat ON items(category, score DESC);

CREATE TABLE IF NOT EXISTS bookmarks (
    item_id    INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    note       TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS runs (
    id          INTEGER PRIMARY KEY,
    started_at  TEXT NOT NULL,
    finished_at TEXT,
    digest_date TEXT NOT NULL,
    trigger     TEXT DEFAULT 'schedule',
    new_items   INTEGER DEFAULT 0,
    seen_items  INTEGER DEFAULT 0,
    report      TEXT DEFAULT '{}'          -- JSON: per-fetcher counts / errors / skipped
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);
"""

TRACKING_PARAMS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
                   "ref", "ref_src", "fbclid", "gclid", "s", "t"}


def now_utc() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def normalise_url(url: str) -> str:
    try:
        p = urlsplit(url.strip())
        q = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if k.lower() not in TRACKING_PARAMS]
        host = p.netloc.lower().replace("www.", "").replace("twitter.com", "x.com")
        path = p.path.rstrip("/") or "/"
        return urlunsplit((p.scheme.lower() or "https", host, path, urlencode(q), ""))
    except ValueError:
        return url.strip()


def make_uid(url: str) -> str:
    return hashlib.sha1(normalise_url(url).encode()).hexdigest()


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init():
    with connect() as c:
        c.executescript(SCHEMA)


def _merge_links(stored_json, new_links):
    """Join two lists of {"url": ...} links (or plain URL strings), keeping order and dropping repeats."""
    try:
        links = json.loads(stored_json or "[]")
    except json.JSONDecodeError:
        links = []
    have = {(l.get("url") if isinstance(l, dict) else l) for l in links}
    for l in new_links:
        u = l.get("url") if isinstance(l, dict) else l
        if u and u not in have:
            links.append(l)
            have.add(u)
    return links


def upsert_items(items, digest_date: str):
    """Insert new items; refresh score/last_seen for ones already stored. Returns (new, seen)."""
    new = seen = 0
    ts = now_utc()
    with _lock, connect() as c:
        for it in items:
            if not it.get("url") or not it.get("title"):
                continue
            uid = make_uid(it["url"])
            row = c.execute("SELECT id, sources, videos FROM items WHERE uid=?", (uid,)).fetchone()
            if row:
                seen += 1
                # The same story from another source: keep one card and add the new links to it.
                sources = _merge_links(row["sources"], it.get("sources") or [{"label": it.get("source_name") or "Source", "url": it["url"]}])
                videos = _merge_links(row["videos"], it.get("videos") or [])
                c.execute("UPDATE items SET score=MAX(score, ?), last_seen=?, extra=?, sources=?, videos=? WHERE id=?",
                          (it.get("score", 0) or 0, ts, json.dumps(it.get("extra", {})),
                           json.dumps(sources), json.dumps(videos), row["id"]))
                continue
            new += 1
            c.execute(
                """INSERT INTO items (uid,title,summary,url,category,source_type,source_name,author,image,
                   score,sources,videos,extra,published_at,first_seen,digest_date,last_seen)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (uid, it["title"][:400], (it.get("summary") or "")[:1200], it["url"], it["category"],
                 it["source_type"], it.get("source_name", ""), it.get("author", ""), it.get("image", ""),
                 it.get("score", 0) or 0, json.dumps(it.get("sources") or [{"label": it.get("source_name") or "Source", "url": it["url"]}]),
                 json.dumps(it.get("videos") or []), json.dumps(it.get("extra") or {}),
                 it.get("published_at", ""), ts, digest_date, ts))
    return new, seen


def _row_to_dict(r):
    d = dict(r)
    for k in ("sources", "videos", "extra"):
        try:
            d[k] = json.loads(d.get(k) or ("{}" if k == "extra" else "[]"))
        except json.JSONDecodeError:
            d[k] = {} if k == "extra" else []
    d["bookmarked"] = bool(d.pop("bm", None))
    d.pop("uid", None)
    return d


def query_items(category=None, digest_date=None, q=None, bookmarked=False, limit=60, offset=0):
    where, args = [], []
    if category and category != "all":
        if category == "videos":
            where.append("(i.category='videos' OR i.videos != '[]')")
        else:
            where.append("i.category=?"); args.append(category)
    if digest_date:
        where.append("i.digest_date=?"); args.append(digest_date)
    if q:
        where.append("(i.title LIKE ? OR i.summary LIKE ? OR i.source_name LIKE ? OR i.author LIKE ?)")
        args += [f"%{q}%"] * 4
    if bookmarked:
        where.append("b.item_id IS NOT NULL")
    sql = ("SELECT i.*, b.item_id AS bm FROM items i LEFT JOIN bookmarks b ON b.item_id=i.id "
           + ("WHERE " + " AND ".join(where) if where else "")
           + (" ORDER BY b.created_at DESC" if bookmarked else " ORDER BY i.digest_date DESC, i.score DESC, i.published_at DESC")
           + " LIMIT ? OFFSET ?")
    args += [int(limit), int(offset)]
    with connect() as c:
        return [_row_to_dict(r) for r in c.execute(sql, args)]


def digest(digest_date: str, per_category=8):
    """Top items per category for one day — the morning briefing."""
    out = {}
    with connect() as c:
        cats = [r[0] for r in c.execute("SELECT DISTINCT category FROM items WHERE digest_date=?", (digest_date,))]
        for cat in cats:
            rows = c.execute(
                """SELECT i.*, b.item_id AS bm FROM items i LEFT JOIN bookmarks b ON b.item_id=i.id
                   WHERE i.digest_date=? AND i.category=? ORDER BY i.score DESC, i.published_at DESC LIMIT ?""",
                (digest_date, cat, per_category)).fetchall()
            out[cat] = [_row_to_dict(r) for r in rows]
    return out


def counts(digest_date=None):
    with connect() as c:
        if digest_date:
            rows = c.execute("SELECT category, COUNT(*) FROM items WHERE digest_date=? GROUP BY category", (digest_date,))
        else:
            rows = c.execute("SELECT category, COUNT(*) FROM items GROUP BY category")
        res = {r[0]: r[1] for r in rows}
        res["bookmarks"] = c.execute("SELECT COUNT(*) FROM bookmarks").fetchone()[0]
        res["total"] = c.execute("SELECT COUNT(*) FROM items" + (" WHERE digest_date=?" if digest_date else ""),
                                 (digest_date,) if digest_date else ()).fetchone()[0]
        return res


def digest_dates(limit=30):
    with connect() as c:
        return [{"date": r[0], "count": r[1]} for r in c.execute(
            "SELECT digest_date, COUNT(*) FROM items GROUP BY digest_date ORDER BY digest_date DESC LIMIT ?", (limit,))]


def set_bookmark(item_id: int, on: bool, note: str = ""):
    with _lock, connect() as c:
        if on:
            c.execute("INSERT OR IGNORE INTO bookmarks(item_id, created_at, note) VALUES (?,?,?)", (item_id, now_utc(), note))
        else:
            c.execute("DELETE FROM bookmarks WHERE item_id=?", (item_id,))
        return c.execute("SELECT COUNT(*) FROM bookmarks WHERE item_id=?", (item_id,)).fetchone()[0] == 1


def start_run(digest_date, trigger):
    with _lock, connect() as c:
        return c.execute("INSERT INTO runs(started_at, digest_date, trigger) VALUES (?,?,?)",
                         (now_utc(), digest_date, trigger)).lastrowid


def finish_run(run_id, new, seen, report):
    with _lock, connect() as c:
        c.execute("UPDATE runs SET finished_at=?, new_items=?, seen_items=?, report=? WHERE id=?",
                  (now_utc(), new, seen, json.dumps(report), run_id))


def last_run(digest_date=None, finished_only=True):
    sql = "SELECT * FROM runs"
    cond, args = [], []
    if digest_date:
        cond.append("digest_date=?"); args.append(digest_date)
    if finished_only:
        cond.append("finished_at IS NOT NULL")
    if cond:
        sql += " WHERE " + " AND ".join(cond)
    with connect() as c:
        r = c.execute(sql + " ORDER BY id DESC LIMIT 1", args).fetchone()
    if not r:
        return None
    d = dict(r)
    d["report"] = json.loads(d.get("report") or "{}")
    return d


def prune(retention_days: int):
    """Delete old items that are not bookmarked. Bookmarked items are kept forever."""
    if not retention_days or retention_days <= 0:
        return 0
    cutoff = (datetime.now(timezone.utc) - timedelta(days=retention_days)).date().isoformat()
    with _lock, connect() as c:
        cur = c.execute("DELETE FROM items WHERE digest_date < ? AND id NOT IN (SELECT item_id FROM bookmarks)", (cutoff,))
        return cur.rowcount


def get_setting(key, default=None):
    with connect() as c:
        r = c.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return json.loads(r[0]) if r else default


def put_setting(key, value):
    with _lock, connect() as c:
        c.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                  (key, json.dumps(value)))
