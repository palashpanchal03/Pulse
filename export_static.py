"""Builds a static copy of AI Pulse (HTML + JSON) that any free static host can serve, e.g. GitHub Pages.

    python export_static.py            # writes ./site
    python export_static.py --out dist

The site reads JSON files instead of the live API. Bookmarks are kept in the browser on each device.
"""
import json
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import collector
import db

ROOT = Path(__file__).parent
RECENT_DAYS = 30          # days included in "All days" and search
DAY_ITEM_LIMIT = 400      # max items stored per day file


def _dump(path: Path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def build(out: Path):
    cfg = collector.load_config()
    db.init()
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(ROOT / "static", out)
    data = out / "data"

    dates = db.digest_dates(limit=RECENT_DAYS)
    _dump(data / "dates.json", dates)

    recent = []
    for d in dates:
        day = d["date"]
        items = db.query_items(digest_date=day, limit=DAY_ITEM_LIMIT)
        for it in items:
            it["bookmarked"] = False
        _dump(data / "days" / f"{day}.json", {
            "date": day,
            "sections": db.digest(day, 8),
            "counts": db.counts(day),
            "items": items,
        })
        recent += items

    _dump(data / "recent.json", recent)

    hh, mm = map(int, cfg["schedule"].get("fetch_time", "09:30").split(":"))
    now = collector.local_now(cfg)
    nxt = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if nxt <= now:
        nxt += timedelta(days=1)
    _dump(data / "status.json", {
        "static": True,
        "built_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "built_for": now.date().isoformat(),
        "last_run": db.last_run(),
        "next_fetch": nxt.isoformat(),
        "ready_by": cfg["schedule"].get("ready_by", "10:00"),
        "timezone": cfg["schedule"].get("timezone", "Asia/Kolkata"),
        "counts": db.counts(),
    })

    # switch every page into static mode (jukebox home and the classic view)
    for name, script in (("index.html", "jukebox.js"), ("classic.html", "app.js")):
        page = out / name
        if not page.exists():
            continue
        html = page.read_text(encoding="utf-8")
        tag = f'<script src="{script}"></script>'
        html = html.replace(tag, '<script>window.PULSE_STATIC = true;</script>\n  <script src="static-api.js"></script>\n  ' + tag)
        page.write_text(html, encoding="utf-8")
    (out / ".nojekyll").write_text("")
    print(f"Static site written to {out} ({len(dates)} days, {len(recent)} items)")


if __name__ == "__main__":
    collector.load_env()
    target = ROOT / "site"
    if "--out" in sys.argv:
        target = Path(sys.argv[sys.argv.index("--out") + 1])
    build(target)
