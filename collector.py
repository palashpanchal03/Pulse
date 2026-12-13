"""Runs every fetcher, stores results, and records a report. Run directly for a one-off fetch:

    python collector.py            # fetch now
    python collector.py --if-due   # fetch only if today's digest hasn't been built yet (for cron / Task Scheduler)
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

import db
from fetchers import rss, github, huggingface, community, social
from fetchers.common import SkipFetcher

ROOT = Path(__file__).parent


def load_env():
    """Tiny .env loader (KEY=value per line). Real environment variables win."""
    p = ROOT / ".env"
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def load_config():
    cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
    if os.environ.get("PULSE_FETCH_TIME"):  # lets the hosted copy fetch earlier, e.g. 08:45
        cfg["schedule"]["fetch_time"] = os.environ["PULSE_FETCH_TIME"]
    return cfg


def local_tz(cfg):
    sched = cfg.get("schedule", {})
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(sched.get("timezone", "Asia/Kolkata"))
    except Exception:  # Windows without the tzdata package: use the fixed offset
        off = sched.get("utc_offset_fallback", "+05:30")
        sign = -1 if off.startswith("-") else 1
        h, m = off.lstrip("+-").split(":")
        return timezone(sign * timedelta(hours=int(h), minutes=int(m)))


def local_now(cfg):
    return datetime.now(local_tz(cfg))


def build_jobs(cfg):
    """Each job: (name, kind, callable). callable returns list or (list, errors)."""
    jobs = []
    for f in cfg.get("rss_feeds", []):
        jobs.append((f["name"], "web", lambda f=f: rss.fetch_feed(f, f.get("limit", 15))))
    for ch in cfg.get("youtube_channels", []):
        jobs.append((f"YouTube: {ch['name']}", "video", lambda ch=ch: rss.youtube_feed(ch)))
    g = cfg.get("github", {})
    if g.get("trending", True):
        jobs.append(("GitHub Trending", "github", lambda: github.trending("daily")))
    if g.get("queries"):
        jobs.append(("GitHub Search", "github", lambda: github.search(g["queries"], g.get("per_query", 10))))
    hf = cfg.get("huggingface", {})
    if hf.get("models"):
        jobs.append(("Hugging Face models", "models", lambda: huggingface.trending_models(hf["models"])))
    if hf.get("spaces"):
        jobs.append(("Hugging Face Spaces", "models", lambda: huggingface.trending_spaces(hf["spaces"])))
    hn = cfg.get("hackernews", {})
    if hn:
        jobs.append(("Hacker News", "web", lambda: community.hackernews(hn.get("queries", []), hn.get("min_points", 60), hn.get("hours", 30))))
    rd = cfg.get("reddit", {})
    if rd.get("enabled"):
        jobs.append(("Reddit", "web", lambda: community.reddit(rd.get("subreddits", []))))
    x = cfg.get("x", {})
    jobs.append(("X (Twitter)", "x", lambda: social.x_recent(x.get("queries", []), x.get("per_query", 20))))
    ig = cfg.get("instagram", {})
    jobs.append(("Instagram", "instagram", lambda: social.instagram(ig.get("accounts", []), ig.get("hashtags", []),
                                                                     ig.get("per_source", 6), ig.get("api_version", "v21.0"))))
    return jobs


_running = {"active": False}


def run(trigger="manual", cfg=None, log=print):
    if _running["active"]:
        return {"status": "already_running"}
    _running["active"] = True
    try:
        load_env()
        cfg = cfg or load_config()
        db.init()
        digest_date = local_now(cfg).date().isoformat()
        run_id = db.start_run(digest_date, trigger)
        t0 = time.time()
        report, all_items = {}, []
        jobs = build_jobs(cfg)
        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = {pool.submit(fn): (name, kind) for name, kind, fn in jobs}
            for fut in as_completed(futs):
                name, kind = futs[fut]
                try:
                    res = fut.result()
                    items, errors = res if isinstance(res, tuple) else (res, [])
                    all_items += items
                    status = "ok" if items or not errors else "error"
                    report[name] = {"kind": kind, "status": status, "count": len(items), "errors": [str(e)[:200] for e in errors][:5]}
                except SkipFetcher as s:
                    report[name] = {"kind": kind, "status": "skipped", "count": 0, "errors": [str(s)]}
                except Exception as e:
                    report[name] = {"kind": kind, "status": "error", "count": 0, "errors": [f"{type(e).__name__}: {str(e)[:200]}"]}
                log(f"  {report[name]['status']:<7} {report[name]['count']:>3}  {name}"
                    + (f"  ({report[name]['errors'][0]})" if report[name]["errors"] else ""))
        new, seen = db.upsert_items(all_items, digest_date)
        pruned = db.prune(cfg.get("retention_days", 120))
        report["_summary"] = {"seconds": round(time.time() - t0, 1), "pruned": pruned}
        db.finish_run(run_id, new, seen, report)
        log(f"Done: {new} new, {seen} already stored, digest {digest_date}, {report['_summary']['seconds']}s")
        return {"status": "done", "new": new, "seen": seen, "digest_date": digest_date}
    finally:
        _running["active"] = False


def is_running():
    return _running["active"]


def due_today(cfg):
    """True when it is past fetch_time today and no finished scheduled/catch-up run exists for today."""
    now = local_now(cfg)
    hh, mm = map(int, cfg["schedule"].get("fetch_time", "09:30").split(":"))
    if (now.hour, now.minute) < (hh, mm):
        return False
    r = db.last_run(now.date().isoformat())
    if r is None:
        return True
    started = datetime.fromisoformat(r["started_at"]).astimezone(now.tzinfo)
    return (started.hour, started.minute) < (hh, mm)  # only an early manual refresh so far


if __name__ == "__main__":
    load_env()
    c = load_config()
    db.init()
    if "--if-due" in sys.argv and not due_today(c):
        print("Today's digest is already built (or it's before the fetch time). Nothing to do.")
        sys.exit(0)
    run("cli", c)
